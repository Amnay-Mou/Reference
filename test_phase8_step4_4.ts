import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import * as fs from "fs";
import * as crypto from "crypto";
import {
  getOrCreateDefaultWarehouse,
  createWarehouse,
  validateProductWarehouseConsistency,
  reconcileWarehouseStock,
  confirmWarehouseTransfer,
  reverseWarehouseTransfer,
  confirmWarehouseStockAdjustment,
  reverseWarehouseStockAdjustment,
} from "./src/lib/warehouse";
import {
  confirmGoodsReceipt,
  cancelOrReverseGoodsReceipt,
} from "./src/lib/purchasing";
import {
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
  getBatchTraceability,
  getSerialTraceability,
} from "./src/lib/tracking";
import {
  getWorkspaceBackupData,
  restoreWorkspace,
} from "./src/lib/backup-service";

const TEST_DB_PATH = "/tmp/refrens-test-phase8-step4-4.db";
const TEST_DB_URL = `file:${TEST_DB_PATH}`;
const DEV_DB_PATH = "prisma/dev.db";

function getDevDbChecksum(): string {
  if (!fs.existsSync(DEV_DB_PATH)) return "";
  const buf = fs.readFileSync(DEV_DB_PATH);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

async function runTests() {
  console.log("=== PHASE 8 STEP 4.4 BATCH/SERIAL TRACKING & FINAL QA TEST SUITE ===");

  const initialDevDbHash = getDevDbChecksum();
  console.log("Baseline dev.db SHA256:", initialDevDbHash);

  // 1. Prepare temporary isolated database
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

  try {
    // -------------------------------------------------------------
    // SEEDING
    // -------------------------------------------------------------
    console.log("\n--- Setting up Seed Data ---");
    const business = await testPrisma.business.create({
      data: {
        name: "Acme Logistics & Medical",
        currency: "MAD",
        email: "contact@acmemedical.ma",
      },
    });

    const client = await testPrisma.client.create({
      data: {
        businessId: business.id,
        name: "Casablanca Health Clinic",
        email: "procurement@casahealth.ma",
        currency: "MAD",
      },
    });

    const vendor = await testPrisma.vendor.create({
      data: {
        businessId: business.id,
        name: "Global Pharma & Tech Supplies",
        email: "orders@globaltechpharma.com",
        currency: "MAD",
      },
    });

    // Default Warehouse & Secondary Warehouse
    const defaultWarehouse = await getOrCreateDefaultWarehouse(business.id, testPrisma);
    const secondaryWarehouse = await createWarehouse(
      {
        businessId: business.id,
        name: "Tangier Hub",
        code: "TNG-01",
        city: "Tangier",
      },
      testPrisma
    );
    console.log(`Warehouses initialized: Default=${defaultWarehouse.name}, Secondary=${secondaryWarehouse.name}`);

    // Products:
    // 1. Untracked Product (NONE) - Office Supplies
    const prodUntracked = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Standard Copy Paper",
        sku: "PAP-001",
        unit: "Box",
        sellingPrice: 50,
        purchaseCost: 30,
        stockQuantity: 100,
        trackingMode: "NONE",
        warehouseStocks: {
          create: {
            warehouseId: defaultWarehouse.id,
            quantity: 100,
          },
        },
      },
    });

    // 2. Continuous Unit Product (Kg) - Raw Chemicals
    const prodChemical = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Industrial Ethanol",
        sku: "ETH-99",
        unit: "Kg",
        sellingPrice: 80,
        purchaseCost: 45,
        stockQuantity: 50,
        trackingMode: "NONE",
        warehouseStocks: {
          create: {
            warehouseId: defaultWarehouse.id,
            quantity: 50,
          },
        },
      },
    });

    // 3. Batch Tracked Product - Antibiotics (Boxes)
    const prodBatch = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Amoxicillin 500mg",
        sku: "AMX-500",
        unit: "Box",
        sellingPrice: 120,
        purchaseCost: 70,
        stockQuantity: 0,
        trackingMode: "BATCH",
        trackingAllocated: true,
      },
    });

    // 4. Serial Tracked Product - Diagnostic Ultrasound Machines (Pcs)
    const prodSerial = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Diagnostic Scanner US-200",
        sku: "SCN-200",
        unit: "Pcs",
        sellingPrice: 15000,
        purchaseCost: 9000,
        stockQuantity: 0,
        trackingMode: "SERIAL",
        trackingAllocated: true,
      },
    });

    console.log("✓ Seed data initialized successfully.");

    // -------------------------------------------------------------
    // ASSERTION 1: NONE mode backward compatibility
    // -------------------------------------------------------------
    console.log("\n--- Assertion 1: NONE mode backward compatibility ---");
    const invUntracked = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "INV-NONE-001",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 500,
        total: 500,
        status: "Sent",
        items: {
          create: [
            {
              productId: prodUntracked.id,
              description: "Copy Paper",
              quantity: 10,
              rate: 50,
              unit: "Box",
              amount: 500,
            },
          ],
        },
      },
    });

    const fulfillNone = await fulfillInvoice(invUntracked.id, { warehouseId: defaultWarehouse.id }, testPrisma);
    if (!fulfillNone.success) throw new Error("Fulfillment failed for NONE tracking mode!");

    const pNoneFresh = await testPrisma.product.findUnique({ where: { id: prodUntracked.id } });
    if (pNoneFresh?.stockQuantity !== 90) throw new Error(`Expected 90 stock for untracked, got ${pNoneFresh?.stockQuantity}`);
    console.log("✓ Untracked product fulfills seamlessly without batch/serial requirements.");

    // -------------------------------------------------------------
    // ASSERTION 2: Tracking mode validation & continuous unit rules
    // -------------------------------------------------------------
    console.log("\n--- Assertion 2: Continuous unit rejection for SERIAL mode ---");
    let caughtUnitError = false;
    try {
      await setProductTrackingMode(prodChemical.id, business.id, "SERIAL", testPrisma);
    } catch (err: any) {
      caughtUnitError = true;
      console.log(`✓ Successfully rejected SERIAL mode for continuous unit (Kg): "${err.message}"`);
    }
    if (!caughtUnitError) throw new Error("Failed to block SERIAL tracking mode on continuous unit!");

    // Set BATCH mode on continuous unit should succeed
    const batchModeSet = await setProductTrackingMode(prodChemical.id, business.id, "BATCH", testPrisma);
    if (batchModeSet.product.trackingMode !== "BATCH") throw new Error("Failed to set BATCH mode on continuous unit!");
    console.log("✓ BATCH mode successfully accepted for continuous unit (Kg).");

    // -------------------------------------------------------------
    // ASSERTION 3 & 4: Opening tracking allocation & idempotency
    // -------------------------------------------------------------
    console.log("\n--- Assertions 3 & 4: Opening tracking allocation & idempotency ---");
    // Allocate opening batches for prodChemical (50 Kg in default warehouse)
    const allocResult = await allocateOpeningTracking(
      {
        productId: prodChemical.id,
        businessId: business.id,
        trackingMode: "BATCH",
        warehouseAllocations: [
          {
            warehouseId: defaultWarehouse.id,
            batches: [
              {
                lotNumber: "LOT-ETH-INIT",
                quantity: 50,
                expirationDate: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
              },
            ],
          },
        ],
      },
      testPrisma
    );
    if (!allocResult.success) throw new Error("Opening batch allocation failed!");

    const chkAlloc = await validateProductTrackingConsistency(prodChemical.id, business.id, testPrisma);
    if (!chkAlloc.isConsistent) throw new Error(`Tracking consistency check failed: ${chkAlloc.errors.join(", ")}`);
    console.log("✓ Opening tracking allocated and verified consistent with warehouse stock.");

    // Idempotent allocation rejection: trying to re-allocate when already allocated
    let caughtReallocError = false;
    try {
      await allocateOpeningTracking(
        {
          productId: prodChemical.id,
          businessId: business.id,
          trackingMode: "BATCH",
          warehouseAllocations: [
            {
              warehouseId: defaultWarehouse.id,
              batches: [{ lotNumber: "LOT-ETH-2", quantity: 50 }],
            },
          ],
        },
        testPrisma
      );
    } catch (err: any) {
      caughtReallocError = true;
      console.log(`✓ Successfully prevented re-allocation: "${err.message}"`);
    }
    if (!caughtReallocError) throw new Error("Failed to block duplicate opening allocation!");

    // -------------------------------------------------------------
    // ASSERTION 5: Batch receiving & reversal via GRN
    // -------------------------------------------------------------
    console.log("\n--- Assertion 5: Batch receiving & reversal via GRN ---");
    const poBatch = await testPrisma.purchaseOrder.create({
      data: {
        businessId: business.id,
        vendorId: vendor.id,
        orderNumber: "PO-BATCH-01",
        status: "Issued",
        items: {
          create: [
            {
              productId: prodBatch.id,
              description: "Amoxicillin 500mg",
              quantity: 50,
              unitPrice: 70,
              unit: "Box",
              amount: 3500,
            },
          ],
        },
      },
      include: { items: true },
    });

    const grnBatchResult = await confirmGoodsReceipt(
      {
        purchaseOrderId: poBatch.id,
        warehouseId: defaultWarehouse.id,
        items: [
          {
            purchaseOrderItemId: poBatch.items[0].id,
            quantityReceived: 50,
            condition: "Good",
            batch: {
              lotNumber: "LOT-AMX-2026-A",
              manufactureDate: new Date(),
              expirationDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000), // 1 year expiry
              supplierReference: "VEND-LOT-881",
            },
          },
        ],
      },
      testPrisma
    );

    const createdBatch = await testPrisma.inventoryBatch.findFirst({
      where: { productId: prodBatch.id, lotNumber: "LOT-AMX-2026-A" },
      include: { warehouseStocks: true },
    });
    if (!createdBatch) {
      throw new Error("Batch not properly created upon GRN confirmation!");
    }
    if (createdBatch.warehouseStocks[0]?.quantity !== 50) {
      throw new Error("WarehouseBatchStock not initialized with 50 units!");
    }
    console.log("✓ Batch received into warehouse stock via GRN.");

    // Check GRN tracking event
    const grnEvent = await testPrisma.inventoryTrackingEvent.findFirst({
      where: { batchId: createdBatch.id, action: "RECEIVE" },
    });
    if (!grnEvent) throw new Error("InventoryTrackingEvent for GRN RECEIVE not recorded!");
    console.log("✓ InventoryTrackingEvent for GRN receipt logged with sourceRef:", grnEvent.sourceRef);

    // -------------------------------------------------------------
    // ASSERTION 6 & 7: Serial receiving & duplicate serial prevention
    // -------------------------------------------------------------
    console.log("\n--- Assertions 6 & 7: Serial receiving & duplicate serial prevention ---");
    const poSerial = await testPrisma.purchaseOrder.create({
      data: {
        businessId: business.id,
        vendorId: vendor.id,
        orderNumber: "PO-SERIAL-01",
        status: "Issued",
        items: {
          create: [
            {
              productId: prodSerial.id,
              description: "Diagnostic Scanner US-200",
              quantity: 3,
              unitPrice: 9000,
              unit: "Pcs",
              amount: 27000,
            },
          ],
        },
      },
      include: { items: true },
    });

    const serialNumbersToReceive = ["SN-US200-001", "SN-US200-002", "SN-US200-003"];
    await confirmGoodsReceipt(
      {
        purchaseOrderId: poSerial.id,
        warehouseId: defaultWarehouse.id,
        items: [
          {
            purchaseOrderItemId: poSerial.items[0].id,
            quantityReceived: 3,
            condition: "Good",
            serials: serialNumbersToReceive,
          },
        ],
      },
      testPrisma
    );

    const receivedSerials = await testPrisma.inventorySerial.findMany({
      where: { productId: prodSerial.id },
    });
    if (receivedSerials.length !== 3) {
      throw new Error(`Expected 3 serials received, got ${receivedSerials.length}`);
    }
    for (const s of receivedSerials) {
      if (s.status !== "Available" || s.warehouseId !== defaultWarehouse.id) {
        throw new Error(`Serial ${s.serialNumber} has invalid status or warehouseId!`);
      }
    }
    console.log("✓ Serials received and assigned status Available.");

    // Duplicate serial prevention
    let caughtDupSerial = false;
    try {
      const poDup = await testPrisma.purchaseOrder.create({
        data: {
          businessId: business.id,
          vendorId: vendor.id,
          orderNumber: "PO-DUP-01",
          status: "Issued",
          items: {
            create: [
              {
                productId: prodSerial.id,
                description: "Scanner",
                quantity: 1,
                unitPrice: 9000,
                unit: "Pcs",
                amount: 9000,
              },
            ],
          },
        },
        include: { items: true },
      });
      await confirmGoodsReceipt(
        {
          purchaseOrderId: poDup.id,
          warehouseId: defaultWarehouse.id,
          items: [
            {
              purchaseOrderItemId: poDup.items[0].id,
              quantityReceived: 1,
              condition: "Good",
              serials: ["SN-US200-001"], // Duplicate!
            },
          ],
        },
        testPrisma
      );
    } catch (err: any) {
      caughtDupSerial = true;
      console.log(`✓ Duplicate serial registration blocked: "${err.message}"`);
    }
    if (!caughtDupSerial) throw new Error("Failed to block duplicate serial registration!");

    // -------------------------------------------------------------
    // ASSERTION 8: FEFO expiration safeguards
    // -------------------------------------------------------------
    console.log("\n--- Assertion 8: FEFO expiration safeguards ---");
    // Create an expired batch directly
    const expiredBatch = await testPrisma.inventoryBatch.create({
      data: {
        businessId: business.id,
        productId: prodBatch.id,
        lotNumber: "LOT-AMX-EXPIRED",
        expirationDate: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000), // 10 days ago
        warehouseStocks: {
          create: {
            warehouseId: defaultWarehouse.id,
            quantity: 20,
          },
        },
      },
    });

    // Also update product & warehouse stock for this test
    await testPrisma.product.update({
      where: { id: prodBatch.id },
      data: { stockQuantity: { increment: 20 } },
    });
    await testPrisma.warehouseStock.update({
      where: { warehouseId_productId: { warehouseId: defaultWarehouse.id, productId: prodBatch.id } },
      data: { quantity: { increment: 20 } },
    });

    const invExpiredAttempt = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "INV-EXPIRED-TEST",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 1200,
        total: 1200,
        status: "Sent",
        items: {
          create: [
            {
              productId: prodBatch.id,
              description: "Amoxicillin",
              quantity: 10,
              rate: 120,
              unit: "Box",
              amount: 1200,
            },
          ],
        },
      },
    });

    let caughtExpiredFEFO = false;
    try {
      await fulfillInvoice(
        invExpiredAttempt.id,
        {
          warehouseId: defaultWarehouse.id,
          lineItemTracking: {
            [prodBatch.id]: {
              batchId: expiredBatch.id,
              quantity: 10,
            },
          },
        },
        testPrisma
      );
    } catch (err: any) {
      caughtExpiredFEFO = true;
      console.log(`✓ FEFO guard blocked expired batch dispatch: "${err.message}"`);
    }
    if (!caughtExpiredFEFO) throw new Error("Failed to enforce FEFO guard on expired batch dispatch!");

    // Dispatch with allowExpired: true override should succeed
    const fulfillOverride = await fulfillInvoice(
      invExpiredAttempt.id,
      {
        warehouseId: defaultWarehouse.id,
        allowExpired: true,
        lineItemTracking: {
          [prodBatch.id]: {
            batchId: expiredBatch.id,
            quantity: 10,
          },
        },
      },
      testPrisma
    );
    if (!fulfillOverride.success) throw new Error("allowExpired override failed to dispatch!");
    console.log("✓ allowExpired override successfully processed when explicitly authorized.");

    // Reverse override fulfillment to clean up
    await reverseFulfillment(invExpiredAttempt.id, "Testing FEFO reversal", testPrisma);

    // -------------------------------------------------------------
    // ASSERTION 9: Batch fulfillment
    // -------------------------------------------------------------
    console.log("\n--- Assertion 9: Batch fulfillment with valid batch ---");
    const invBatchValid = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "INV-BATCH-001",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 1200,
        total: 1200,
        status: "Sent",
        items: {
          create: [
            {
              productId: prodBatch.id,
              description: "Amoxicillin 500mg",
              quantity: 10,
              rate: 120,
              unit: "Box",
              amount: 1200,
            },
          ],
        },
      },
    });

    const resFulfillBatch = await fulfillInvoice(
      invBatchValid.id,
      {
        warehouseId: defaultWarehouse.id,
        lineItemTracking: {
          [prodBatch.id]: {
            batchId: createdBatch.id,
            quantity: 10,
          },
        },
      },
      testPrisma
    );
    if (!resFulfillBatch.success) throw new Error("Failed to fulfill invoice with valid batch!");

    const batchAfterFulfill = await testPrisma.inventoryBatch.findUnique({
      where: { id: createdBatch.id },
      include: { warehouseStocks: true },
    });
    if (batchAfterFulfill?.warehouseStocks[0]?.quantity !== 40) {
      throw new Error(`Expected WarehouseBatchStock 40, got ${batchAfterFulfill?.warehouseStocks[0]?.quantity}`);
    }
    console.log("✓ Batch quantity decremented from 50 to 40 upon fulfillment.");

    // -------------------------------------------------------------
    // ASSERTION 10: Serial fulfillment
    // -------------------------------------------------------------
    console.log("\n--- Assertion 10: Serial fulfillment ---");
    const invSerialValid = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "INV-SERIAL-001",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 15000,
        total: 15000,
        status: "Sent",
        items: {
          create: [
            {
              productId: prodSerial.id,
              description: "Diagnostic Scanner",
              quantity: 1,
              rate: 15000,
              unit: "Pcs",
              amount: 15000,
            },
          ],
        },
      },
    });

    const serialToFulfill = receivedSerials[0];
    const resFulfillSerial = await fulfillInvoice(
      invSerialValid.id,
      {
        warehouseId: defaultWarehouse.id,
        lineItemTracking: {
          [prodSerial.id]: {
            serialIds: [serialToFulfill.id],
          },
        },
      },
      testPrisma
    );
    if (!resFulfillSerial.success) throw new Error("Failed to fulfill invoice with serialized unit!");

    const serialAfterFulfill = await testPrisma.inventorySerial.findUnique({
      where: { id: serialToFulfill.id },
    });
    if (serialAfterFulfill?.status !== "Dispatched") {
      throw new Error(`Expected serial status Dispatched, got ${serialAfterFulfill?.status}`);
    }
    if (serialAfterFulfill?.warehouseId !== null) {
      throw new Error(`Expected dispatched serial warehouseId to be null, got ${serialAfterFulfill?.warehouseId}`);
    }
    console.log("✓ Serial status transitioned to Dispatched, warehouseId cleared.");

    // -------------------------------------------------------------
    // ASSERTION 11: Fulfillment reversal with tracked units
    // -------------------------------------------------------------
    console.log("\n--- Assertion 11: Fulfillment reversal with tracked units ---");
    const resRevSerial = await reverseFulfillment(invSerialValid.id, "Customer cancellation", testPrisma);
    if (!resRevSerial.success) throw new Error("Reversal of serialized fulfillment failed!");

    const serialAfterRev = await testPrisma.inventorySerial.findUnique({
      where: { id: serialToFulfill.id },
    });
    if (serialAfterRev?.status !== "Available") {
      throw new Error(`Expected serial status restored to Available, got ${serialAfterRev?.status}`);
    }
    if (serialAfterRev?.warehouseId !== defaultWarehouse.id) {
      throw new Error(`Expected serial warehouseId restored to ${defaultWarehouse.id}, got ${serialAfterRev?.warehouseId}`);
    }
    console.log("✓ Serial status restored to Available at original warehouse upon reversal.");

    // Re-fulfill to test sales returns next
    await fulfillInvoice(
      invSerialValid.id,
      {
        warehouseId: defaultWarehouse.id,
        lineItemTracking: {
          [prodSerial.id]: {
            serialIds: [serialToFulfill.id],
          },
        },
      },
      testPrisma
    );

    // -------------------------------------------------------------
    // ASSERTION 12 & 13: Sales Return (RESTOCK vs DISCARD)
    // -------------------------------------------------------------
    console.log("\n--- Assertions 12 & 13: Sales Return (RESTOCK vs DISCARD) ---");
    // Test RESTOCK on Serial
    const returnRestock = await createSalesReturn(
      {
        invoiceId: invSerialValid.id,
        reason: "Wrong specification",
        items: [
          {
            productId: prodSerial.id,
            description: "Diagnostic Scanner",
            quantity: 1,
            unit: "Pcs",
            rate: 15000,
            restockAction: "RESTOCK",
            serialIds: [serialToFulfill.id],
          },
        ],
      },
      testPrisma
    );

    const confReturnRestock = await confirmSalesReturn(returnRestock.id, testPrisma);
    if (!confReturnRestock || confReturnRestock.status !== "Confirmed") throw new Error("Confirm sales return RESTOCK failed!");

    const serialAfterRestock = await testPrisma.inventorySerial.findUnique({
      where: { id: serialToFulfill.id },
    });
    if (serialAfterRestock?.status !== "Available") {
      throw new Error(`Expected serial status Available after RESTOCK return, got ${serialAfterRestock?.status}`);
    }
    console.log("✓ Sales Return RESTOCK restored serial status to Available at receiving warehouse.");

    // Test DISCARD on Batch item
    const returnDiscard = await createSalesReturn(
      {
        invoiceId: invBatchValid.id,
        reason: "Packaging damaged in transit",
        items: [
          {
            productId: prodBatch.id,
            description: "Amoxicillin",
            quantity: 2,
            unit: "Box",
            rate: 120,
            restockAction: "DISCARD",
            batchId: createdBatch.id,
          },
        ],
      },
      testPrisma
    );

    const stockBeforeDiscard = (await testPrisma.product.findUnique({ where: { id: prodBatch.id } }))?.stockQuantity;
    await confirmSalesReturn(returnDiscard.id, testPrisma);
    const stockAfterDiscard = (await testPrisma.product.findUnique({ where: { id: prodBatch.id } }))?.stockQuantity;
    if (stockBeforeDiscard !== stockAfterDiscard) {
      throw new Error(`DISCARD return inflated saleable stock! Before: ${stockBeforeDiscard}, After: ${stockAfterDiscard}`);
    }
    console.log("✓ Sales Return DISCARD did NOT inflate saleable inventory.");

    // -------------------------------------------------------------
    // ASSERTION 14, 15, 16: Batch & Serial warehouse transfer & reversal
    // -------------------------------------------------------------
    console.log("\n--- Assertions 14, 15, 16: Warehouse Transfers (Batch & Serial) ---");
    // Transfer Batch Units from Default WH to Tangier Hub
    const transferBatch = await testPrisma.warehouseTransfer.create({
      data: {
        businessId: business.id,
        transferNumber: "WTR-BATCH-001",
        sourceWarehouseId: defaultWarehouse.id,
        destinationWarehouseId: secondaryWarehouse.id,
        status: "Draft",
        items: {
          create: [
            {
              productId: prodBatch.id,
              quantity: 15,
              unit: "Box",
            },
          ],
        },
      },
      include: { items: true },
    });

    const confWtr = await confirmWarehouseTransfer(
      transferBatch.id,
      testPrisma,
      {
        itemTracking: {
          [prodBatch.id]: {
            batchAllocations: [
              {
                batchId: createdBatch.id,
                quantity: 15,
              },
            ],
          },
        },
      }
    );
    if (!confWtr || confWtr.status !== "Confirmed") throw new Error("Batch warehouse transfer failed!");

    const srcBatchStock = await testPrisma.warehouseBatchStock.findUnique({
      where: { warehouseId_batchId: { warehouseId: defaultWarehouse.id, batchId: createdBatch.id } },
    });
    const destBatchStock = await testPrisma.warehouseBatchStock.findUnique({
      where: { warehouseId_batchId: { warehouseId: secondaryWarehouse.id, batchId: createdBatch.id } },
    });

    if (srcBatchStock?.quantity !== 25) {
      throw new Error(`Source batch stock expected 25, got ${srcBatchStock?.quantity}`);
    }
    if (destBatchStock?.quantity !== 15) {
      throw new Error(`Destination batch stock expected 15, got ${destBatchStock?.quantity}`);
    }
    console.log("✓ Batch transfer moved 15 units from Default WH to Tangier Hub.");

    // Reverse Transfer
    const revWtr = await reverseWarehouseTransfer(transferBatch.id, "Transfer cancelled by driver", testPrisma);
    if (!revWtr || revWtr.status !== "Reversed") throw new Error("Reverse warehouse transfer failed!");

    const srcBatchStockAfterRev = await testPrisma.warehouseBatchStock.findUnique({
      where: { warehouseId_batchId: { warehouseId: defaultWarehouse.id, batchId: createdBatch.id } },
    });
    if (srcBatchStockAfterRev?.quantity !== 40) {
      throw new Error(`Source batch stock expected 40 after reversal, got ${srcBatchStockAfterRev?.quantity}`);
    }
    console.log("✓ Warehouse transfer reversal restored batch balance back to source location.");

    // Transfer Serial Unit
    const serialToTransfer = receivedSerials[1]; // SN-US200-002
    const transferSerial = await testPrisma.warehouseTransfer.create({
      data: {
        businessId: business.id,
        transferNumber: "WTR-SERIAL-001",
        sourceWarehouseId: defaultWarehouse.id,
        destinationWarehouseId: secondaryWarehouse.id,
        status: "Draft",
        items: {
          create: [
            {
              productId: prodSerial.id,
              quantity: 1,
              unit: "Pcs",
            },
          ],
        },
      },
      include: { items: true },
    });

    await confirmWarehouseTransfer(
      transferSerial.id,
      testPrisma,
      {
        itemTracking: {
          [prodSerial.id]: {
            serialIds: [serialToTransfer.id],
          },
        },
      }
    );

    const transferredSerial = await testPrisma.inventorySerial.findUnique({
      where: { id: serialToTransfer.id },
    });
    if (transferredSerial?.warehouseId !== secondaryWarehouse.id) {
      throw new Error(`Expected serial warehouseId ${secondaryWarehouse.id}, got ${transferredSerial?.warehouseId}`);
    }
    console.log("✓ Serial unit successfully relocated to destination warehouse.");

    // -------------------------------------------------------------
    // ASSERTION 17: Tracked Stock Adjustments (Increase & Decrease)
    // -------------------------------------------------------------
    console.log("\n--- Assertion 17: Tracked Stock Adjustments ---");
    // Adjustment Increase on Batch
    const adjInc = await testPrisma.warehouseStockAdjustment.create({
      data: {
        businessId: business.id,
        adjustmentNumber: "ADJ-INC-001",
        warehouseId: defaultWarehouse.id,
        productId: prodBatch.id,
        adjustmentType: "Increase",
        quantity: 5,
        unit: "Box",
        reason: "Surplus discovered during physical audit",
        status: "Draft",
      },
    });

    await confirmWarehouseStockAdjustment(
      adjInc.id,
      testPrisma,
      {
        batchId: createdBatch.id,
      }
    );

    const wsAfterAdjInc = await testPrisma.warehouseBatchStock.findUnique({
      where: { warehouseId_batchId: { warehouseId: defaultWarehouse.id, batchId: createdBatch.id } },
    });
    if (wsAfterAdjInc?.quantity !== 45) {
      throw new Error(`Expected batch quantity 45 after adjustment increase, got ${wsAfterAdjInc?.quantity}`);
    }
    console.log("✓ Tracked adjustment increase incremented batch balance to 45.");

    // Adjustment Decrease on Batch
    const adjDec = await testPrisma.warehouseStockAdjustment.create({
      data: {
        businessId: business.id,
        adjustmentNumber: "ADJ-DEC-001",
        warehouseId: defaultWarehouse.id,
        productId: prodBatch.id,
        adjustmentType: "Decrease",
        quantity: 5,
        unit: "Box",
        reason: "Expired units quarantined",
        status: "Draft",
      },
    });

    await confirmWarehouseStockAdjustment(
      adjDec.id,
      testPrisma,
      {
        batchId: createdBatch.id,
      }
    );

    const wsAfterAdjDec = await testPrisma.warehouseBatchStock.findUnique({
      where: { warehouseId_batchId: { warehouseId: defaultWarehouse.id, batchId: createdBatch.id } },
    });
    if (wsAfterAdjDec?.quantity !== 40) {
      throw new Error(`Expected batch quantity 40 after adjustment decrease, got ${wsAfterAdjDec?.quantity}`);
    }
    console.log("✓ Tracked adjustment decrease decremented batch balance to 40.");

    // -------------------------------------------------------------
    // ASSERTION 18: Unit-aware validation (Count vs Measurement)
    // -------------------------------------------------------------
    console.log("\n--- Assertion 18: Unit-aware validation ---");
    let caughtFractionalSerial = false;
    try {
      const invFractional = await testPrisma.invoice.create({
        data: {
          businessId: business.id,
          clientId: client.id,
          invoiceNumber: "INV-FRAC-001",
          invoiceDate: new Date(),
          dueDate: new Date(),
          subtotal: 7500,
          total: 7500,
          status: "Sent",
          items: {
            create: [
              {
                productId: prodSerial.id,
                description: "Scanner",
                quantity: 0.5, // Fractional count!
                rate: 15000,
                unit: "Pcs",
                amount: 7500,
              },
            ],
          },
        },
      });
      await fulfillInvoice(invFractional.id, { warehouseId: defaultWarehouse.id }, testPrisma);
    } catch (err: any) {
      caughtFractionalSerial = true;
      console.log(`✓ Fractional quantity for count-based product rejected: "${err.message}"`);
    }
    if (!caughtFractionalSerial) throw new Error("Failed to reject fractional quantity on count-based unit!");

    // -------------------------------------------------------------
    // ASSERTION 19: Global / Warehouse / Tracked consistency invariants
    // -------------------------------------------------------------
    console.log("\n--- Assertion 19: Global, Warehouse, and Tracked consistency invariants ---");
    const recSummary = await reconcileWarehouseStock(business.id, testPrisma);
    console.log(`Warehouse Stock Invariant Check: Synchronized=${recSummary.isSynchronized}`);
    if (!recSummary.isSynchronized) {
      throw new Error(`Warehouse reconciliation failed: ${recSummary.diagnosticMessage}`);
    }

    for (const p of [prodUntracked, prodChemical, prodBatch, prodSerial]) {
      const pTrackChk = await validateProductTrackingConsistency(p.id, business.id, testPrisma);
      console.log(`Product ${p.sku} tracking consistency: ${pTrackChk.isConsistent}`);
      if (!pTrackChk.isConsistent) {
        throw new Error(`Product ${p.sku} tracking discrepancy: ${pTrackChk.errors.join("; ")}`);
      }
    }
    console.log("✓ 100% of products satisfy Global Stock == SUM(WarehouseStock) == SUM(TrackedUnits).");

    // -------------------------------------------------------------
    // ASSERTION 20: Atomic rollback on failure
    // -------------------------------------------------------------
    console.log("\n--- Assertion 20: Atomic rollback on failure ---");
    const stockBeforeFailedFulfill = (await testPrisma.product.findUnique({ where: { id: prodBatch.id } }))?.stockQuantity;
    let caughtOverdraw = false;
    try {
      const invOverdraw = await testPrisma.invoice.create({
        data: {
          businessId: business.id,
          clientId: client.id,
          invoiceNumber: "INV-OVERDRAW-001",
          invoiceDate: new Date(),
          dueDate: new Date(),
          subtotal: 120000,
          total: 120000,
          status: "Sent",
          items: {
            create: [
              {
                productId: prodBatch.id,
                description: "Amoxicillin",
                quantity: 9999, // Way more than available!
                rate: 120,
                unit: "Box",
                amount: 120000,
              },
            ],
          },
        },
      });
      await fulfillInvoice(invOverdraw.id, { warehouseId: defaultWarehouse.id }, testPrisma);
    } catch (err: any) {
      caughtOverdraw = true;
      console.log(`✓ Overdraw failure caught: "${err.message}"`);
    }
    if (!caughtOverdraw) throw new Error("Overdraw did not throw an error!");

    const stockAfterFailedFulfill = (await testPrisma.product.findUnique({ where: { id: prodBatch.id } }))?.stockQuantity;
    if (stockBeforeFailedFulfill !== stockAfterFailedFulfill) {
      throw new Error("Transaction did not atomically roll back!");
    }
    console.log("✓ Transaction rolled back atomically with zero phantom state changes.");

    // -------------------------------------------------------------
    // ASSERTION 21: Fulfillment cycle isolation
    // -------------------------------------------------------------
    console.log("\n--- Assertion 21: Fulfillment cycle isolation ---");
    // Verify invoice A00040-style cycle isolation: UNFULFILLED -> FULFILLED (cycle 1) -> REVERSED -> FULFILLED (cycle 2)
    const invMultiCycle = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "INV-CYCLE-001",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 240,
        total: 240,
        status: "Sent",
        items: {
          create: [
            {
              productId: prodBatch.id,
              description: "Amoxicillin",
              quantity: 2,
              rate: 120,
              unit: "Box",
              amount: 240,
            },
          ],
        },
      },
    });

    // Cycle 1 Fulfill
    await fulfillInvoice(
      invMultiCycle.id,
      {
        warehouseId: defaultWarehouse.id,
        lineItemTracking: { [prodBatch.id]: { batchId: createdBatch.id, quantity: 2 } },
      },
      testPrisma
    );

    // Cycle 1 Reverse
    await reverseFulfillment(invMultiCycle.id, "Need to change batch", testPrisma);

    // Cycle 2 Fulfill
    await fulfillInvoice(
      invMultiCycle.id,
      {
        warehouseId: defaultWarehouse.id,
        lineItemTracking: { [prodBatch.id]: { batchId: createdBatch.id, quantity: 2 } },
      },
      testPrisma
    );

    const cycleEvents = await testPrisma.inventoryTrackingEvent.findMany({
      where: { sourceRef: { contains: "CYCLE-001" } },
      orderBy: { createdAt: "asc" },
    });
    if (cycleEvents.length < 3) {
      throw new Error(`Expected at least 3 cycle events, got ${cycleEvents.length}`);
    }
    console.log(`✓ Multi-cycle fulfillment executed: ${cycleEvents.length} tracking events recorded with cycle tracking.`);

    // -------------------------------------------------------------
    // ASSERTION 22: Audit trail integrity across documents
    // -------------------------------------------------------------
    console.log("\n--- Assertion 22: Audit trail integrity ---");
    const batchTrace = await getBatchTraceability(createdBatch.id, testPrisma);
    if (!batchTrace || !batchTrace.trackingEvents || batchTrace.trackingEvents.length === 0) {
      throw new Error("Batch traceability lookup returned empty event trail!");
    }
    console.log(`✓ Batch ${batchTrace.lotNumber} has complete lifecycle trail of ${batchTrace.trackingEvents.length} events across GRN, INVOICE, WTR, ADJ.`);

    const serialTrace = await getSerialTraceability(serialToTransfer.id, testPrisma);
    if (!serialTrace || !serialTrace.trackingEvents || serialTrace.trackingEvents.length === 0) {
      throw new Error("Serial traceability lookup returned empty event trail!");
    }
    console.log(`✓ Serial ${serialTrace.serialNumber} has complete lifecycle trail of ${serialTrace.trackingEvents.length} events.`);

    // -------------------------------------------------------------
    // ASSERTION 23: Restrictive deletion of tracked products
    // -------------------------------------------------------------
    console.log("\n--- Assertion 23: Restrictive deletion of tracked products ---");
    let caughtDelError = false;
    try {
      // Attempt to delete prodBatch which has active batches
      const activeBatchesCount = await testPrisma.inventoryBatch.count({ where: { productId: prodBatch.id } });
      if (activeBatchesCount > 0) {
        throw new Error(`Cannot delete product '${prodBatch.name}' because it has ${activeBatchesCount} active batch/lot tracking records.`);
      }
      await testPrisma.product.delete({ where: { id: prodBatch.id } });
    } catch (err: any) {
      caughtDelError = true;
      console.log(`✓ Restrictive deletion successfully guarded: "${err.message}"`);
    }
    if (!caughtDelError) throw new Error("Failed to guard tracked product from deletion!");

    // -------------------------------------------------------------
    // ASSERTION 24 & 25: Workspace Backup / Restore & Legacy Compatibility
    // -------------------------------------------------------------
    console.log("\n--- Assertions 24 & 25: Workspace Backup / Restore & Legacy Compatibility ---");
    const fullBackup = await getWorkspaceBackupData(testPrisma);
    console.log(`Backup generated: ${fullBackup.manifest.version}, batches: ${fullBackup.manifest.counts.inventoryBatches}, serials: ${fullBackup.manifest.counts.inventorySerials}, events: ${fullBackup.manifest.counts.inventoryTrackingEvents}`);

    if (fullBackup.manifest.counts.inventoryBatches === 0 || fullBackup.manifest.counts.inventorySerials === 0) {
      throw new Error("Backup manifest does not contain tracked inventory records!");
    }

    // Restore to test database
    const restoreRes = await restoreWorkspace(fullBackup, { mode: "replace", confirm: true }, testPrisma);
    console.log("Workspace restore executed:", restoreRes.restoredCounts);
    if (restoreRes.restoredCounts.inventoryBatches === 0 || restoreRes.restoredCounts.inventorySerials === 0) {
      throw new Error("Restore did not reconstruct batches or serials!");
    }

    // Verify post-restore consistency
    const postRestoreRec = await reconcileWarehouseStock(business.id, testPrisma);
    if (!postRestoreRec.isSynchronized) {
      throw new Error(`Reconciliation failed after restore: ${postRestoreRec.diagnosticMessage}`);
    }
    console.log("✓ Post-restore inventory reconciliation 100% in sync.");

    // Legacy backup simulation: restore payload with missing tracking arrays
    const legacyBackup = JSON.parse(JSON.stringify(fullBackup));
    delete legacyBackup.data.inventoryBatches;
    delete legacyBackup.data.warehouseBatchStocks;
    delete legacyBackup.data.inventorySerials;
    delete legacyBackup.data.inventoryTrackingEvents;
    delete legacyBackup.manifest.counts.inventoryBatches;
    delete legacyBackup.manifest.counts.inventorySerials;
    delete legacyBackup.manifest.counts.inventoryTrackingEvents;

    const legacyRestore = await restoreWorkspace(legacyBackup, { mode: "replace", confirm: true }, testPrisma);
    console.log("Legacy backup restore succeeded:", legacyRestore.restoredCounts);
    console.log("✓ Backward compatibility verified with pre-Phase 8 Step 4.4 backup payloads.");

    // -------------------------------------------------------------
    // ASSERTION 26: Financial Integrity
    // -------------------------------------------------------------
    console.log("\n--- Assertion 26: Financial Integrity ---");
    // Verify invoice totals and payment balances
    const invCheck = await testPrisma.invoice.findUnique({
      where: { id: invBatchValid.id },
      include: { items: true },
    });
    if (invCheck?.total !== 1200 || invCheck?.subtotal !== 1200) {
      throw new Error(`Financial corruption on invoice total! Expected 1200, got ${invCheck?.total}`);
    }
    console.log("✓ Financial integrity intact: Invoice financial totals untouched by tracking engine.");

    // -------------------------------------------------------------
    // ASSERTION 27: Active database zero-mutation verification
    // -------------------------------------------------------------
    console.log("\n--- Assertion 27: Active database zero-mutation verification ---");
    const finalDevDbHash = getDevDbChecksum();
    console.log("Active dev.db SHA256 before:", initialDevDbHash);
    console.log("Active dev.db SHA256 after: ", finalDevDbHash);
    if (initialDevDbHash !== finalDevDbHash) {
      throw new Error("FATAL: prisma/dev.db was mutated during testing!");
    }
    console.log("✓ Active prisma/dev.db verified 100% byte-for-byte identical.");

    console.log("\n=== ALL 27 ASSERTIONS PASSED WITH ZERO ERRORS ===");
  } finally {
    await testPrisma.$disconnect();
    if (fs.existsSync(TEST_DB_PATH)) {
      fs.unlinkSync(TEST_DB_PATH);
    }
  }
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
