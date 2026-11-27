import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import * as fs from "fs";
import {
  getOrCreateDefaultWarehouse,
  createWarehouse,
  validateProductWarehouseConsistency,
  reconcileWarehouseStock,
} from "./src/lib/warehouse";
import {
  confirmGoodsReceipt,
  cancelOrReverseGoodsReceipt,
} from "./src/lib/purchasing";
import {
  fulfillInvoice,
  reverseFulfillment,
  getInvoiceFulfillmentInfo,
} from "./src/lib/fulfillment";
import {
  createSalesReturn,
  confirmSalesReturn,
  getInvoiceReturnEligibility,
} from "./src/lib/returns";
import {
  getWorkspaceBackupData,
  restoreWorkspace,
} from "./src/lib/backup-service";

const TEST_DB_PATH = "/tmp/refrens-test-phase8-step4-3.db";
const TEST_DB_URL = `file:${TEST_DB_PATH}`;

async function runTests() {
  console.log("=== PHASE 8 STEP 4.3 COMPREHENSIVE INTEGRATION TEST ===");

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
    // 2. Seed initial business, client, vendor, warehouses, products
    console.log("\n--- Setting up Seed Data ---");
    const business = await testPrisma.business.create({
      data: {
        name: "Test Location Business",
        currency: "MAD",
        email: "test@location.com",
      },
    });

    const client = await testPrisma.client.create({
      data: {
        businessId: business.id,
        name: "Test Client Location",
        email: "client@test.com",
        currency: "MAD",
      },
    });

    const vendor = await testPrisma.vendor.create({
      data: {
        businessId: business.id,
        name: "Test Supplier Location",
        currency: "EUR",
      },
    });

    const defaultWarehouse = await getOrCreateDefaultWarehouse(business.id, testPrisma);
    console.log(`Default Warehouse: ${defaultWarehouse.name} (${defaultWarehouse.id})`);

    const secondaryWarehouse = await createWarehouse(
      {
        businessId: business.id,
        name: "Secondary Warehouse Tangier",
        code: "WH-TNG",
        city: "Tangier",
        status: "Active",
      },
      testPrisma
    );
    console.log(`Secondary Warehouse: ${secondaryWarehouse.name} (${secondaryWarehouse.id})`);

    // Create 3 catalog products
    // Prod A: 100 Pcs in Default WH
    const prodA = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Industrial Screws M8",
        sku: "SCREW-M8",
        unit: "Pcs",
        sellingPrice: 15,
        purchaseCost: 8,
        stockQuantity: 100,
        warehouseStocks: {
          create: {
            warehouseId: defaultWarehouse.id,
            quantity: 100,
          },
        },
      },
    });

    // Prod B: 50.5 Kg in Default WH
    const prodB = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Raw Copper Wire",
        sku: "COPPER-WIRE",
        unit: "Kg",
        sellingPrice: 120,
        purchaseCost: 80,
        stockQuantity: 50.5,
        warehouseStocks: {
          create: {
            warehouseId: defaultWarehouse.id,
            quantity: 50.5,
          },
        },
      },
    });

    // Prod C: 0 Pcs
    const prodC = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Electronic Switch Relay",
        sku: "RELAY-SW",
        unit: "Pcs",
        sellingPrice: 45,
        purchaseCost: 25,
        stockQuantity: 0,
        warehouseStocks: {
          create: {
            warehouseId: defaultWarehouse.id,
            quantity: 0,
          },
        },
      },
    });

    // Verify initial consistency
    console.log("\n--- Checking Initial Product-Warehouse Invariants ---");
    for (const p of [prodA, prodB, prodC]) {
      const consistency = await validateProductWarehouseConsistency(p.id, business.id, testPrisma);
      if (!consistency.isConsistent) {
        throw new Error(`Initial invariant failed for ${p.name}: ${consistency.error}`);
      }
      console.log(`✓ Product ${p.sku}: Global=${consistency.globalStock}, WhSum=${consistency.warehouseSum}`);
    }

    // 3. Test Purchase Order & Goods Receiving Note to Secondary Warehouse
    console.log("\n--- Test 1: Goods Receiving to Destination Warehouse ---");
    const po = await testPrisma.purchaseOrder.create({
      data: {
        businessId: business.id,
        vendorId: vendor.id,
        orderNumber: "PUR-00001",
        status: "Issued",
        currency: "EUR",
        items: {
          create: [
            { productId: prodC.id, description: prodC.name, quantity: 20, unitPrice: 25, unit: "Pcs", amount: 500 },
            { productId: prodB.id, description: prodB.name, quantity: 10, unitPrice: 80, unit: "Kg", amount: 800 },
          ],
        },
      },
      include: {
        items: true,
      },
    });

    const grnConfirmResult = await confirmGoodsReceipt(
      {
        purchaseOrderId: po.id,
        warehouseId: secondaryWarehouse.id,
        items: [
          { purchaseOrderItemId: po.items[0].id, quantityReceived: 20, condition: "Good" },
          { purchaseOrderItemId: po.items[1].id, quantityReceived: 10, condition: "Good" },
        ],
      },
      testPrisma
    );

    console.log(`GRN confirmed: ${grnConfirmResult.grn.grnNumber}`);
    if (grnConfirmResult.grn.warehouseId !== secondaryWarehouse.id) {
      throw new Error(`GRN warehouseId expected ${secondaryWarehouse.id}, got ${grnConfirmResult.grn.warehouseId}`);
    }

    // Check stocks
    const freshProdC = await testPrisma.product.findUnique({ where: { id: prodC.id } });
    const freshProdB = await testPrisma.product.findUnique({ where: { id: prodB.id } });

    if (freshProdC?.stockQuantity !== 20) {
      throw new Error(`Product C stock expected 20, got ${freshProdC?.stockQuantity}`);
    }
    if (freshProdB?.stockQuantity !== 60.5) {
      throw new Error(`Product B stock expected 60.5, got ${freshProdB?.stockQuantity}`);
    }

    const secStockC = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: secondaryWarehouse.id, productId: prodC.id } },
    });
    if (secStockC?.quantity !== 20) {
      throw new Error(`Secondary WH stock for Prod C expected 20, got ${secStockC?.quantity}`);
    }

    const secStockB = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: secondaryWarehouse.id, productId: prodB.id } },
    });
    if (secStockB?.quantity !== 10) {
      throw new Error(`Secondary WH stock for Prod B expected 10, got ${secStockB?.quantity}`);
    }

    // Verify consistency
    for (const pId of [prodB.id, prodC.id]) {
      const c = await validateProductWarehouseConsistency(pId, business.id, testPrisma);
      if (!c.isConsistent) throw new Error(`Discrepancy after GRN: ${c.error}`);
    }
    console.log("✓ GRN to Secondary Warehouse atomically incremented location and global stock, preserving consistency.");

    // 4. Test Damaged Item Condition (Must NOT inflate saleable stock)
    console.log("\n--- Test 2: Damaged GRN Items Do Not Inflate Stock ---");
    const po2 = await testPrisma.purchaseOrder.create({
      data: {
        businessId: business.id,
        vendorId: vendor.id,
        orderNumber: "PUR-00002",
        status: "Issued",
        items: {
          create: [
            { productId: prodC.id, description: prodC.name, quantity: 5, unitPrice: 25, unit: "Pcs", amount: 125 },
          ],
        },
      },
      include: {
        items: true,
      },
    });

    await confirmGoodsReceipt(
      {
        purchaseOrderId: po2.id,
        warehouseId: secondaryWarehouse.id,
        items: [{ purchaseOrderItemId: po2.items[0].id, quantityReceived: 5, condition: "Damaged" }],
      },
      testPrisma
    );

    const postDamagedC = await testPrisma.product.findUnique({ where: { id: prodC.id } });
    if (postDamagedC?.stockQuantity !== 20) {
      throw new Error(`Damaged items inflated saleable stock! Expected 20, got ${postDamagedC?.stockQuantity}`);
    }
    console.log("✓ Damaged goods correctly recorded without inflating saleable inventory.");

    // 5. Test GRN Reversal
    console.log("\n--- Test 3: GRN Reversal from Destination Warehouse ---");
    await cancelOrReverseGoodsReceipt(grnConfirmResult.grn.id, "Reversing test receipt", testPrisma);
    const postReversalC = await testPrisma.product.findUnique({ where: { id: prodC.id } });
    if (postReversalC?.stockQuantity !== 0) {
      throw new Error(`Product C stock after reversal expected 0, got ${postReversalC?.stockQuantity}`);
    }
    const postRevSecStockC = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: secondaryWarehouse.id, productId: prodC.id } },
    });
    if (postRevSecStockC?.quantity !== 0) {
      throw new Error(`Secondary WH stock for Prod C expected 0, got ${postRevSecStockC?.quantity}`);
    }
    console.log("✓ GRN reversal accurately deducted location and global stock.");

    // 6. Test Sales Invoice Fulfillment with Warehouse Location
    console.log("\n--- Test 4: Sales Invoice Fulfillment with Location Selection ---");
    // Re-receive 20 Pcs of Prod C into Secondary WH for tests
    await confirmGoodsReceipt(
      {
        purchaseOrderId: po.id,
        warehouseId: secondaryWarehouse.id,
        items: [{ purchaseOrderItemId: po.items[0].id, quantityReceived: 20, condition: "Good" }],
      },
      testPrisma
    );

    // Create Invoice for 15 Pcs of Prod A (in Default WH)
    const invoice1 = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "INV-LOC-001",
        status: "Sent",
        dueDate: new Date(),
        items: {
          create: [
            {
              product: { connect: { id: prodA.id } },
              description: prodA.name,
              quantity: 15,
              rate: 15,
              unit: "Pcs",
              amount: 225,
            },
          ],
        },
      },
    });

    // Check fulfillment info with Secondary Warehouse (has 0 Prod A)
    const infoSecWh = await getInvoiceFulfillmentInfo(invoice1.id, { warehouseId: secondaryWarehouse.id }, testPrisma);
    if (infoSecWh?.canFulfill) {
      throw new Error("Expected fulfillment to be unavailable in Secondary Warehouse (0 stock on hand)!");
    }
    console.log(`✓ Stock check for Secondary Warehouse correctly flagged insufficient stock: ${infoSecWh?.reasonNotFulfillable}`);

    // Check fulfillment info with Default Warehouse (has 100 Prod A)
    const infoDefWh = await getInvoiceFulfillmentInfo(invoice1.id, { warehouseId: defaultWarehouse.id }, testPrisma);
    if (!infoDefWh?.canFulfill) {
      throw new Error(`Expected fulfillment to be available in Default Warehouse: ${infoDefWh?.reasonNotFulfillable}`);
    }
    console.log("✓ Stock check for Default Warehouse correctly confirmed stock sufficiency.");

    // Fulfill from Default Warehouse
    const fulfillResult = await fulfillInvoice(
      invoice1.id,
      { warehouseId: defaultWarehouse.id, reason: "Order dispatched from Default WH" },
      testPrisma
    );
    console.log(`Fulfilled invoice: ${fulfillResult.invoiceNumber} from ${fulfillResult.warehouseName}`);

    const postFulfillA = await testPrisma.product.findUnique({ where: { id: prodA.id } });
    if (postFulfillA?.stockQuantity !== 85) {
      throw new Error(`Product A stock expected 85, got ${postFulfillA?.stockQuantity}`);
    }
    const defStockA = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWarehouse.id, productId: prodA.id } },
    });
    if (defStockA?.quantity !== 85) {
      throw new Error(`Default WH stock for Prod A expected 85, got ${defStockA?.quantity}`);
    }

    const fulfillMovement = await testPrisma.stockMovement.findFirst({
      where: { reference: `INV-${invoice1.invoiceNumber}`, type: "OUT" },
    });
    if (fulfillMovement?.warehouseId !== defaultWarehouse.id) {
      throw new Error(`Fulfillment movement expected warehouseId ${defaultWarehouse.id}, got ${fulfillMovement?.warehouseId}`);
    }
    console.log("✓ Fulfillment successfully decremented location stock and recorded warehouseId on StockMovement.");

    // Check info after fulfillment remembers dispatch warehouse
    const postFulfillInfo = await getInvoiceFulfillmentInfo(invoice1.id, {}, testPrisma);
    if (postFulfillInfo?.fulfillmentWarehouseId !== defaultWarehouse.id) {
      throw new Error(`Expected fulfillmentWarehouseId ${defaultWarehouse.id}, got ${postFulfillInfo?.fulfillmentWarehouseId}`);
    }
    console.log(`✓ Invoice fulfillment info identifies source warehouse: ${postFulfillInfo?.fulfillmentWarehouseName}`);

    // 7. Test Sales Return Restocking to a Specified Warehouse
    console.log("\n--- Test 5: Sales Return Restocking to Location ---");
    // Return 5 Pcs of Prod A, restock to Secondary Warehouse
    const sr = await createSalesReturn(
      {
        invoiceId: invoice1.id,
        warehouseId: secondaryWarehouse.id,
        status: "Confirmed",
        reason: "Customer partial return",
        items: [
          {
            productId: prodA.id,
            description: prodA.name,
            quantity: 5,
            unit: "Pcs",
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
        ],
      },
      testPrisma
    );

    console.log(`Sales Return confirmed: ${sr?.returnNumber}`);
    if (sr?.warehouseId !== secondaryWarehouse.id) {
      throw new Error(`Sales Return expected warehouseId ${secondaryWarehouse.id}, got ${sr?.warehouseId}`);
    }

    const postReturnA = await testPrisma.product.findUnique({ where: { id: prodA.id } });
    if (postReturnA?.stockQuantity !== 90) {
      throw new Error(`Product A stock expected 90, got ${postReturnA?.stockQuantity}`);
    }

    // Default WH was 85, Secondary WH gets 5 -> total 90
    const defAAfterReturn = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWarehouse.id, productId: prodA.id } },
    });
    const secAAfterReturn = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: secondaryWarehouse.id, productId: prodA.id } },
    });

    if (defAAfterReturn?.quantity !== 85 || secAAfterReturn?.quantity !== 5) {
      throw new Error(`Location breakdown failed! Def: ${defAAfterReturn?.quantity}, Sec: ${secAAfterReturn?.quantity}`);
    }

    const cReturn = await validateProductWarehouseConsistency(prodA.id, business.id, testPrisma);
    if (!cReturn.isConsistent) {
      throw new Error(`Discrepancy after sales return: ${cReturn.error}`);
    }
    console.log(`✓ Sales return restocked 5 Pcs to Secondary Warehouse. Global=${cReturn.globalStock}, WhSum=${cReturn.warehouseSum}`);

    // 8. Test Cycle-Aware Fulfillment Reversal
    console.log("\n--- Test 6: Cycle-Aware Fulfillment Reversal with Partial Return ---");
    // Net remaining reversible: 15 dispatched - 5 returned = 10 units to restore
    const revResult = await reverseFulfillment(invoice1.id, "Customer cancelled rest of order", testPrisma);
    console.log(`Reversed fulfillment: restored ${revResult.restoredCount} product lines.`);

    // Check Product A stock: was 90, +10 restored = 100
    const postRevA = await testPrisma.product.findUnique({ where: { id: prodA.id } });
    if (postRevA?.stockQuantity !== 100) {
      throw new Error(`Product A stock expected 100, got ${postRevA?.stockQuantity}`);
    }

    // Since original dispatch was from Default Warehouse, the 10 units must be restored to Default Warehouse (85 + 10 = 95)
    const defAFinal = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWarehouse.id, productId: prodA.id } },
    });
    const secAFinal = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: secondaryWarehouse.id, productId: prodA.id } },
    });

    if (defAFinal?.quantity !== 95 || secAFinal?.quantity !== 5) {
      throw new Error(`Location restoration mismatch! Def: ${defAFinal?.quantity} (exp 95), Sec: ${secAFinal?.quantity} (exp 5)`);
    }

    const cFinalA = await validateProductWarehouseConsistency(prodA.id, business.id, testPrisma);
    if (!cFinalA.isConsistent) {
      throw new Error(`Discrepancy after fulfillment reversal: ${cFinalA.error}`);
    }
    console.log(`✓ Cycle-aware reversal restored 10 units to original Default WH without double-restocking the 5 units returned to Secondary WH! Global=${cFinalA.globalStock}, WhSum=${cFinalA.warehouseSum}`);

    // 9. Global Reconciliation Check across all products
    console.log("\n--- Test 7: Full Reconciliation Verification ---");
    const recSummary = await reconcileWarehouseStock(business.id, testPrisma);
    console.log(`Reconciliation status: ${recSummary.isSynchronized ? "SYNCHRONIZED" : "DISCREPANCY"}`);
    console.log(`Total Products: ${recSummary.totalProducts}, In Sync: ${recSummary.synchronizedCount}`);
    if (!recSummary.isSynchronized || recSummary.discrepancyCount > 0) {
      throw new Error(`Reconciliation failed: ${recSummary.diagnosticMessage}`);
    }
    console.log("✓ Invariant verified: SUM(WarehouseStock.quantity) == Product.stockQuantity for 100% of products.");

    // 10. Test Workspace Backup & Restore with WarehouseId Preservation
    console.log("\n--- Test 8: Workspace Backup & Restore Validation ---");
    const backup = await getWorkspaceBackupData(testPrisma);
    console.log(`Backup created. Total products: ${backup.manifest.counts.products}, warehouses: ${backup.manifest.counts.warehouses}`);

    // Verify backup contains warehouseId on stock movements, GRNs, sales returns
    const grnInBackup = backup.data.goodsReceivingNotes?.find((g: any) => g.id === grnConfirmResult.grn.id);
    if (!grnInBackup || !grnInBackup.warehouseId) {
      throw new Error("Backup does not preserve warehouseId on GoodsReceivingNote!");
    }

    const srInBackup = backup.data.salesReturns?.find((s: any) => s.id === sr?.id);
    if (!srInBackup || !srInBackup.warehouseId) {
      throw new Error("Backup does not preserve warehouseId on SalesReturn!");
    }

    const smInBackup = backup.data.stockMovements?.find((m: any) => m.reference?.startsWith("INV-"));
    if (!smInBackup || !smInBackup.warehouseId) {
      throw new Error("Backup does not preserve warehouseId on StockMovement!");
    }
    console.log("✓ Backup payload accurately preserves warehouseId on GRNs, Sales Returns, and Stock Movements.");

    // Restore workspace in replace mode
    const restoreResult = await restoreWorkspace(backup, { mode: "replace", confirm: true }, testPrisma);
    console.log(`Restore completed:`, restoreResult.restoredCounts);

    const restoredRec = await reconcileWarehouseStock(business.id, testPrisma);
    if (!restoredRec.isSynchronized || restoredRec.discrepancyCount > 0) {
      throw new Error(`Reconciliation failed after restore: ${restoredRec.diagnosticMessage}`);
    }
    console.log("✓ Post-restore reconciliation 100% in sync.");

    console.log("\n=== ALL PHASE 8 STEP 4.3 TESTS PASSED PERFECTLY ===");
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
