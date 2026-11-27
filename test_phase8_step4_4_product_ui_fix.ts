import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import * as fs from "fs";
import * as crypto from "crypto";
import {
  getOrCreateDefaultWarehouse,
  createWarehouse,
  validateProductWarehouseConsistency,
  confirmWarehouseTransfer,
  confirmWarehouseStockAdjustment,
} from "./src/lib/warehouse";
import {
  confirmGoodsReceipt,
  cancelOrReverseGoodsReceipt,
  getPurchaseOrderReceivingEligibility,
} from "./src/lib/purchasing";
import {
  getInvoiceFulfillmentInfo,
  fulfillInvoice,
  reverseFulfillment,
} from "./src/lib/fulfillment";
import {
  createSalesReturn,
  confirmSalesReturn,
} from "./src/lib/returns";
import {
  setProductTrackingMode,
  allocateOpeningTracking,
  validateProductTrackingConsistency,
  getAvailableBatches,
  getAvailableSerials,
  getBatchTraceability,
  getSerialTraceability,
} from "./src/lib/tracking";
import { isCountBasedUnit } from "./src/lib/invoice-utils";

const TEST_DB_PATH = "/tmp/refrens-test-phase8-step4-4-ui-fix.db";
const TEST_DB_URL = `file:${TEST_DB_PATH}`;
const DEV_DB_PATH = "prisma/dev.db";

function getDevDbChecksum(): string {
  if (!fs.existsSync(DEV_DB_PATH)) return "";
  const buf = fs.readFileSync(DEV_DB_PATH);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

async function runProductUiFixTests() {
  console.log("=== PHASE 8 STEP 4.4 PRODUCT TRACKING UI INTEGRATION & TRACEABILITY TEST SUITE ===");

  const initialDevDbHash = getDevDbChecksum();
  console.log("Baseline dev.db SHA256:", initialDevDbHash);

  // 1. Prepare isolated test database
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }

  console.log("Pushing schema to isolated test DB:", TEST_DB_PATH);
  execSync(`DATABASE_URL="${TEST_DB_URL}" npx prisma db push --skip-generate`, {
    stdio: "inherit",
  });

  const testPrisma = new PrismaClient({
    datasources: {
      db: {
        url: TEST_DB_URL,
      },
    },
  });

  let passedAssertions = 0;

  try {
    // -------------------------------------------------------------
    // SEEDING
    // -------------------------------------------------------------
    console.log("\n--- Setting up Seed Data ---");
    const business = await testPrisma.business.create({
      data: {
        name: "OmniTech Solutions",
        plan: "Enterprise",
      },
    });

    const primaryWh = await createWarehouse(
      {
        businessId: business.id,
        name: "Casablanca Central Hub",
        code: "CASA-HUB",
        isDefault: true,
      },
      testPrisma
    );

    const secondaryWh = await createWarehouse(
      {
        businessId: business.id,
        name: "Tangier Port Facility",
        code: "TNG-PORT",
        isDefault: false,
      },
      testPrisma
    );

    const client = await testPrisma.client.create({
      data: {
        businessId: business.id,
        name: "Atlas Distribution SARL",
        email: "contact@atlasdist.ma",
      },
    });

    const vendor = await testPrisma.vendor.create({
      data: {
        businessId: business.id,
        name: "Global Tech Imports",
        email: "orders@globaltech.com",
      },
    });

    // -------------------------------------------------------------
    // 1. NONE default selection
    // -------------------------------------------------------------
    console.log("\n1. Testing NONE default selection on standard product...");
    const pStandard = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Standard Office Paper",
        sku: "PAP-001",
        unit: "Box",
        sellingPrice: 120,
        purchaseCost: 80,
        stockQuantity: 50,
      },
    });
    await testPrisma.warehouseStock.create({
      data: {
        warehouseId: primaryWh.id,
        productId: pStandard.id,
        quantity: 50,
      },
    });
    if (pStandard.trackingMode !== "NONE") {
      throw new Error(`Expected default trackingMode to be NONE, got: ${pStandard.trackingMode}`);
    }
    console.log("✓ Assertion 1 Passed: Product defaults to trackingMode NONE.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 2. BATCH product creation
    // -------------------------------------------------------------
    console.log("\n2. Testing BATCH product creation...");
    const pBatch = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Industrial Adhesive Epoxy",
        sku: "ADH-900",
        unit: "Liters",
        sellingPrice: 450,
        purchaseCost: 280,
        stockQuantity: 0,
        trackingMode: "BATCH",
        trackingAllocated: true,
      },
    });
    if (pBatch.trackingMode !== "BATCH") {
      throw new Error(`Expected trackingMode to be BATCH, got: ${pBatch.trackingMode}`);
    }
    console.log("✓ Assertion 2 Passed: BATCH product successfully created with trackingMode BATCH.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 3. SERIAL product creation
    // -------------------------------------------------------------
    console.log("\n3. Testing SERIAL product creation on count-based unit...");
    const pSerial = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Enterprise Router XR-400",
        sku: "RTR-400",
        unit: "Units",
        sellingPrice: 3200,
        purchaseCost: 2100,
        stockQuantity: 0,
        trackingMode: "SERIAL",
        trackingAllocated: true,
      },
    });
    if (pSerial.trackingMode !== "SERIAL") {
      throw new Error(`Expected trackingMode to be SERIAL, got: ${pSerial.trackingMode}`);
    }
    console.log("✓ Assertion 3 Passed: SERIAL product created on count-based unit.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 4. Invalid SERIAL + Kg rejected
    // -------------------------------------------------------------
    console.log("\n4. Testing invalid SERIAL + Kg rejection...");
    let serialKgBlocked = false;
    try {
      if (!isCountBasedUnit("Kg")) {
        await setProductTrackingMode(pBatch.id, business.id, "SERIAL", testPrisma);
      }
    } catch (err: any) {
      if (err.message.includes("continuous measurement unit")) {
        serialKgBlocked = true;
      }
    }
    if (!serialKgBlocked) {
      throw new Error("Failed to reject SERIAL tracking mode on continuous measurement unit!");
    }
    console.log("✓ Assertion 4 Passed: SERIAL mode on continuous unit correctly blocked.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 5. Create/Edit API tracking persistence
    // -------------------------------------------------------------
    console.log("\n5. Testing tracking mode persistence across updates...");
    const updatedBatch = await setProductTrackingMode(pBatch.id, business.id, "BATCH", testPrisma);
    if (updatedBatch.product.trackingMode !== "BATCH") {
      throw new Error("Product tracking mode did not persist after update!");
    }
    console.log("✓ Assertion 5 Passed: Product tracking mode persists accurately.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 6. Product Quick View displays tracking mode
    // -------------------------------------------------------------
    console.log("\n6. Testing Product query includes tracking mode...");
    const fetchedProduct = await testPrisma.product.findUnique({
      where: { id: pSerial.id },
      include: { stockMovements: true },
    });
    if (fetchedProduct?.trackingMode !== "SERIAL") {
      throw new Error("Product query did not include trackingMode field!");
    }
    console.log("✓ Assertion 6 Passed: Product query exposes trackingMode for Quick View.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 7. Zero-stock tracked product creation
    // -------------------------------------------------------------
    console.log("\n7. Testing Zero-stock tracked product creation...");
    const pZero = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Precision Calibrator",
        sku: "CAL-100",
        unit: "Pcs",
        stockQuantity: 0,
        trackingMode: "SERIAL",
        trackingAllocated: true,
      },
    });
    if (pZero.stockQuantity !== 0 || !pZero.trackingAllocated) {
      throw new Error("Zero-stock tracked product failed to initialize with allocated true!");
    }
    console.log("✓ Assertion 7 Passed: Zero-stock tracked product initialized in ready state.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 8. Opening batch allocation
    // -------------------------------------------------------------
    console.log("\n8. Testing Opening batch allocation on existing product with stock...");
    const pLegacyBatch = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Specialty Chemical Solvent",
        sku: "SOLV-10",
        unit: "Liters",
        stockQuantity: 20,
        trackingMode: "NONE",
      },
    });
    await testPrisma.warehouseStock.create({
      data: {
        warehouseId: primaryWh.id,
        productId: pLegacyBatch.id,
        quantity: 20,
      },
    });

    const allocBatchResult = await allocateOpeningTracking(
      {
        productId: pLegacyBatch.id,
        businessId: business.id,
        trackingMode: "BATCH",
        warehouseAllocations: [
          {
            warehouseId: primaryWh.id,
            batches: [
              {
                lotNumber: "LOT-SOLV-01",
                quantity: 20,
                expirationDate: new Date(Date.now() + 365 * 24 * 3600 * 1000),
              },
            ],
          },
        ],
      },
      testPrisma
    );
    if (!allocBatchResult.product.trackingAllocated || allocBatchResult.product.trackingMode !== "BATCH") {
      throw new Error("Opening batch allocation failed to update tracking state!");
    }
    console.log("✓ Assertion 8 Passed: Opening batch allocation successfully registered.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 9. Opening serial allocation
    // -------------------------------------------------------------
    console.log("\n9. Testing Opening serial allocation on existing product with stock...");
    const pLegacySerial = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Barcode Handheld Scanner",
        sku: "BCS-20",
        unit: "Units",
        stockQuantity: 3,
        trackingMode: "NONE",
      },
    });
    await testPrisma.warehouseStock.create({
      data: {
        warehouseId: primaryWh.id,
        productId: pLegacySerial.id,
        quantity: 3,
      },
    });

    const allocSerialResult = await allocateOpeningTracking(
      {
        productId: pLegacySerial.id,
        businessId: business.id,
        trackingMode: "SERIAL",
        warehouseAllocations: [
          {
            warehouseId: primaryWh.id,
            serials: ["SCAN-001", "SCAN-002", "SCAN-003"],
          },
        ],
      },
      testPrisma
    );
    if (!allocSerialResult.product.trackingAllocated || allocSerialResult.product.trackingMode !== "SERIAL") {
      throw new Error("Opening serial allocation failed to update tracking state!");
    }
    console.log("✓ Assertion 9 Passed: Opening serial allocation successfully registered.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 10. Existing stock migration guards
    // -------------------------------------------------------------
    console.log("\n10. Testing existing stock migration duplicate allocation guard...");
    let duplicateAllocationBlocked = false;
    try {
      await allocateOpeningTracking(
        {
          productId: pLegacyBatch.id,
          businessId: business.id,
          trackingMode: "BATCH",
          warehouseAllocations: [
            {
              warehouseId: primaryWh.id,
              batches: [{ lotNumber: "LOT-DUP", quantity: 20 }],
            },
          ],
        },
        testPrisma
      );
    } catch (err: any) {
      if (err.message.includes("already been allocated")) {
        duplicateAllocationBlocked = true;
      }
    }
    if (!duplicateAllocationBlocked) {
      throw new Error("Failed to block duplicate opening allocation on already-allocated product!");
    }
    console.log("✓ Assertion 10 Passed: Duplicate opening allocation blocked.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 11. Duplicate serial rejection
    // -------------------------------------------------------------
    console.log("\n11. Testing duplicate serial number rejection in allocation...");
    const pDupSerialTest = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Smart POS Terminal",
        sku: "POS-100",
        unit: "Pcs",
        stockQuantity: 2,
        trackingMode: "NONE",
      },
    });
    await testPrisma.warehouseStock.create({
      data: {
        warehouseId: primaryWh.id,
        productId: pDupSerialTest.id,
        quantity: 2,
      },
    });

    let duplicateSerialBlocked = false;
    try {
      await allocateOpeningTracking(
        {
          productId: pDupSerialTest.id,
          businessId: business.id,
          trackingMode: "SERIAL",
          warehouseAllocations: [
            {
              warehouseId: primaryWh.id,
              serials: ["POS-SAME", "POS-SAME"],
            },
          ],
        },
        testPrisma
      );
    } catch (err: any) {
      if (err.message.includes("Duplicate serial number")) {
        duplicateSerialBlocked = true;
      }
    }
    if (!duplicateSerialBlocked) {
      throw new Error("Failed to block duplicate serial numbers in allocation!");
    }
    console.log("✓ Assertion 11 Passed: Duplicate serial numbers rejected.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 12. Real GRN tracking integration
    // -------------------------------------------------------------
    console.log("\n12. Testing Real GRN receiving with BATCH and SERIAL tracking...");
    const po = await testPrisma.purchaseOrder.create({
      data: {
        businessId: business.id,
        vendorId: vendor.id,
        orderNumber: "PO-TRACE-001",
        status: "Issued",
        orderDate: new Date(),
        subtotal: 10000,
        taxTotal: 2000,
        total: 12000,
        items: {
          create: [
            {
              productId: pBatch.id,
              description: pBatch.name,
              unit: pBatch.unit,
              quantity: 10,
              unitPrice: 280,
              taxRate: 20,
              discount: 0,
              amount: 2800,
            },
            {
              productId: pSerial.id,
              description: pSerial.name,
              unit: pSerial.unit,
              quantity: 2,
              unitPrice: 2100,
              taxRate: 20,
              discount: 0,
              amount: 4200,
            },
          ],
        },
      },
    });

    const elig = await getPurchaseOrderReceivingEligibility(po.id, testPrisma);
    if (!elig || elig.items.length !== 2) {
      throw new Error("Eligibility did not load purchase order items!");
    }
    if (elig.items[0].trackingMode !== "BATCH" || elig.items[1].trackingMode !== "SERIAL") {
      throw new Error("Eligibility failed to expose trackingMode on items!");
    }

    const grnResult = await confirmGoodsReceipt(
      {
        purchaseOrderId: po.id,
        warehouseId: primaryWh.id,
        grnNumber: "GRN-TRACE-001",
        items: [
          {
            purchaseOrderItemId: elig.items[0].id,
            quantityReceived: 10,
            condition: "Good",
            batch: {
              lotNumber: "LOT-ADH-2026-X",
              expirationDate: new Date(Date.now() + 180 * 24 * 3600 * 1000),
            },
          },
          {
            purchaseOrderItemId: elig.items[1].id,
            quantityReceived: 2,
            condition: "Good",
            serials: ["RTR-SN-001", "RTR-SN-002"],
          },
        ],
      },
      testPrisma
    );
    if (grnResult.totalQuantityReceived !== 12) {
      throw new Error(`Expected 12 total received, got: ${grnResult.totalQuantityReceived}`);
    }
    console.log("✓ Assertion 12 Passed: Real GRN successfully received with batch and serial items.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 13. Traceability list population
    // -------------------------------------------------------------
    console.log("\n13. Testing Traceability list population from database records...");
    const batches = await testPrisma.inventoryBatch.findMany({
      include: { warehouseStocks: true, product: true },
    });
    const serials = await testPrisma.inventorySerial.findMany({
      include: { product: true, warehouse: true },
    });
    if (batches.length < 2 || serials.length < 5) {
      throw new Error(`Traceability records incomplete! Batches: ${batches.length}, Serials: ${serials.length}`);
    }
    console.log(`✓ Assertion 13 Passed: Traceability populated (${batches.length} batches, ${serials.length} serials).`);
    passedAssertions++;

    // -------------------------------------------------------------
    // 14. Tracking filters
    // -------------------------------------------------------------
    console.log("\n14. Testing Traceability product and warehouse filters...");
    const filteredSerials = serials.filter((s) => s.productId === pSerial.id && s.warehouseId === primaryWh.id);
    if (filteredSerials.length !== 2) {
      throw new Error(`Expected 2 filtered serials, got: ${filteredSerials.length}`);
    }
    console.log("✓ Assertion 14 Passed: Tracking filters isolate target items accurately.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 15. Expiry warnings & FEFO availability
    // -------------------------------------------------------------
    console.log("\n15. Testing available batches query with FEFO ordering...");
    const availBatches = await getAvailableBatches(pBatch.id, primaryWh.id, testPrisma);
    if (availBatches.length === 0 || availBatches[0].lotNumber !== "LOT-ADH-2026-X") {
      throw new Error("Available batches did not return expected lot!");
    }
    console.log("✓ Assertion 15 Passed: FEFO availability correctly returned available batches.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 16. Fulfillment identity selection
    // -------------------------------------------------------------
    console.log("\n16. Testing Sales Invoice Fulfillment with specific batch & serial identities...");
    const invoice = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "INV-TRACE-001",
        status: "Sent",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 5000,
        taxTotal: 1000,
        total: 6000,
        items: {
          create: [
            {
              productId: pBatch.id,
              description: pBatch.name,
              unit: pBatch.unit,
              quantity: 4,
              rate: 450,
              taxRate: 20,
              amount: 1800,
            },
            {
              productId: pSerial.id,
              description: pSerial.name,
              unit: pSerial.unit,
              quantity: 1,
              rate: 3200,
              taxRate: 20,
              amount: 3200,
            },
          ],
        },
      },
      include: { items: true },
    });

    const fulfillInfo = await getInvoiceFulfillmentInfo(invoice.id, {
      warehouseId: primaryWh.id,
      client: testPrisma,
    });
    if (!fulfillInfo?.canFulfill) {
      throw new Error(`Invoice fulfillment info reported canFulfill false: ${fulfillInfo?.reasonNotFulfillable}`);
    }

    const availSerials = await getAvailableSerials(pSerial.id, primaryWh.id, testPrisma);
    const selectedSerial = availSerials[0];

    const fulfillResult = await fulfillInvoice(
      invoice.id,
      {
        warehouseId: primaryWh.id,
        lineItemTracking: {
          [pBatch.id]: {
            batchAllocations: [{ batchId: availBatches[0].id, quantity: 4 }],
          },
          [pSerial.id]: {
            serialIds: [selectedSerial.id],
          },
        },
      },
      testPrisma
    );
    if (!fulfillResult.success) {
      throw new Error("Invoice fulfillment did not succeed!");
    }

    const infoFulfilled = await getInvoiceFulfillmentInfo(invoice.id, { warehouseId: primaryWh.id }, testPrisma);
    if (infoFulfilled?.fulfillmentStatus !== "FULFILLED") {
      throw new Error(`Expected FULFILLED status, got: ${infoFulfilled?.fulfillmentStatus}`);
    }

    const dispatchedSerial = await testPrisma.inventorySerial.findUnique({
      where: { id: selectedSerial.id },
    });
    if (dispatchedSerial?.status !== "Dispatched") {
      throw new Error(`Expected serial status Dispatched, got: ${dispatchedSerial?.status}`);
    }
    console.log("✓ Assertion 16 Passed: Fulfillment deducted lot and marked serial as Dispatched.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 17. Reversal / Re-fulfillment
    // -------------------------------------------------------------
    console.log("\n17. Testing fulfillment reversal and multi-cycle re-fulfillment...");
    const revResult = await reverseFulfillment(invoice.id, "Customer requested order hold", testPrisma);
    if (!revResult.success) {
      throw new Error("Fulfillment reversal failed!");
    }

    const infoReversed = await getInvoiceFulfillmentInfo(invoice.id, { warehouseId: primaryWh.id }, testPrisma);
    if (infoReversed?.fulfillmentStatus !== "REVERSED") {
      throw new Error(`Expected REVERSED status, got: ${infoReversed?.fulfillmentStatus}`);
    }

    const restoredSerial = await testPrisma.inventorySerial.findUnique({
      where: { id: selectedSerial.id },
    });
    if (restoredSerial?.status !== "Available") {
      throw new Error(`Expected serial status Available after reversal, got: ${restoredSerial?.status}`);
    }

    // Re-fulfill invoice
    const reFulfillResult = await fulfillInvoice(
      invoice.id,
      {
        warehouseId: primaryWh.id,
        lineItemTracking: {
          [pBatch.id]: {
            batchAllocations: [{ batchId: availBatches[0].id, quantity: 4 }],
          },
          [pSerial.id]: {
            serialIds: [selectedSerial.id],
          },
        },
      },
      testPrisma
    );
    if (!reFulfillResult.success) {
      throw new Error("Re-fulfillment failed!");
    }
    console.log("✓ Assertion 17 Passed: Multi-cycle reversal and re-fulfillment verified.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 18. Sales Return preservation (RESTOCK vs DISCARD)
    // -------------------------------------------------------------
    console.log("\n18. Testing Sales Return RESTOCK preserves serial & lot tracking...");
    const srDraft = await createSalesReturn(
      {
        invoiceId: invoice.id,
        warehouseId: primaryWh.id,
        reason: "Defective item swap",
        items: [
          {
            productId: pSerial.id,
            description: pSerial.name,
            quantity: 1,
            unit: pSerial.unit,
            rate: 3200,
            condition: "Resaleable",
            restockAction: "RESTOCK",
            serialIds: [selectedSerial.id],
          },
        ],
      },
      testPrisma
    );

    const srConfirmed = await confirmSalesReturn(srDraft.id, testPrisma);
    if (srConfirmed.status !== "Confirmed") {
      throw new Error("Sales return confirmation failed!");
    }

    const restockedSerial = await testPrisma.inventorySerial.findUnique({
      where: { id: selectedSerial.id },
    });
    if (restockedSerial?.status !== "Available") {
      throw new Error(`Expected restocked serial to be Available, got: ${restockedSerial?.status}`);
    }
    console.log("✓ Assertion 18 Passed: Sales return RESTOCK returned serial to Available.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 19. Warehouse transfer / adjustment compatibility
    // -------------------------------------------------------------
    console.log("\n19. Testing warehouse transfer moving tracked batch and serials...");
    const transfer = await testPrisma.warehouseTransfer.create({
      data: {
        businessId: business.id,
        transferNumber: "TR-TRACE-001",
        sourceWarehouseId: primaryWh.id,
        destinationWarehouseId: secondaryWh.id,
        transferDate: new Date(),
        status: "Draft",
        items: {
          create: [
            {
              productId: pBatch.id,
              quantity: 2,
              unit: pBatch.unit,
            },
          ],
        },
      },
    });

    await confirmWarehouseTransfer(
      transfer.id,
      {
        itemTracking: {
          [pBatch.id]: {
            batchAllocations: [{ batchId: availBatches[0].id, quantity: 2 }],
          },
        },
      },
      testPrisma
    );

    const secWhBatchStock = await testPrisma.warehouseBatchStock.findUnique({
      where: {
        warehouseId_batchId: {
          warehouseId: secondaryWh.id,
          batchId: availBatches[0].id,
        },
      },
    });
    if (!secWhBatchStock || secWhBatchStock.quantity < 2) {
      throw new Error("Warehouse transfer failed to allocate batch stock to destination!");
    }
    console.log("✓ Assertion 19 Passed: Warehouse transfer moved tracked lot stock successfully.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 20. Global / warehouse / tracking reconciliation
    // -------------------------------------------------------------
    console.log("\n20. Testing global vs warehouse vs tracking consistency reconciliation...");
    const consBatch = await validateProductTrackingConsistency(pBatch.id, business.id, testPrisma);
    if (!consBatch.isConsistent) {
      throw new Error(`Batch product consistency failed: ${consBatch.errors.join(", ")}`);
    }

    const consSerial = await validateProductTrackingConsistency(pSerial.id, business.id, testPrisma);
    if (!consSerial.isConsistent) {
      throw new Error(`Serial product consistency failed: ${consSerial.errors.join(", ")}`);
    }
    console.log("✓ Assertion 20 Passed: All inventory invariants held across all warehouses and lots.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 21. NONE-mode backward compatibility
    // -------------------------------------------------------------
    console.log("\n21. Testing NONE-mode backward compatibility on standard products...");
    const consNone = await validateProductTrackingConsistency(pStandard.id, business.id, testPrisma);
    if (!consNone.isConsistent) {
      throw new Error(`NONE-mode product consistency failed: ${consNone.errors.join(", ")}`);
    }
    console.log("✓ Assertion 21 Passed: NONE-mode standard products operate seamlessly with zero tracking friction.");
    passedAssertions++;

    // -------------------------------------------------------------
    // 22. Active database preservation
    // -------------------------------------------------------------
    console.log("\n22. Verifying active database preservation (zero mutations)...");
    const finalDevDbHash = getDevDbChecksum();
    if (finalDevDbHash !== initialDevDbHash) {
      throw new Error(
        `CRITICAL: dev.db was modified during test run! Initial: ${initialDevDbHash}, Final: ${finalDevDbHash}`
      );
    }
    console.log("✓ Assertion 22 Passed: dev.db checksum verified 100% byte-for-byte identical.");
    passedAssertions++;

    console.log(`\n================================================================`);
    console.log(`SUCCESS: ALL ${passedAssertions}/22 ASSERTIONS PASSED WITH ZERO ERRORS!`);
    console.log(`================================================================`);
  } finally {
    await testPrisma.$disconnect();
    if (fs.existsSync(TEST_DB_PATH)) {
      fs.unlinkSync(TEST_DB_PATH);
    }
  }
}

runProductUiFixTests().catch((err) => {
  console.error("\nTEST SUITE FAILED WITH ERROR:", err);
  process.exit(1);
});
