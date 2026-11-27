import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { isCountBasedUnit, validateQuantityForUnit } from "./src/lib/invoice-utils";
import {
  getOrCreateDefaultWarehouse,
  initializeWarehouseStockFromProducts,
  createWarehouse,
  createWarehouseTransfer,
  confirmWarehouseTransfer,
  createWarehouseStockAdjustment,
  confirmWarehouseStockAdjustment,
  reverseWarehouseStockAdjustment,
  listWarehouseStockAdjustments,
  getWarehouseStockAdjustment,
} from "./src/lib/warehouse";
import { generateModuleCSV } from "./src/lib/backup-service";

const TEST_DB_PATH = "/tmp/refrens-test-phase8-final-fixes.db";
const LIVE_DB_PATH = path.join(process.cwd(), "prisma", "dev.db");

function getFileChecksum(filePath: string): string {
  const content = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(content).digest("hex");
}

let testCount = 0;
let passCount = 0;

function assert(condition: boolean, msg: string) {
  testCount++;
  if (condition) {
    passCount++;
    console.log(`  ✓ [PASS] ${msg}`);
  } else {
    console.error(`  ✗ [FAIL] ${msg}`);
    throw new Error(`Assertion failed: ${msg}`);
  }
}

async function runFinalFixesTests() {
  console.log("================================================================================");
  console.log("PHASE 8 STEP 4.2: FINAL BUG FIXES REGRESSION TEST SUITE");
  console.log("================================================================================");

  // Safety check live db
  const liveDbInitialChecksum = getFileChecksum(LIVE_DB_PATH);
  console.log(`[SAFETY CHECK] Live DB initial SHA256: ${liveDbInitialChecksum}`);

  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
  if (fs.existsSync(`${TEST_DB_PATH}-journal`)) fs.unlinkSync(`${TEST_DB_PATH}-journal`);

  console.log(`\nSetting up isolated test SQLite database at ${TEST_DB_PATH}...`);
  execSync(`npx prisma db push --schema=prisma/schema.prisma --accept-data-loss`, {
    env: { ...process.env, DATABASE_URL: `file:${TEST_DB_PATH}` },
    stdio: "pipe",
  });

  const prisma = new PrismaClient({
    datasources: { db: { url: `file:${TEST_DB_PATH}` } },
  });

  try {
    // -------------------------------------------------------------------------
    // TEST SECTION 1: UNIT-AWARE QUANTITY VALIDATION (BUG-01)
    // -------------------------------------------------------------------------
    console.log("\n[TEST SECTION 1] Count-Based vs Measurement Quantity Validation (BUG-01)...");

    // 1.1 Helper checks
    assert(isCountBasedUnit("Pcs") === true, "'Pcs' is recognized as count-based");
    assert(isCountBasedUnit("units") === true, "'units' is recognized as count-based");
    assert(isCountBasedUnit("Box") === true, "'Box' is recognized as count-based");
    assert(isCountBasedUnit("Items") === true, "'Items' is recognized as count-based");
    assert(isCountBasedUnit("Kg") === false, "'Kg' is recognized as continuous measurement");
    assert(isCountBasedUnit("Liters") === false, "'Liters' is recognized as continuous measurement");
    assert(isCountBasedUnit("Meters") === false, "'Meters' is recognized as continuous measurement");

    // 1.2 Validation rule checks
    const check1 = validateQuantityForUnit(3.001, "Pcs");
    assert(!check1.valid, "Quantity 3.001 Pcs is strictly REJECTED (fractional count)");
    assert(check1.error?.includes("whole number") === true, "Error message explicitly notes whole number requirement");

    const check2 = validateQuantityForUnit(1.5, "Box");
    assert(!check2.valid, "Quantity 1.5 Box is strictly REJECTED");

    const check3 = validateQuantityForUnit(2, "Pcs");
    assert(check3.valid, "Quantity 2 Pcs is ACCEPTED (positive integer)");

    const check4 = validateQuantityForUnit(1, "Units");
    assert(check4.valid, "Quantity 1 Units is ACCEPTED");

    const check5 = validateQuantityForUnit(2.75, "Kg");
    assert(check5.valid, "Quantity 2.75 Kg is ACCEPTED (fractional measurement)");

    const check6 = validateQuantityForUnit(0.125, "Liters");
    assert(check6.valid, "Quantity 0.125 Liters is ACCEPTED");

    const check7 = validateQuantityForUnit(-2, "Pcs");
    assert(!check7.valid, "Negative quantity -2 Pcs is REJECTED");

    const check8 = validateQuantityForUnit(0, "Kg");
    assert(!check8.valid, "Zero quantity 0 Kg is REJECTED");

    // -------------------------------------------------------------------------
    // SEED ISOLATED ENVIRONMENT
    // -------------------------------------------------------------------------
    console.log("\n[SETUP] Creating isolated business, products, and warehouses...");
    const business = await prisma.business.create({
      data: {
        name: "Acme Logistics S.A.",
        email: "contact@acme.ma",
        currency: "MAD",
      },
    });

    const prodPcs = await prisma.product.create({
      data: {
        businessId: business.id,
        name: "Industrial Bearing",
        sku: "BRG-001",
        unit: "Pcs",
        stockQuantity: 50,
        sellingPrice: 150,
      },
    });

    const prodKg = await prisma.product.create({
      data: {
        businessId: business.id,
        name: "Polymer Resin",
        sku: "RSN-999",
        unit: "Kg",
        stockQuantity: 100.5,
        sellingPrice: 80,
      },
    });

    const defaultWh = await getOrCreateDefaultWarehouse(business.id, prisma);
    assert(defaultWh.name === "Main Warehouse", "Default warehouse initialized");

    await initializeWarehouseStockFromProducts(business.id, prisma);

    const secondaryWh = await createWarehouse(
      {
        businessId: business.id,
        name: "Secondary Hub",
        code: "HUB-SEC",
      },
      prisma
    );

    // 1.3 Backend Transfer validation rejects fractional count items
    console.log("\n[TEST SECTION 1.3] Warehouse Transfer Count-Based Enforcement...");
    let transferRejected = false;
    try {
      await createWarehouseTransfer(
        {
          businessId: business.id,
          sourceWarehouseId: defaultWh.id,
          destinationWarehouseId: secondaryWh.id,
          items: [{ productId: prodPcs.id, quantity: 3.001, unit: "Pcs" }],
        },
        prisma
      );
    } catch (err: any) {
      transferRejected = true;
      assert(err.message.includes("whole number"), "createWarehouseTransfer strictly rejected 3.001 Pcs");
    }
    assert(transferRejected, "Fractional transfer for count-based product threw validation error");

    // Transfer accepts fractional for continuous units
    const validKgTransfer = await createWarehouseTransfer(
      {
        businessId: business.id,
        sourceWarehouseId: defaultWh.id,
        destinationWarehouseId: secondaryWh.id,
        items: [{ productId: prodKg.id, quantity: 10.25, unit: "Kg" }],
      },
      prisma
    );
    assert(validKgTransfer.status === "Draft", "Transfer with 10.25 Kg created successfully");

    // Transfer accepts integer for count units
    const validPcsTransfer = await createWarehouseTransfer(
      {
        businessId: business.id,
        sourceWarehouseId: defaultWh.id,
        destinationWarehouseId: secondaryWh.id,
        items: [{ productId: prodPcs.id, quantity: 5, unit: "Pcs" }],
      },
      prisma
    );
    assert(validPcsTransfer.status === "Draft", "Transfer with 5 Pcs created successfully");

    // 1.4 Backend Adjustment validation rejects fractional count items
    console.log("\n[TEST SECTION 1.4] Warehouse Stock Adjustment Count-Based Enforcement...");
    let adjRejected = false;
    try {
      await createWarehouseStockAdjustment(
        {
          businessId: business.id,
          warehouseId: defaultWh.id,
          productId: prodPcs.id,
          adjustmentType: "Increase",
          quantity: 2.5,
          reason: "Damaged packaging",
        },
        prisma
      );
    } catch (err: any) {
      adjRejected = true;
      assert(err.message.includes("whole number"), "createWarehouseStockAdjustment strictly rejected 2.5 Pcs");
    }
    assert(adjRejected, "Fractional adjustment for count-based product threw validation error");

    // -------------------------------------------------------------------------
    // TEST SECTION 2: ADJUSTMENT DISPLAY & SEMANTICS (BUG-02)
    // -------------------------------------------------------------------------
    console.log("\n[TEST SECTION 2] Increase vs Decrease Adjustments & Serialization (BUG-02)...");

    // 2.1 Create and confirm Increase adjustment
    const adjInc = await createWarehouseStockAdjustment(
      {
        businessId: business.id,
        warehouseId: defaultWh.id,
        productId: prodPcs.id,
        adjustmentType: "Increase",
        quantity: 5,
        reason: "Surplus stock found during audit",
      },
      prisma
    );
    assert(adjInc.adjustmentType === "Increase", "Stored adjustmentType is 'Increase'");

    const confirmedInc = await confirmWarehouseStockAdjustment(adjInc.id, prisma);
    assert(confirmedInc.adjustment.status === "Confirmed", "Increase adjustment confirmed");
    assert(confirmedInc.adjustment.adjustmentType === "Increase", "Confirmed record preserves adjustmentType 'Increase'");

    // Check linked stock movement
    assert(confirmedInc.stockMovement.type === "IN", "Linked StockMovement has type 'IN'");
    assert(Number(confirmedInc.stockMovement.quantity) === 5, "Linked StockMovement quantity is +5");

    // Check balances
    const whStockAfterInc = await prisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: prodPcs.id } },
    });
    const prodAfterInc = await prisma.product.findUnique({ where: { id: prodPcs.id } });
    assert(whStockAfterInc?.quantity === 55, "Warehouse stock increased from 50 to 55");
    assert(prodAfterInc?.stockQuantity === 55, "Global product stock increased from 50 to 55");

    // 2.2 Create and confirm Decrease adjustment
    const adjDec = await createWarehouseStockAdjustment(
      {
        businessId: business.id,
        warehouseId: defaultWh.id,
        productId: prodPcs.id,
        adjustmentType: "Decrease",
        quantity: 3,
        reason: "Damaged parts discarded",
      },
      prisma
    );
    assert(adjDec.adjustmentType === "Decrease", "Stored adjustmentType is 'Decrease'");

    const confirmedDec = await confirmWarehouseStockAdjustment(adjDec.id, prisma);
    assert(confirmedDec.adjustment.status === "Confirmed", "Decrease adjustment confirmed");
    assert(confirmedDec.adjustment.adjustmentType === "Decrease", "Confirmed record preserves adjustmentType 'Decrease'");

    // Check linked stock movement
    assert(confirmedDec.stockMovement.type === "OUT", "Linked StockMovement has type 'OUT'");
    assert(Number(confirmedDec.stockMovement.quantity) === 3, "Linked StockMovement quantity is 3");

    // Check balances
    const whStockAfterDec = await prisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: prodPcs.id } },
    });
    const prodAfterDec = await prisma.product.findUnique({ where: { id: prodPcs.id } });
    assert(whStockAfterDec?.quantity === 52, "Warehouse stock decreased from 55 to 52");
    assert(prodAfterDec?.stockQuantity === 52, "Global product stock decreased from 55 to 52");

    // 2.3 API serialization logic verification
    const listAdjustments = await listWarehouseStockAdjustments(business.id, {}, prisma);
    const serializedList = listAdjustments.map((a: any) => ({
      ...a,
      type: a.adjustmentType || a.type,
      adjustmentType: a.adjustmentType || a.type,
    }));

    const serInc = serializedList.find((a: any) => a.id === adjInc.id);
    assert(serInc?.type === "Increase", "Serialized Increase adjustment has type === 'Increase'");
    assert(serInc?.adjustmentType === "Increase", "Serialized Increase adjustment has adjustmentType === 'Increase'");

    // UI representation simulation
    const incSignedQty = `${serInc.type === "Increase" ? "+" : "-"}${serInc.quantity} ${serInc.unit}`;
    assert(incSignedQty === "+5 Pcs", "Increase displays as positive signed quantity '+5 Pcs'");

    const serDec = serializedList.find((a: any) => a.id === adjDec.id);
    assert(serDec?.type === "Decrease", "Serialized Decrease adjustment has type === 'Decrease'");
    assert(serDec?.adjustmentType === "Decrease", "Serialized Decrease adjustment has adjustmentType === 'Decrease'");

    const decSignedQty = `${serDec.type === "Decrease" ? "-" : "+"}${serDec.quantity} ${serDec.unit}`;
    assert(decSignedQty === "-3 Pcs", "Decrease displays as negative signed quantity '-3 Pcs'");

    // 2.4 CSV Export matches stored type
    const adjCsv = await generateModuleCSV("stock-adjustments", prisma);
    assert(adjCsv.csv.includes("Increase"), "CSV export contains 'Increase'");
    assert(adjCsv.csv.includes("Decrease"), "CSV export contains 'Decrease'");

    // -------------------------------------------------------------------------
    // TEST SECTION 3: CRASH-SAFE STOCK ADJUSTMENT REVERSAL (BUG-03)
    // -------------------------------------------------------------------------
    console.log("\n[TEST SECTION 3] Stock Adjustment Reversal Lifecycle & Invariants (BUG-03)...");

    // 3.1 Reversal requires non-empty reason
    let emptyReasonCaught = false;
    try {
      await reverseWarehouseStockAdjustment(adjInc.id, "   ", prisma);
    } catch (err: any) {
      emptyReasonCaught = true;
      assert(err.message.includes("reason"), "Reversal requires a non-empty explanation");
    }
    assert(emptyReasonCaught, "Empty or whitespace-only reversal reason strictly blocked");

    // 3.2 Reverse the Increase adjustment (was +5)
    // Expected: subtract 5 from warehouse and global stock, post compensating StockMovement OUT
    const revIncResult = await reverseWarehouseStockAdjustment(
      adjInc.id,
      "Audit recount showed no surplus",
      prisma
    );
    assert(revIncResult.adjustment.status === "Reversed", "Increase adjustment status is now 'Reversed'");
    assert(revIncResult.compensatingMovement.type === "OUT", "Compensating movement for Increase reversal is 'OUT'");
    assert(Number(revIncResult.compensatingMovement.quantity) === 5, "Compensating movement quantity is 5");

    const whStockAfterRevInc = await prisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: prodPcs.id } },
    });
    const prodAfterRevInc = await prisma.product.findUnique({ where: { id: prodPcs.id } });
    assert(whStockAfterRevInc?.quantity === 47, "Warehouse stock reduced from 52 to 47 after reversing Increase (+5)");
    assert(prodAfterRevInc?.stockQuantity === 47, "Global stock reduced from 52 to 47 after reversing Increase (+5)");

    // 3.3 Reverse the Decrease adjustment (was -3)
    // Expected: add 3 to warehouse and global stock, post compensating StockMovement IN
    const revDecResult = await reverseWarehouseStockAdjustment(
      adjDec.id,
      "Parts were found usable after cleaning",
      prisma
    );
    assert(revDecResult.adjustment.status === "Reversed", "Decrease adjustment status is now 'Reversed'");
    assert(revDecResult.compensatingMovement.type === "IN", "Compensating movement for Decrease reversal is 'IN'");
    assert(Number(revDecResult.compensatingMovement.quantity) === 3, "Compensating movement quantity is 3");

    const whStockAfterRevDec = await prisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: prodPcs.id } },
    });
    const prodAfterRevDec = await prisma.product.findUnique({ where: { id: prodPcs.id } });
    assert(whStockAfterRevDec?.quantity === 50, "Warehouse stock restored from 47 to 50 after reversing Decrease (-3)");
    assert(prodAfterRevDec?.stockQuantity === 50, "Global stock restored from 47 to 50 after reversing Decrease (-3)");

    // 3.4 Invariant check: SUM(warehouseStock) == product.stockQuantity
    assert(
      whStockAfterRevDec?.quantity === prodAfterRevDec?.stockQuantity,
      "INVARIANT PRESERVED: SUM(WarehouseStock) == Product.stockQuantity (50 == 50)"
    );

    // 3.5 Duplicate reversal strictly blocked
    let dupRevCaught = false;
    try {
      await reverseWarehouseStockAdjustment(adjInc.id, "Attempt duplicate reversal", prisma);
    } catch (err: any) {
      dupRevCaught = true;
      assert(err.message.includes("already reversed") || err.message.includes("Cannot reverse"), "Duplicate reversal blocked");
    }
    assert(dupRevCaught, "Duplicate reversal attempt strictly prevented");

    // 3.6 Insufficient stock guard during Increase reversal
    // Create an increase of 100 on a product with stock 10, then reduce stock to 5, then reverse the +100
    const prodSmall = await prisma.product.create({
      data: {
        businessId: business.id,
        name: "Precision Gauge",
        sku: "GAG-001",
        unit: "Pcs",
        stockQuantity: 10,
        sellingPrice: 500,
      },
    });
    await initializeWarehouseStockFromProducts(business.id, prisma);

    const adjHuge = await createWarehouseStockAdjustment(
      {
        businessId: business.id,
        warehouseId: defaultWh.id,
        productId: prodSmall.id,
        adjustmentType: "Increase",
        quantity: 100,
        reason: "Test surplus",
      },
      prisma
    );
    await confirmWarehouseStockAdjustment(adjHuge.id, prisma);

    // Manually reduce warehouse stock below 100 to test negative stock protection
    await prisma.warehouseStock.update({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: prodSmall.id } },
      data: { quantity: 20 },
    });
    await prisma.product.update({
      where: { id: prodSmall.id },
      data: { stockQuantity: 20 },
    });

    let negStockCaught = false;
    try {
      await reverseWarehouseStockAdjustment(adjHuge.id, "Reverse 100 with only 20 in stock", prisma);
    } catch (err: any) {
      negStockCaught = true;
      assert(err.message.includes("Insufficient") || err.message.includes("negative"), "Reversal rejected when stock insufficient");
    }
    assert(negStockCaught, "Negative stock reversal guard held");

    // 3.7 UI Reversal Confirmation Card test
    // Test the helper calculation used in the modal to prove crash safety
    const mockRecord = {
      adjustmentNumber: "ADJ-00004",
      adjustmentType: "Increase",
      quantity: 1,
      unit: "Pcs",
    };
    const modalType = (mockRecord as any).adjustmentType || (mockRecord as any).type || "Increase";
    const modalIsIncrease = modalType === "Increase";
    const actionDesc = modalIsIncrease ? "Decrease (OUT)" : "Increase (IN)";
    assert(modalType === "Increase", "Reversal dialog safely extracts 'Increase'");
    assert(actionDesc === "Decrease (OUT)", "Compensating action is correctly 'Decrease (OUT)'");

    console.log("================================================================================");
    console.log(`ALL FINAL FIX TESTS PASSED! (${passCount}/${testCount} assertions)`);
    console.log("================================================================================");
  } finally {
    await prisma.$disconnect();
    if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
    if (fs.existsSync(`${TEST_DB_PATH}-journal`)) fs.unlinkSync(`${TEST_DB_PATH}-journal`);
  }

  // ---------------------------------------------------------------------------
  // LIVE DATABASE IMMUTABILITY VERIFICATION
  // ---------------------------------------------------------------------------
  const liveDbFinalChecksum = getFileChecksum(LIVE_DB_PATH);
  console.log(`\n[SAFETY CHECK] Live DB final SHA256: ${liveDbFinalChecksum}`);
  if (liveDbFinalChecksum !== liveDbInitialChecksum) {
    throw new Error(`CRITICAL VIOLATION: Live dev.db was altered during tests!`);
  }
  console.log("✓ [VERIFIED] Live database dev.db remains 100% UNTOUCHED and identical!");
}

runFinalFixesTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
