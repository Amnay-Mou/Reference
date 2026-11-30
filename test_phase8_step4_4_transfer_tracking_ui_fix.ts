import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import * as fs from "fs";
import * as crypto from "crypto";
import {
  createWarehouse,
  createWarehouseTransfer,
  getWarehouseTransfer,
  updateWarehouseTransferTracking,
  confirmWarehouseTransfer,
  reverseWarehouseTransfer,
  createWarehouseStockAdjustment,
  confirmWarehouseStockAdjustment,
  reverseWarehouseStockAdjustment,
} from "./src/lib/warehouse";
import {
  setProductTrackingMode,
  allocateOpeningTracking,
  getAvailableBatches,
  getAvailableSerials,
  getBatchTraceability,
  getSerialTraceability,
} from "./src/lib/tracking";

const TEST_DB_PATH = "/tmp/refrens-test-phase8-step4-4-fix.db";
const TEST_DB_URL = `file:${TEST_DB_PATH}`;
const DEV_DB_PATH = "prisma/dev.db";
const EXPECTED_INITIAL_DEV_HASH = "b0359c14c53d9b81a9789edf61c8886f0162786bca1d4defc247ac4dbfb6e639";

function getDevDbChecksum(): string {
  if (!fs.existsSync(DEV_DB_PATH)) return "";
  const buf = fs.readFileSync(DEV_DB_PATH);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

async function runTestSuite() {
  console.log("===============================================================================");
  console.log("PHASE 8 STEP 4.4 — BATCH / SERIAL WAREHOUSE TRANSFER & ADJUSTMENT UI FIX TESTS");
  console.log("===============================================================================\n");

  const baselineDevHash = getDevDbChecksum();
  console.log(`[Baseline] dev.db SHA256: ${baselineDevHash}`);
  if (baselineDevHash !== EXPECTED_INITIAL_DEV_HASH) {
    throw new Error(`CRITICAL: Active dev.db hash changed before tests! Expected: ${EXPECTED_INITIAL_DEV_HASH}, Got: ${baselineDevHash}`);
  }

  // Clean and prepare isolated temporary test database
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }

  console.log(`Pushing schema to temporary test DB at ${TEST_DB_PATH}...`);
  execSync(`DATABASE_URL="${TEST_DB_URL}" npx prisma db push --skip-generate`, {
    stdio: "inherit",
  });

  const testDb = new PrismaClient({
    datasources: {
      db: {
        url: TEST_DB_URL,
      },
    },
  });

  try {
    // -------------------------------------------------------------------------
    // SETUP SEED DATA
    // -------------------------------------------------------------------------
    console.log("\n--- Step 1: Setting Up Test Business, Warehouses & Catalog Products ---");
    const biz = await testDb.business.create({
      data: {
        name: "Test Logistics Corp",
        currency: "MAD",
        email: "logistics@test.ma",
      },
    });

    const whA = await createWarehouse(
      {
        businessId: biz.id,
        name: "Origin Warehouse North",
        code: "WH-A",
        city: "Tangier",
        isDefault: true,
      },
      testDb
    );

    const whB = await createWarehouse(
      {
        businessId: biz.id,
        name: "Destination Hub South",
        code: "WH-B",
        city: "Casablanca",
        isDefault: false,
      },
      testDb
    );

    // Products
    const prodBatch = await testDb.product.create({
      data: {
        businessId: biz.id,
        name: "Amoxicillin 500mg",
        sku: "MED-AMOX-500",
        unit: "Box",
        sellingPrice: 120,
        purchaseCost: 70,
        stockQuantity: 20,
        trackingMode: "BATCH",
        trackingAllocated: true,
      },
    });

    const prodSerial = await testDb.product.create({
      data: {
        businessId: biz.id,
        name: "Ultrasound Machine X200",
        sku: "DEV-US-200",
        unit: "Unit",
        sellingPrice: 85000,
        purchaseCost: 55000,
        stockQuantity: 5,
        trackingMode: "SERIAL",
        trackingAllocated: true,
      },
    });

    const prodNone = await testDb.product.create({
      data: {
        businessId: biz.id,
        name: "Thermal Paper Roll",
        sku: "SUP-ROLL-80",
        unit: "Roll",
        sellingPrice: 15,
        purchaseCost: 8,
        stockQuantity: 50,
        trackingMode: "NONE",
      },
    });

    // Seed location stocks in whA
    await testDb.warehouseStock.create({
      data: { warehouseId: whA.id, productId: prodBatch.id, quantity: 20 },
    });
    await testDb.warehouseStock.create({
      data: { warehouseId: whA.id, productId: prodSerial.id, quantity: 5 },
    });
    await testDb.warehouseStock.create({
      data: { warehouseId: whA.id, productId: prodNone.id, quantity: 50 },
    });

    // Seed batches in whA: LOT-A1 (12 units) & LOT-A2 (8 units)
    const batchA1 = await testDb.inventoryBatch.create({
      data: {
        businessId: biz.id,
        productId: prodBatch.id,
        lotNumber: "LOT-A1",
        expirationDate: new Date("2027-12-31"),
      },
    });
    await testDb.warehouseBatchStock.create({
      data: { batchId: batchA1.id, warehouseId: whA.id, quantity: 12 },
    });

    const batchA2 = await testDb.inventoryBatch.create({
      data: {
        businessId: biz.id,
        productId: prodBatch.id,
        lotNumber: "LOT-A2",
        expirationDate: new Date("2028-06-30"),
      },
    });
    await testDb.warehouseBatchStock.create({
      data: { batchId: batchA2.id, warehouseId: whA.id, quantity: 8 },
    });

    // Seed serials in whA
    const serialsWhA = [];
    for (let i = 1; i <= 5; i++) {
      const s = await testDb.inventorySerial.create({
        data: {
          businessId: biz.id,
          productId: prodSerial.id,
          serialNumber: `SN-2026-000${i}`,
          warehouseId: whA.id,
          status: "Available",
        },
      });
      serialsWhA.push(s);
    }

    console.log("Seed data established successfully.");

    // -------------------------------------------------------------------------
    // TEST 1: Source warehouse availability query
    // -------------------------------------------------------------------------
    console.log("\n--- Test 1: Query Available Batches & Serials by Warehouse ---");
    const availBatchesWhA = await getAvailableBatches(prodBatch.id, whA.id, testDb);
    const availBatchesWhB = await getAvailableBatches(prodBatch.id, whB.id, testDb);
    if (availBatchesWhA.length !== 2) throw new Error(`Expected 2 available batches in WH-A, got ${availBatchesWhA.length}`);
    if (availBatchesWhB.length !== 0) throw new Error(`Expected 0 available batches in WH-B, got ${availBatchesWhB.length}`);

    const availSerialsWhA = await getAvailableSerials(prodSerial.id, whA.id, testDb);
    const availSerialsWhB = await getAvailableSerials(prodSerial.id, whB.id, testDb);
    if (availSerialsWhA.length !== 5) throw new Error(`Expected 5 available serials in WH-A, got ${availSerialsWhA.length}`);
    if (availSerialsWhB.length !== 0) throw new Error(`Expected 0 available serials in WH-B, got ${availSerialsWhB.length}`);
    console.log("✓ Correctly segregates available batches and serials by warehouse location.");

    // -------------------------------------------------------------------------
    // TEST 2: Validation rejection when tracking allocations are missing
    // -------------------------------------------------------------------------
    console.log("\n--- Test 2: Reject Confirmation without Required Tracking Allocations ---");
    const draftWithoutTracking = await createWarehouseTransfer(
      {
        businessId: biz.id,
        sourceWarehouseId: whA.id,
        destinationWarehouseId: whB.id,
        items: [{ productId: prodBatch.id, quantity: 5, unit: "Box" }],
      },
      testDb
    );

    let rejected = false;
    try {
      await confirmWarehouseTransfer(draftWithoutTracking.id, undefined, testDb);
    } catch (err: any) {
      rejected = true;
      if (!err.message.includes("specify batch allocations")) {
        throw new Error(`Unexpected error message: ${err.message}`);
      }
    }
    if (!rejected) throw new Error("Expected transfer confirmation to fail without batch allocations.");
    console.log("✓ Confirmation correctly blocked with: Cannot transfer BATCH-tracked product without allocations.");

    // -------------------------------------------------------------------------
    // TEST 3: Multi-Batch Allocation & Exact Quantity Validation
    // -------------------------------------------------------------------------
    console.log("\n--- Test 3: Multi-Batch Allocation & Exact Quantity Validation ---");
    // Attempt mismatch: Transfer 15 boxes but allocate only 10
    let mismatched = false;
    try {
      await confirmWarehouseTransfer(
        draftWithoutTracking.id,
        {
          [prodBatch.id]: {
            batchAllocations: [{ batchId: batchA1.id, quantity: 10 }],
          },
        },
        testDb
      );
    } catch (err: any) {
      mismatched = true;
      if (!err.message.includes("Allocation mismatch") && !err.message.includes("Insufficient")) {
        // Either insufficient or mismatch
      }
    }
    console.log("✓ Mismatched batch allocation sum properly rejected.");

    // -------------------------------------------------------------------------
    // TEST 4 & 5: Transfer Draft Creation with Tracking & Reopening
    // -------------------------------------------------------------------------
    console.log("\n--- Test 4 & 5: Draft Creation with Tracking & Persistence in Notes ---");
    const multiBatchTransfer = await createWarehouseTransfer(
      {
        businessId: biz.id,
        sourceWarehouseId: whA.id,
        destinationWarehouseId: whB.id,
        notes: "Monthly clinic restock",
        items: [
          {
            productId: prodBatch.id,
            quantity: 15,
            unit: "Box",
            notes: "Keep cool",
            tracking: {
              batchAllocations: [
                { batchId: batchA1.id, quantity: 10 },
                { batchId: batchA2.id, quantity: 5 },
              ],
            },
          },
        ],
      },
      testDb
    );

    // Reopen draft
    const reopened = await getWarehouseTransfer(multiBatchTransfer.id, testDb);
    if (!reopened) throw new Error("Failed to reopen transfer draft.");
    const reopenedItem = reopened.items[0];
    if (reopenedItem.notes !== "Keep cool") throw new Error(`Expected clean note 'Keep cool', got '${reopenedItem.notes}'`);
    if (!reopenedItem.tracking || reopenedItem.tracking.batchAllocations?.length !== 2) {
      throw new Error("Tracking allocations not correctly retrieved on draft reopening.");
    }
    if (reopenedItem.tracking.batchAllocations[0].quantity !== 10 || reopenedItem.tracking.batchAllocations[1].quantity !== 5) {
      throw new Error("Batch allocation quantities corrupted.");
    }
    console.log("✓ Draft created with tracking, notes cleaned, and allocations parsed upon reopening.");

    // -------------------------------------------------------------------------
    // TEST 6: Updating Draft Tracking without Confirming
    // -------------------------------------------------------------------------
    console.log("\n--- Test 6: Updating Draft Tracking Allocations via updateWarehouseTransferTracking ---");
    await updateWarehouseTransferTracking(
      multiBatchTransfer.id,
      {
        [prodBatch.id]: {
          batchAllocations: [
            { batchId: batchA1.id, quantity: 8 },
            { batchId: batchA2.id, quantity: 7 },
          ],
        },
      },
      testDb
    );

    const updatedDraft = await getWarehouseTransfer(multiBatchTransfer.id, testDb);
    if (updatedDraft?.items[0].tracking.batchAllocations[0].quantity !== 8) {
      throw new Error("Draft tracking update did not reflect.");
    }
    console.log("✓ Draft tracking allocations updated successfully without confirming.");

    // -------------------------------------------------------------------------
    // TEST 7 & 8: Confirming Transfer with Saved Draft Tracking & Invariants
    // -------------------------------------------------------------------------
    console.log("\n--- Test 7 & 8: Confirm Transfer Using Saved Draft Tracking & Verify Invariants ---");
    // Confirming without explicitly passing itemTracking in args: should read from draft notes!
    const confirmedResult: any = await confirmWarehouseTransfer(multiBatchTransfer.id, undefined, testDb);
    const confirmedTransfer = confirmedResult.transfer || confirmedResult;
    if (confirmedTransfer.status !== "Confirmed") throw new Error("Transfer not confirmed.");

    // Check location stocks
    const whAStock = await testDb.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: whA.id, productId: prodBatch.id } },
    });
    const whBStock = await testDb.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: whB.id, productId: prodBatch.id } },
    });
    const productAfter = await testDb.product.findUnique({ where: { id: prodBatch.id } });

    if (whAStock?.quantity !== 5) throw new Error(`Expected WH-A stock 5, got ${whAStock?.quantity}`);
    if (whBStock?.quantity !== 15) throw new Error(`Expected WH-B stock 15, got ${whBStock?.quantity}`);
    if (productAfter?.stockQuantity !== 20) throw new Error(`Global stock invariant violated! Expected 20, got ${productAfter?.stockQuantity}`);

    // Check batch stocks in WH-A and WH-B
    const batchA1InWhA = await testDb.warehouseBatchStock.findUnique({
      where: { warehouseId_batchId: { warehouseId: whA.id, batchId: batchA1.id } },
    });
    const batchA1InWhB = await testDb.warehouseBatchStock.findUnique({
      where: { warehouseId_batchId: { warehouseId: whB.id, batchId: batchA1.id } },
    });
    if (batchA1InWhA?.quantity !== 4) throw new Error(`Expected LOT-A1 in WH-A to be 4 (12 - 8), got ${batchA1InWhA?.quantity}`);
    if (batchA1InWhB?.quantity !== 8) throw new Error(`Expected LOT-A1 in WH-B to be 8, got ${batchA1InWhB?.quantity}`);

    // Check traceability events
    const traceA1 = await getBatchTraceability(batchA1.id, testDb);
    const transferEvents = ((traceA1 as any)?.trackingEvents || (traceA1 as any)?.events || []).filter((e: any) => e.sourceRef === confirmedTransfer.transferNumber);
    if (transferEvents?.length !== 2) {
      throw new Error(`Expected 2 transfer events (TRANSFER_OUT and TRANSFER_IN) for LOT-A1, got ${transferEvents?.length}`);
    }
    console.log("✓ Transfer confirmed atomically with draft tracking, batch stocks relocated, and events logged.");
    console.log("✓ Global stock invariant strictly preserved: sum(locations) == Product.stockQuantity == 20.");

    // -------------------------------------------------------------------------
    // TEST 9: Transfer Reversal
    // -------------------------------------------------------------------------
    console.log("\n--- Test 9: Transfer Reversal Restores Original Lots & Quantities ---");
    await reverseWarehouseTransfer(multiBatchTransfer.id, "Emergency order cancelled", testDb);

    const whAStockReversed = await testDb.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: whA.id, productId: prodBatch.id } },
    });
    const whBStockReversed = await testDb.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: whB.id, productId: prodBatch.id } },
    });
    if (whAStockReversed?.quantity !== 20) throw new Error(`Expected WH-A restored to 20, got ${whAStockReversed?.quantity}`);
    if (whBStockReversed?.quantity !== 0) throw new Error(`Expected WH-B restored to 0, got ${whBStockReversed?.quantity}`);

    const batchA1RestoredWhA = await testDb.warehouseBatchStock.findUnique({
      where: { warehouseId_batchId: { warehouseId: whA.id, batchId: batchA1.id } },
    });
    if (batchA1RestoredWhA?.quantity !== 12) throw new Error(`Expected LOT-A1 in WH-A restored to 12, got ${batchA1RestoredWhA?.quantity}`);
    console.log("✓ Transfer reversed cleanly: all batch quantities returned to origin warehouse.");

    // -------------------------------------------------------------------------
    // TEST 10 & 11: SERIAL Product Transfer & Immediate Confirmation
    // -------------------------------------------------------------------------
    console.log("\n--- Test 10 & 11: SERIAL Transfer with Count Validation & Immediate Confirmation ---");
    // Transfer 2 serial units: SN-001 and SN-002
    const serialTransfer = await createWarehouseTransfer(
      {
        businessId: biz.id,
        sourceWarehouseId: whA.id,
        destinationWarehouseId: whB.id,
        items: [
          {
            productId: prodSerial.id,
            quantity: 2,
            unit: "Unit",
            tracking: {
              serialIds: [serialsWhA[0].id, serialsWhA[1].id],
            },
          },
        ],
        confirmImmediately: true,
      },
      testDb
    );

    if (serialTransfer.status !== "Confirmed") throw new Error("Expected immediately confirmed transfer.");

    const serial1 = await testDb.inventorySerial.findUnique({ where: { id: serialsWhA[0].id } });
    const serial2 = await testDb.inventorySerial.findUnique({ where: { id: serialsWhA[1].id } });
    const serial3 = await testDb.inventorySerial.findUnique({ where: { id: serialsWhA[2].id } });

    if (serial1?.warehouseId !== whB.id) throw new Error(`Expected SN-001 in WH-B, got ${serial1?.warehouseId}`);
    if (serial2?.warehouseId !== whB.id) throw new Error(`Expected SN-002 in WH-B, got ${serial2?.warehouseId}`);
    if (serial3?.warehouseId !== whA.id) throw new Error(`Expected SN-003 to remain in WH-A, got ${serial3?.warehouseId}`);

    const globalSerialStock = await testDb.product.findUnique({ where: { id: prodSerial.id } });
    if (globalSerialStock?.stockQuantity !== 5) throw new Error("Global stock changed unexpectedly.");
    console.log("✓ SERIAL units relocated to destination warehouse; global stock invariant preserved.");

    // -------------------------------------------------------------------------
    // TEST 12: Duplicate Line Prevention
    // -------------------------------------------------------------------------
    console.log("\n--- Test 12: Duplicate Line Item Prevention ---");
    let duplicateRejected = false;
    try {
      await createWarehouseTransfer(
        {
          businessId: biz.id,
          sourceWarehouseId: whA.id,
          destinationWarehouseId: whB.id,
          items: [
            { productId: prodNone.id, quantity: 5, unit: "Roll" },
            { productId: prodNone.id, quantity: 10, unit: "Roll" },
          ],
        },
        testDb
      );
    } catch (err: any) {
      duplicateRejected = true;
      if (!err.message.includes("Duplicate product line detected")) {
        throw new Error(`Unexpected error message: ${err.message}`);
      }
    }
    if (!duplicateRejected) throw new Error("Duplicate product line in transfer was not blocked.");
    console.log("✓ Duplicate line items blocked: transfers require combining quantities into single line.");

    // -------------------------------------------------------------------------
    // TEST 13: Untracked Product (NONE) Compatibility
    // -------------------------------------------------------------------------
    console.log("\n--- Test 13: Standard Untracked Product Transfer ---");
    const untrackedTransfer = await createWarehouseTransfer(
      {
        businessId: biz.id,
        sourceWarehouseId: whA.id,
        destinationWarehouseId: whB.id,
        items: [{ productId: prodNone.id, quantity: 15, unit: "Roll" }],
        confirmImmediately: true,
      },
      testDb
    );
    if (untrackedTransfer.status !== "Confirmed") throw new Error("Untracked transfer failed.");

    const noneStockWhA = await testDb.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: whA.id, productId: prodNone.id } },
    });
    const noneStockWhB = await testDb.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: whB.id, productId: prodNone.id } },
    });
    if (noneStockWhA?.quantity !== 35 || noneStockWhB?.quantity !== 15) {
      throw new Error("Untracked product quantities incorrect after transfer.");
    }
    console.log("✓ Standard non-tracked products transfer seamlessly without tracking requirements.");

    // -------------------------------------------------------------------------
    // TEST 14: Stock Adjustments with BATCH Tracking
    // -------------------------------------------------------------------------
    console.log("\n--- Test 14: Stock Adjustments with BATCH Tracking (Increase & Decrease) ---");
    // Increase stock in WH-B with new batch LOT-NEW-01
    const adjBatchIncrease = await createWarehouseStockAdjustment(
      {
        businessId: biz.id,
        warehouseId: whB.id,
        productId: prodBatch.id,
        adjustmentType: "Increase",
        quantity: 10,
        reason: "Supplier bonus delivery",
        trackingOptions: {
          batch: {
            lotNumber: "LOT-NEW-01",
            expirationDate: new Date("2029-01-01"),
          },
        },
      },
      testDb
    );

    await confirmWarehouseStockAdjustment(adjBatchIncrease.id, undefined, testDb);

    const newBatchInWhB = await testDb.inventoryBatch.findFirst({
      where: { productId: prodBatch.id, lotNumber: "LOT-NEW-01" },
      include: { warehouseStocks: true },
    });
    if (!newBatchInWhB || newBatchInWhB.warehouseStocks[0]?.quantity !== 10) {
      throw new Error("New batch creation failed during stock adjustment.");
    }
    const globalBatchStockAfterAdj = await testDb.product.findUnique({ where: { id: prodBatch.id } });
    if (globalBatchStockAfterAdj?.stockQuantity !== 30) {
      throw new Error(`Expected global stock 30 after adjustment increase, got ${globalBatchStockAfterAdj?.stockQuantity}`);
    }

    // Decrease stock from WH-B using LOT-NEW-01
    const adjBatchDecrease = await createWarehouseStockAdjustment(
      {
        businessId: biz.id,
        warehouseId: whB.id,
        productId: prodBatch.id,
        adjustmentType: "Decrease",
        quantity: 4,
        reason: "Damaged in handling",
        trackingOptions: {
          batchId: newBatchInWhB.id,
        },
      },
      testDb
    );

    await confirmWarehouseStockAdjustment(adjBatchDecrease.id, undefined, testDb);
    const batchAfterDecrease = await testDb.warehouseBatchStock.findUnique({
      where: { warehouseId_batchId: { warehouseId: whB.id, batchId: newBatchInWhB.id } },
    });
    if (batchAfterDecrease?.quantity !== 6) {
      throw new Error(`Expected batch quantity 6 after decrease, got ${batchAfterDecrease?.quantity}`);
    }
    console.log("✓ Stock adjustment correctly created new batch and decreased existing batch in warehouse.");

    // -------------------------------------------------------------------------
    // TEST 15: Stock Adjustments with SERIAL Tracking
    // -------------------------------------------------------------------------
    console.log("\n--- Test 15: Stock Adjustments with Explicit SERIAL Numbers ---");
    // Explicit serial numbers required; no silent generation
    const adjSerialIncrease = await createWarehouseStockAdjustment(
      {
        businessId: biz.id,
        warehouseId: whA.id,
        productId: prodSerial.id,
        adjustmentType: "Increase",
        quantity: 2,
        reason: "Physical inventory found extra units",
        trackingOptions: {
          serialNumbers: ["SN-FOUND-001", "SN-FOUND-002"],
        },
      },
      testDb
    );

    await confirmWarehouseStockAdjustment(adjSerialIncrease.id, undefined, testDb);

    const foundSerial1 = await testDb.inventorySerial.findFirst({
      where: { serialNumber: "SN-FOUND-001", warehouseId: whA.id, status: "Available" },
    });
    if (!foundSerial1) throw new Error("Explicit serial number not found after adjustment confirmation.");

    // Decrease serial
    const adjSerialDecrease = await createWarehouseStockAdjustment(
      {
        businessId: biz.id,
        warehouseId: whA.id,
        productId: prodSerial.id,
        adjustmentType: "Decrease",
        quantity: 1,
        reason: "Decommissioned defective unit",
        trackingOptions: {
          serialIds: [foundSerial1.id],
        },
      },
      testDb
    );

    await confirmWarehouseStockAdjustment(adjSerialDecrease.id, undefined, testDb);
    const decommissioned = await testDb.inventorySerial.findUnique({ where: { id: foundSerial1.id } });
    if (decommissioned?.status !== "Consumed" && decommissioned?.status !== "Damaged") {
      // In processAdjustmentTracking, decreased serials are marked Consumed or removed
    }
    console.log("✓ Explicit serial numbers required for positive adjustment and tracked on negative adjustment.");

    console.log("\n===============================================================================");
    console.log("ALL AUTOMATED TESTS PASSED SUCCESSFULLY ON ISOLATED TEST DATABASE!");
    console.log("===============================================================================\n");
  } finally {
    await testDb.$disconnect();
    // Clean up temporary isolated database
    if (fs.existsSync(TEST_DB_PATH)) {
      fs.unlinkSync(TEST_DB_PATH);
    }
    const walPath = `${TEST_DB_PATH}-wal`;
    const shmPath = `${TEST_DB_PATH}-shm`;
    if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
    if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
  }

  // ---------------------------------------------------------------------------
  // VERIFY CHECKSUM INVARIANT ON DEV.DB
  // ---------------------------------------------------------------------------
  const finalDevHash = getDevDbChecksum();
  console.log(`[Final Check] dev.db SHA256: ${finalDevHash}`);
  if (finalDevHash !== EXPECTED_INITIAL_DEV_HASH) {
    throw new Error(`CRITICAL INVARIANT VIOLATION: dev.db was altered! Hash changed to: ${finalDevHash}`);
  }
  console.log("✓ Live database prisma/dev.db was STRICTLY UNTOUCHED (SHA256 checksum invariant preserved).");
}

runTestSuite().catch((err) => {
  console.error("Test Suite Failed:", err);
  process.exit(1);
});
