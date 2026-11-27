import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  getOrCreateDefaultWarehouse,
  initializeWarehouseStockFromProducts,
  reconcileWarehouseStock,
  validateProductWarehouseConsistency,
  createWarehouse,
  deleteWarehouse,
  createWarehouseTransfer,
  confirmWarehouseTransfer,
  reverseWarehouseTransfer,
  cancelWarehouseTransfer,
  deleteWarehouseTransfer,
  listWarehouseTransfers,
  getWarehouseTransfer,
  createWarehouseStockAdjustment,
  confirmWarehouseStockAdjustment,
  reverseWarehouseStockAdjustment,
  cancelWarehouseStockAdjustment,
  deleteWarehouseStockAdjustment,
  listWarehouseStockAdjustments,
  getWarehouseStockAdjustment,
} from "./src/lib/warehouse";
import {
  getWorkspaceBackupData,
  validateBackup,
  restoreWorkspace,
  generateModuleCSV,
} from "./src/lib/backup-service";

const TEST_DB_PATH = "/tmp/refrens-test-phase8-step4-2.db";
const TEST_RESTORE_DB_PATH = "/tmp/refrens-test-phase8-step4-2-restore.db";
const LIVE_DB_PATH = path.join(process.cwd(), "prisma", "dev.db");

function getFileChecksum(filePath: string): string {
  const content = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(content).digest("hex");
}

async function runTests() {
  console.log("================================================================================");
  console.log("PHASE 8 STEP 4.2: AUTOMATED TEST SUITE — TRANSFERS & STOCK ADJUSTMENTS");
  console.log("================================================================================");

  // Record initial stats & checksum of live dev.db to guarantee zero mutation
  const liveDbInitialStat = fs.statSync(LIVE_DB_PATH);
  const liveDbInitialChecksum = getFileChecksum(LIVE_DB_PATH);
  console.log(`[SAFETY CHECK] Live DB initial size: ${liveDbInitialStat.size} bytes`);
  console.log(`[SAFETY CHECK] Live DB initial SHA256: ${liveDbInitialChecksum}`);

  // Setup isolated test database
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
  if (fs.existsSync(`${TEST_DB_PATH}-journal`)) fs.unlinkSync(`${TEST_DB_PATH}-journal`);
  if (fs.existsSync(TEST_RESTORE_DB_PATH)) fs.unlinkSync(TEST_RESTORE_DB_PATH);

  console.log(`\nInitializing isolated test SQLite database at ${TEST_DB_PATH}...`);
  execSync(`DATABASE_URL="file:${TEST_DB_PATH}" npx prisma db push --skip-generate --accept-data-loss`, {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: `file:${TEST_DB_PATH}` },
  });

  const prisma = new PrismaClient({
    datasources: {
      db: {
        url: `file:${TEST_DB_PATH}`,
      },
    },
  });

  let passedTests = 0;
  let totalTests = 0;

  function assert(condition: boolean, msg: string) {
    totalTests++;
    if (condition) {
      passedTests++;
      console.log(`  ✓ [PASS] ${msg}`);
    } else {
      console.error(`  ✗ [FAIL] ${msg}`);
      throw new Error(`Assertion failed: ${msg}`);
    }
  }

  try {
    // -------------------------------------------------------------------------
    // SETUP TEST ENVIRONMENT
    // -------------------------------------------------------------------------
    console.log("\n[TEST SETUP] Creating baseline business, products, and warehouses...");
    const business = await prisma.business.create({
      data: {
        name: "Test Global Logistics Corp",
        currency: "MAD",
        invoicePrefix: "INV",
      },
    });

    const prodA = await prisma.product.create({
      data: {
        businessId: business.id,
        name: "Industrial Ball Bearings 50mm",
        sku: "BRG-050",
        unit: "Pcs",
        stockQuantity: 100,
        purchaseCost: 25,
        sellingPrice: 50,
      },
    });

    const prodB = await prisma.product.create({
      data: {
        businessId: business.id,
        name: "Hydraulic Fluid Premium",
        sku: "HYD-010",
        unit: "Liters",
        stockQuantity: 200,
        purchaseCost: 40,
        sellingPrice: 80,
      },
    });

    // Default warehouse via engine
    const defaultWh = await getOrCreateDefaultWarehouse(business.id, prisma);
    assert(defaultWh.name === "Main Warehouse", "Default warehouse initialized as Main Warehouse");

    // Initialize opening stock
    const initResult = await initializeWarehouseStockFromProducts(business.id, prisma);
    assert(initResult.initializedCount === 2, "Opening balances populated for both products");

    // Second warehouse: Branch Depot Casablanca
    const branchWh = await createWarehouse(
      {
        businessId: business.id,
        name: "Casablanca Port Depot",
        code: "WH-CAS-01",
        city: "Casablanca",
      },
      prisma
    );
    assert(branchWh.name === "Casablanca Port Depot", "Second warehouse created");

    // Third warehouse: Tanger Free Zone
    const tangerWh = await createWarehouse(
      {
        businessId: business.id,
        name: "Tanger Med Hub",
        code: "WH-TNG-01",
        city: "Tanger",
      },
      prisma
    );
    assert(tangerWh.name === "Tanger Med Hub", "Third warehouse created");

    // -------------------------------------------------------------------------
    // GROUP 1: PRE-FLIGHT READ-ONLY INVENTORY CONSISTENCY VALIDATION
    // -------------------------------------------------------------------------
    console.log("\n[GROUP 1] Pre-Flight Consistency Validation...");

    // Test 1: In-sync validation passes
    const syncCheck1 = await validateProductWarehouseConsistency(prodA.id, business.id, prisma);
    assert(syncCheck1.isConsistent === true, "Consistency check passes when location stock matches product stock");
    assert(syncCheck1.globalStock === 100 && syncCheck1.warehouseSum === 100, "ProdA has 100 in both global and location stock");

    // Test 2: Inconsistency detection
    // Artificially alter location stock to create discrepancy
    await prisma.warehouseStock.updateMany({
      where: { warehouseId: defaultWh.id, productId: prodA.id },
      data: { quantity: 90 },
    });
    const syncCheckDiscrepancy = await validateProductWarehouseConsistency(prodA.id, business.id, prisma);
    assert(syncCheckDiscrepancy.isConsistent === false, "Consistency check flags discrepancy when location sum != global stock");
    assert(syncCheckDiscrepancy.difference === 10, "Calculated difference is 10 units");

    // Test 3: Transfer creation blocked when product has discrepancy
    let transferBlocked = false;
    try {
      await createWarehouseTransfer(
        {
          businessId: business.id,
          sourceWarehouseId: defaultWh.id,
          destinationWarehouseId: branchWh.id,
          items: [{ productId: prodA.id, quantity: 10, unit: "Pcs" }],
        },
        prisma
      );
    } catch (err: any) {
      if (err.message.includes("does not match total warehouse stock") || err.message.includes("discrepancy")) {
        transferBlocked = true;
      }
    }
    assert(transferBlocked, "createWarehouseTransfer strictly blocked by pre-flight consistency check");

    // Test 4: Stock adjustment blocked when product has discrepancy
    let adjBlocked = false;
    try {
      await createWarehouseStockAdjustment(
        {
          businessId: business.id,
          warehouseId: defaultWh.id,
          productId: prodA.id,
          type: "Increase",
          quantity: 5,
          unit: "Pcs",
          reason: "Cycle count",
        },
        prisma
      );
    } catch (err: any) {
      if (err.message.includes("does not match total warehouse stock") || err.message.includes("discrepancy")) {
        adjBlocked = true;
      }
    }
    assert(adjBlocked, "createWarehouseStockAdjustment strictly blocked by pre-flight consistency check");

    // Restore location stock so discrepancy is resolved
    await prisma.warehouseStock.updateMany({
      where: { warehouseId: defaultWh.id, productId: prodA.id },
      data: { quantity: 100 },
    });
    const restoredCheck = await validateProductWarehouseConsistency(prodA.id, business.id, prisma);
    assert(restoredCheck.isConsistent === true, "Consistency restored; pre-flight check passes again");

    // -------------------------------------------------------------------------
    // GROUP 2: WAREHOUSE TRANSFERS (DRAFT, CONFIRM, REVERSAL, GUARDS)
    // -------------------------------------------------------------------------
    console.log("\n[GROUP 2] Warehouse Transfers Lifecycle & Invariants...");

    // Test 5: Rejects transfer where source == destination
    let sameWarehouseError = false;
    try {
      await createWarehouseTransfer(
        {
          businessId: business.id,
          sourceWarehouseId: defaultWh.id,
          destinationWarehouseId: defaultWh.id,
          items: [{ productId: prodA.id, quantity: 10, unit: "Pcs" }],
        },
        prisma
      );
    } catch (err: any) {
      if (err.message.includes("Source and destination warehouses must be different")) {
        sameWarehouseError = true;
      }
    }
    assert(sameWarehouseError, "Transfer rejects when source and destination warehouse are identical");

    // Test 6: Rejects transfer with non-positive quantity
    let nonPositiveQtyError = false;
    try {
      await createWarehouseTransfer(
        {
          businessId: business.id,
          sourceWarehouseId: defaultWh.id,
          destinationWarehouseId: branchWh.id,
          items: [{ productId: prodA.id, quantity: 0, unit: "Pcs" }],
        },
        prisma
      );
    } catch (err: any) {
      if (err.message.includes("greater than zero")) {
        nonPositiveQtyError = true;
      }
    }
    assert(nonPositiveQtyError, "Transfer rejects non-positive item quantity");

    // Test 7: Create Transfer as Draft
    const draftTransfer = await createWarehouseTransfer(
      {
        businessId: business.id,
        sourceWarehouseId: defaultWh.id,
        destinationWarehouseId: branchWh.id,
        notes: "Move 20 bearings to Casablanca depot",
        items: [{ productId: prodA.id, quantity: 20, unit: "Pcs", notes: "Box 1-2" }],
      },
      prisma
    );
    assert(draftTransfer.status === "Draft", "Transfer created in Draft status");
    assert(draftTransfer.transferNumber.startsWith("WTR-"), `Transfer number formatted correctly: ${draftTransfer.transferNumber}`);

    // Test 8: Draft transfer alters NO stock
    const sourceStockAfterDraft = await prisma.warehouseStock.findFirst({
      where: { warehouseId: defaultWh.id, productId: prodA.id },
    });
    const destStockAfterDraft = await prisma.warehouseStock.findFirst({
      where: { warehouseId: branchWh.id, productId: prodA.id },
    });
    const globalProdAfterDraft = await prisma.product.findUnique({
      where: { id: prodA.id },
    });
    const movementCountDraft = await prisma.stockMovement.count();

    assert(sourceStockAfterDraft?.quantity === 100, "Draft transfer does not alter source warehouse stock (still 100)");
    assert(!destStockAfterDraft || destStockAfterDraft.quantity === 0, "Draft transfer does not alter destination stock (0)");
    assert(globalProdAfterDraft?.stockQuantity === 100, "Draft transfer does not alter global Product.stockQuantity (still 100)");
    assert(movementCountDraft === 0, "Draft transfer creates zero StockMovement records");

    // Test 9: Confirm Transfer
    const confirmedTransfer = await confirmWarehouseTransfer(draftTransfer.id, prisma);
    assert(confirmedTransfer.status === "Confirmed", "Transfer confirmed successfully");

    // Test 10: Location stock updated accurately upon confirmation
    const sourceStockAfterConfirm = await prisma.warehouseStock.findFirst({
      where: { warehouseId: defaultWh.id, productId: prodA.id },
    });
    const destStockAfterConfirm = await prisma.warehouseStock.findFirst({
      where: { warehouseId: branchWh.id, productId: prodA.id },
    });
    assert(sourceStockAfterConfirm?.quantity === 80, "Source warehouse stock reduced by 20 (now 80)");
    assert(destStockAfterConfirm?.quantity === 20, "Destination warehouse stock increased by 20 (now 20)");

    // Test 11: Global product stock remains 100% untouched
    const globalProdAfterConfirm = await prisma.product.findUnique({
      where: { id: prodA.id },
    });
    assert(globalProdAfterConfirm?.stockQuantity === 100, "INVARIANT PRESERVED: Global Product.stockQuantity remains exactly 100");

    // Test 12: Zero global StockMovements created by inter-warehouse transfer
    const movementCountAfterConfirm = await prisma.stockMovement.count();
    assert(movementCountAfterConfirm === 0, "Transfers do not create global StockMovement records (zero report distortion)");

    // Test 13: SUM(WarehouseStock) == Product.stockQuantity
    const postTransferSync = await validateProductWarehouseConsistency(prodA.id, business.id, prisma);
    assert(postTransferSync.isConsistent === true, "SUM(WarehouseStock.quantity) == Product.stockQuantity perfectly holds (80 + 20 == 100)");

    // Test 14: Guard against double-confirmation
    let doubleConfirmError = false;
    try {
      await confirmWarehouseTransfer(draftTransfer.id, prisma);
    } catch (err: any) {
      if (err.message.includes("already confirmed") || err.message.includes("Only Draft")) {
        doubleConfirmError = true;
      }
    }
    assert(doubleConfirmError, "Cannot double-confirm an already confirmed transfer");

    // Test 15: Guard against transferring more than available source stock
    let insufficientStockError = false;
    try {
      await createWarehouseTransfer(
        {
          businessId: business.id,
          sourceWarehouseId: defaultWh.id,
          destinationWarehouseId: branchWh.id,
          items: [{ productId: prodA.id, quantity: 500, unit: "Pcs" }], // Only 80 available
        },
        prisma
      );
    } catch (err: any) {
      if (err.message.includes("Insufficient stock")) {
        insufficientStockError = true;
      }
    }
    assert(insufficientStockError, "Confirming transfer fails when source warehouse has insufficient stock");

    // Test 16: Multi-item transfer
    const multiTransfer = await createWarehouseTransfer(
      {
        businessId: business.id,
        sourceWarehouseId: defaultWh.id,
        destinationWarehouseId: tangerWh.id,
        items: [
          { productId: prodA.id, quantity: 15, unit: "Pcs" }, // 80 -> 65
          { productId: prodB.id, quantity: 50, unit: "Liters" }, // 200 -> 150
        ],
      },
      prisma
    );
    const confirmedMultiTransfer = await confirmWarehouseTransfer(multiTransfer.id, prisma);
    assert(confirmedMultiTransfer.status === "Confirmed", "Multi-item transfer created and confirmed successfully");
    const tangerStockA = await prisma.warehouseStock.findFirst({
      where: { warehouseId: tangerWh.id, productId: prodA.id },
    });
    const tangerStockB = await prisma.warehouseStock.findFirst({
      where: { warehouseId: tangerWh.id, productId: prodB.id },
    });
    assert(tangerStockA?.quantity === 15, "Tanger depot received 15 units of prodA");
    assert(tangerStockB?.quantity === 50, "Tanger depot received 50 liters of prodB");

    // Verify consistency across all 3 warehouses for both products
    const syncMultiA = await validateProductWarehouseConsistency(prodA.id, business.id, prisma);
    const syncMultiB = await validateProductWarehouseConsistency(prodB.id, business.id, prisma);
    assert(syncMultiA.isConsistent === true && syncMultiA.warehouseSum === 100, "ProdA multi-warehouse sum (65+20+15) == 100");
    assert(syncMultiB.isConsistent === true && syncMultiB.warehouseSum === 200, "ProdB multi-warehouse sum (150+50) == 200");

    // Test 17: Reverse Transfer
    const reversedTransfer = await reverseWarehouseTransfer(
      multiTransfer.id,
      "Tanger hub shipment cancelled",
      prisma
    );
    assert(reversedTransfer.status === "Reversed", "Multi-item transfer reversed successfully");
    assert(reversedTransfer.notes?.includes("Tanger hub shipment cancelled"), "Reversal notes recorded");

    // Verify stock returned to default warehouse
    const defaultAfterReverseA = await prisma.warehouseStock.findFirst({
      where: { warehouseId: defaultWh.id, productId: prodA.id },
    });
    const defaultAfterReverseB = await prisma.warehouseStock.findFirst({
      where: { warehouseId: defaultWh.id, productId: prodB.id },
    });
    const tangerAfterReverseA = await prisma.warehouseStock.findFirst({
      where: { warehouseId: tangerWh.id, productId: prodA.id },
    });
    const tangerAfterReverseB = await prisma.warehouseStock.findFirst({
      where: { warehouseId: tangerWh.id, productId: prodB.id },
    });
    assert(defaultAfterReverseA?.quantity === 80, "Default warehouse prodA stock restored from 65 to 80");
    assert(defaultAfterReverseB?.quantity === 200, "Default warehouse prodB stock restored from 150 to 200");
    assert(tangerAfterReverseA?.quantity === 0, "Tanger warehouse prodA stock reduced from 15 to 0");
    assert(tangerAfterReverseB?.quantity === 0, "Tanger warehouse prodB stock reduced from 50 to 0");

    // Global stock still unchanged
    const globalAfterReverseA = await prisma.product.findUnique({ where: { id: prodA.id } });
    assert(globalAfterReverseA?.stockQuantity === 100, "Global stock unchanged after transfer reversal");

    // Test 18: Guard against double-reversal
    let doubleReverseError = false;
    try {
      await reverseWarehouseTransfer(multiTransfer.id, "Second reversal attempt", prisma);
    } catch (err: any) {
      if (err.message.includes("already reversed") || err.message.includes("Only Confirmed")) {
        doubleReverseError = true;
      }
    }
    assert(doubleReverseError, "Cannot reverse an already reversed transfer");

    // Test 19: Reversal guard when destination stock has been consumed
    // Try to reverse draftTransfer (from defaultWh to branchWh, 20 units)
    // Reduce branchWh stock artificially to 5
    await prisma.warehouseStock.updateMany({
      where: { warehouseId: branchWh.id, productId: prodA.id },
      data: { quantity: 5 },
    });
    let consumeReversalBlocked = false;
    try {
      await reverseWarehouseTransfer(draftTransfer.id, "Attempt reversal with depleted destination", prisma);
    } catch (err: any) {
      if (err.message.toLowerCase().includes("insufficient stock")) {
        consumeReversalBlocked = true;
      }
    }
    assert(consumeReversalBlocked, "Reversal blocked if destination warehouse no longer has sufficient stock to return");
    // Restore branchWh stock to 20
    await prisma.warehouseStock.updateMany({
      where: { warehouseId: branchWh.id, productId: prodA.id },
      data: { quantity: 20 },
    });

    // Test 20: Cancel and Delete Draft Transfers
    const draftToCancel = await createWarehouseTransfer(
      {
        businessId: business.id,
        sourceWarehouseId: defaultWh.id,
        destinationWarehouseId: branchWh.id,
        items: [{ productId: prodA.id, quantity: 5, unit: "Pcs" }],
      },
      prisma
    );
    const cancelledTransfer = await cancelWarehouseTransfer(draftToCancel.id, prisma);
    assert(cancelledTransfer.status === "Cancelled", "Draft transfer can be cancelled");

    const draftToDelete = await createWarehouseTransfer(
      {
        businessId: business.id,
        sourceWarehouseId: defaultWh.id,
        destinationWarehouseId: branchWh.id,
        items: [{ productId: prodA.id, quantity: 5, unit: "Pcs" }],
      },
      prisma
    );
    const deleteResult = await deleteWarehouseTransfer(draftToDelete.id, prisma);
    assert(deleteResult.success === true, "Draft transfer can be deleted");

    // Guard: cannot delete confirmed transfer
    let deleteConfirmedBlocked = false;
    try {
      await deleteWarehouseTransfer(draftTransfer.id, prisma);
    } catch (err: any) {
      if (err.message.includes("Cannot delete") || err.message.includes("Only Draft")) {
        deleteConfirmedBlocked = true;
      }
    }
    assert(deleteConfirmedBlocked, "Cannot delete confirmed or completed transfer");

    // -------------------------------------------------------------------------
    // GROUP 3: LOCATION STOCK ADJUSTMENTS (INCREASE, DECREASE, REVERSAL)
    // -------------------------------------------------------------------------
    console.log("\n[GROUP 3] Location Stock Adjustments Lifecycle & Invariants...");

    // Test 21: Create Stock Adjustment as Draft
    const draftAdj = await createWarehouseStockAdjustment(
      {
        businessId: business.id,
        warehouseId: defaultWh.id,
        productId: prodA.id,
        type: "Increase",
        quantity: 10,
        unit: "Pcs",
        reason: "Surplus shipment found in receiving bay",
      },
      prisma
    );
    assert(draftAdj.status === "Draft", "Stock adjustment created in Draft status");
    assert(draftAdj.adjustmentNumber.startsWith("ADJ-"), `Adjustment number formatted: ${draftAdj.adjustmentNumber}`);

    // Draft adjustment alters NO stock
    const whStockBeforeAdjConfirm = await prisma.warehouseStock.findFirst({
      where: { warehouseId: defaultWh.id, productId: prodA.id },
    });
    const prodBeforeAdjConfirm = await prisma.product.findUnique({ where: { id: prodA.id } });
    assert(whStockBeforeAdjConfirm?.quantity === 80, "Draft adjustment does not alter warehouse stock (still 80)");
    assert(prodBeforeAdjConfirm?.stockQuantity === 100, "Draft adjustment does not alter global stock (still 100)");

    // Test 22: Confirm Increase Adjustment
    const confirmedAdjIncrease = await confirmWarehouseStockAdjustment(draftAdj.id, prisma);
    assert(confirmedAdjIncrease.adjustment.status === "Confirmed", "Adjustment confirmed");
    assert(Boolean(confirmedAdjIncrease.stockMovement?.id), "Adjustment generated linked StockMovement");

    // Verify atomic updates to both location and global stock
    const whStockAfterIncrease = await prisma.warehouseStock.findFirst({
      where: { warehouseId: defaultWh.id, productId: prodA.id },
    });
    const prodAfterIncrease = await prisma.product.findUnique({ where: { id: prodA.id } });
    assert(whStockAfterIncrease?.quantity === 90, "Warehouse stock increased from 80 to 90");
    assert(prodAfterIncrease?.stockQuantity === 110, "Global Product.stockQuantity increased from 100 to 110");

    // Verify linked StockMovement record
    const linkedMovementIncrease = await prisma.stockMovement.findUnique({
      where: { id: confirmedAdjIncrease.stockMovement.id },
    });
    assert(linkedMovementIncrease?.type === "IN", "Linked StockMovement has type IN");
    assert(linkedMovementIncrease?.quantity === 10, "Linked StockMovement quantity is 10");
    assert(linkedMovementIncrease?.reason?.includes(draftAdj.adjustmentNumber) || linkedMovementIncrease?.reference === draftAdj.adjustmentNumber, "StockMovement references adjustment number");

    // Consistency holds
    const syncAfterIncrease = await validateProductWarehouseConsistency(prodA.id, business.id, prisma);
    assert(syncAfterIncrease.isConsistent === true && syncAfterIncrease.warehouseSum === 110, "Location sum (90+20) == Global stock 110");

    // Test 23: Confirm Decrease Adjustment
    const draftAdjDecrease = await createWarehouseStockAdjustment(
      {
        businessId: business.id,
        warehouseId: defaultWh.id,
        productId: prodA.id,
        type: "Decrease",
        quantity: 15,
        unit: "Pcs",
        reason: "Damaged packaging in water leak",
      },
      prisma
    );
    const adjDecrease = await confirmWarehouseStockAdjustment(draftAdjDecrease.id, prisma);
    assert(adjDecrease.adjustment.status === "Confirmed", "Decrease adjustment confirmed successfully");
    const whStockAfterDecrease = await prisma.warehouseStock.findFirst({
      where: { warehouseId: defaultWh.id, productId: prodA.id },
    });
    const prodAfterDecrease = await prisma.product.findUnique({ where: { id: prodA.id } });
    assert(whStockAfterDecrease?.quantity === 75, "Warehouse stock decreased from 90 to 75");
    assert(prodAfterDecrease?.stockQuantity === 95, "Global stock decreased from 110 to 95");

    const linkedMovementDecrease = await prisma.stockMovement.findUnique({
      where: { id: adjDecrease.stockMovement.id },
    });
    assert(linkedMovementDecrease?.type === "OUT", "Linked StockMovement has type OUT");
    assert(linkedMovementDecrease?.quantity === 15, "Linked StockMovement quantity is 15");

    // Test 24: Guard against Decrease when location stock is insufficient
    let decreaseExceedsStockError = false;
    try {
      await createWarehouseStockAdjustment(
        {
          businessId: business.id,
          warehouseId: branchWh.id, // Has 20 units
          productId: prodA.id,
          type: "Decrease",
          quantity: 50, // Exceeds 20
          unit: "Pcs",
          reason: "Too large decrease",
        },
        prisma
      );
    } catch (err: any) {
      if (err.message.includes("Insufficient stock in warehouse")) {
        decreaseExceedsStockError = true;
      }
    }
    assert(decreaseExceedsStockError, "Decrease adjustment fails when warehouse stock is less than adjustment quantity");

    // Test 25: Reverse Decrease Adjustment (compensating increase)
    const reversedDecrease = await reverseWarehouseStockAdjustment(
      adjDecrease.adjustment.id,
      "Stock was salvaged and re-certified",
      prisma
    );
    assert(reversedDecrease.adjustment.status === "Reversed", "Decrease adjustment reversed");
    const whStockAfterRevDecrease = await prisma.warehouseStock.findFirst({
      where: { warehouseId: defaultWh.id, productId: prodA.id },
    });
    const prodAfterRevDecrease = await prisma.product.findUnique({ where: { id: prodA.id } });
    assert(whStockAfterRevDecrease?.quantity === 90, "Warehouse stock returned to 90 after reversing decrease");
    assert(prodAfterRevDecrease?.stockQuantity === 110, "Global stock returned to 110 after reversing decrease");

    // Compensating movement created for reversal
    const revMovement = await prisma.stockMovement.findFirst({
      where: { reference: `REV-${adjDecrease.adjustment.adjustmentNumber}` },
    });
    assert(revMovement?.type === "IN" && revMovement?.quantity === 15, "Compensating StockMovement IN created for reversed decrease");

    // Test 26: Reverse Increase Adjustment (compensating decrease)
    const reversedIncrease = await reverseWarehouseStockAdjustment(
      confirmedAdjIncrease.adjustment.id,
      "Duplicate shipment entry correction",
      prisma
    );
    assert(reversedIncrease.adjustment.status === "Reversed", "Increase adjustment reversed");
    const whStockAfterRevIncrease = await prisma.warehouseStock.findFirst({
      where: { warehouseId: defaultWh.id, productId: prodA.id },
    });
    const prodAfterRevIncrease = await prisma.product.findUnique({ where: { id: prodA.id } });
    assert(whStockAfterRevIncrease?.quantity === 80, "Warehouse stock returned to 80 after reversing increase");
    assert(prodAfterRevIncrease?.stockQuantity === 100, "Global stock returned to 100 after reversing increase");

    // Consistency check passes
    const syncFinal = await validateProductWarehouseConsistency(prodA.id, business.id, prisma);
    assert(syncFinal.isConsistent === true && syncFinal.warehouseSum === 100, "Final state is 100% synchronized (80 + 20 == 100)");

    // Test 27: Guard against deleting warehouse with transfers or adjustments
    let deleteBranchBlocked = false;
    try {
      await deleteWarehouse(branchWh.id, prisma);
    } catch (err: any) {
      if (err.message.includes("transfer history records") || err.message.includes("Cannot delete warehouse")) {
        deleteBranchBlocked = true;
      }
    }
    assert(deleteBranchBlocked, "deleteWarehouse guarded against deleting location referenced by transfer records");

    // -------------------------------------------------------------------------
    // GROUP 4: BACKUP & RESTORE INTEGRITY
    // -------------------------------------------------------------------------
    console.log("\n[GROUP 4] Backup & Restore Extensions...");

    // Test 28: getWorkspaceBackupData includes transfers, items, adjustments
    const backupData = await getWorkspaceBackupData(prisma);
    assert(Array.isArray(backupData.data.warehouseTransfers), "Backup data includes warehouseTransfers array");
    assert(Array.isArray(backupData.data.warehouseTransferItems), "Backup data includes warehouseTransferItems array");
    assert(Array.isArray(backupData.data.warehouseStockAdjustments), "Backup data includes warehouseStockAdjustments array");
    assert(Number(backupData.manifest.counts.warehouseTransfers) >= 2, "Manifest counts transfers correctly");
    assert(Number(backupData.manifest.counts.warehouseStockAdjustments) >= 2, "Manifest counts adjustments correctly");

    // Test 29: validateBackup succeeds
    const validationResult = await validateBackup(backupData, undefined, prisma);
    if (!validationResult.valid) {
      console.error("VALIDATION ERRORS:", validationResult.errors);
    }
    assert(validationResult.valid === true, "validateBackup validates backup payload with 0 errors");

    // Test 30: Restore into fresh isolated database
    console.log(`\nInitializing second isolated test database for restore at ${TEST_RESTORE_DB_PATH}...`);
    execSync(`DATABASE_URL="file:${TEST_RESTORE_DB_PATH}" npx prisma db push --skip-generate --accept-data-loss`, {
      stdio: "pipe",
      env: { ...process.env, DATABASE_URL: `file:${TEST_RESTORE_DB_PATH}` },
    });

    const restorePrisma = new PrismaClient({
      datasources: {
        db: {
          url: `file:${TEST_RESTORE_DB_PATH}`,
        },
      },
    });

    const restoreResult = await restoreWorkspace(backupData, { confirm: true, mode: "replace" }, restorePrisma);
    assert(restoreResult.success === true, "restoreWorkspace successfully restored workspace data");
    assert(restoreResult.restoredCounts.warehouses >= 3, "All warehouses restored");
    assert(restoreResult.restoredCounts.warehouseTransfers >= 2, "All warehouse transfers restored");
    assert(restoreResult.restoredCounts.warehouseStockAdjustments >= 2, "All stock adjustments restored");

    const restoredTransfersCount = await restorePrisma.warehouseTransfer.count();
    const restoredAdjustmentsCount = await restorePrisma.warehouseStockAdjustment.count();
    assert(restoredTransfersCount === backupData.data.warehouseTransfers!.length, "Restored transfer count matches backup");
    assert(restoredAdjustmentsCount === backupData.data.warehouseStockAdjustments!.length, "Restored adjustment count matches backup");

    // -------------------------------------------------------------------------
    // GROUP 5: CSV MODULE EXPORTS
    // -------------------------------------------------------------------------
    console.log("\n[GROUP 5] Module CSV Exports...");

    const transferCsv = await generateModuleCSV("warehouse-transfers", prisma);
    assert(transferCsv.csv.includes("Transfer Number"), "Transfer CSV has correct header");
    assert(transferCsv.csv.includes(draftTransfer.transferNumber), "Transfer CSV includes transferred record");
    assert(transferCsv.filename.startsWith("warehouse-transfers-export-"), "Transfer CSV filename formatted properly");

    const adjustmentCsv = await generateModuleCSV("stock-adjustments", prisma);
    assert(adjustmentCsv.csv.includes("Adjustment Number"), "Adjustment CSV has correct header");
    assert(adjustmentCsv.csv.includes(draftAdj.adjustmentNumber), "Adjustment CSV includes adjustment record");
    assert(adjustmentCsv.filename.startsWith("stock-adjustments-export-"), "Adjustment CSV filename formatted properly");

    await restorePrisma.$disconnect();
    await prisma.$disconnect();

    // -------------------------------------------------------------------------
    // GROUP 6: DATABASE SAFETY VERIFICATION
    // -------------------------------------------------------------------------
    console.log("\n[GROUP 6] Live Database Safety & Immutability Verification...");
    const liveDbFinalStat = fs.statSync(LIVE_DB_PATH);
    const liveDbFinalChecksum = getFileChecksum(LIVE_DB_PATH);

    assert(
      liveDbInitialChecksum === liveDbFinalChecksum,
      `Live dev.db SHA256 checksum is byte-for-byte identical:\n    Initial: ${liveDbInitialChecksum}\n    Final:   ${liveDbFinalChecksum}`
    );
    assert(
      liveDbInitialStat.size === liveDbFinalStat.size,
      `Live dev.db file size is identical (${liveDbInitialStat.size} bytes)`
    );

    // Clean up temporary databases
    if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
    if (fs.existsSync(`${TEST_DB_PATH}-journal`)) fs.unlinkSync(`${TEST_DB_PATH}-journal`);
    if (fs.existsSync(TEST_RESTORE_DB_PATH)) fs.unlinkSync(TEST_RESTORE_DB_PATH);
    if (fs.existsSync(`${TEST_RESTORE_DB_PATH}-journal`)) fs.unlinkSync(`${TEST_RESTORE_DB_PATH}-journal`);

    console.log("\n================================================================================");
    console.log(`ALL TESTS PASSED! (${passedTests}/${totalTests} assertions)`);
    console.log("================================================================================\n");
  } catch (err: any) {
    console.error("\n❌ TEST SUITE FAILED WITH ERROR:");
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  }
}

runTests();
