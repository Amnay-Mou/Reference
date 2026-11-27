import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  getOrCreateDefaultWarehouse,
  initializeWarehouseStockFromProducts,
  reconcileWarehouseStock,
  listWarehouses,
  getWarehouse,
  createWarehouse,
  updateWarehouse,
  setDefaultWarehouse,
  deleteWarehouse,
} from "./src/lib/warehouse";
import { fulfillInvoice, reverseFulfillment } from "./src/lib/fulfillment";
import { confirmGoodsReceipt } from "./src/lib/purchasing";
import { confirmSalesReturn } from "./src/lib/returns";
import {
  getWorkspaceBackupData,
  validateBackup,
  restoreWorkspace,
  generateModuleCSV,
} from "./src/lib/backup-service";

const TEST_DB_PATH = "/tmp/refrens-test-phase8-step4-1.db";
const TEST_RESTORE_DB_PATH = "/tmp/refrens-test-phase8-step4-1-restore.db";
const LIVE_DB_PATH = path.join(process.cwd(), "prisma", "dev.db");

function getFileChecksum(filePath: string): string {
  const content = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(content).digest("hex");
}

async function runTests() {
  console.log("================================================================================");
  console.log("PHASE 8 STEP 4.1: AUTOMATED TEST SUITE — WAREHOUSE FOUNDATION & LOCATION INVENTORY");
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
      console.log(`  ✓ [PASS] ${msg}`);
      passedTests++;
    } else {
      console.error(`  ✗ [FAIL] ${msg}`);
      throw new Error(`Assertion failed: ${msg}`);
    }
  }

  try {
    // -------------------------------------------------------------------------
    // SETUP SEED DATA
    // -------------------------------------------------------------------------
    console.log("\n--- Setting up Business, Products, and Initial Balances ---");
    const business = await prisma.business.create({
      data: {
        id: "biz-p8s4",
        name: "Amnay Logistics SARL",
        currency: "MAD",
      },
    });

    const productA = await prisma.product.create({
      data: {
        id: "prod-item-1",
        businessId: business.id,
        name: "Enterprise Server Rack",
        sku: "SRV-001",
        category: "Hardware",
        unit: "Units",
        purchaseCost: 5000,
        sellingPrice: 7500,
        stockQuantity: 40,
        reorderThreshold: 5,
      },
    });

    const productB = await prisma.product.create({
      data: {
        id: "prod-item-2",
        businessId: business.id,
        name: "Bulk Optical Cable Fiber",
        sku: "FBR-002",
        category: "Merchandise",
        unit: "Meters",
        purchaseCost: 15.5,
        sellingPrice: 25,
        stockQuantity: 250.75, // Fractional decimal quantity
        reorderThreshold: 50,
      },
    });

    const productC = await prisma.product.create({
      data: {
        id: "prod-item-3",
        businessId: business.id,
        name: "Empty Pallet",
        sku: "PLT-003",
        category: "Supplies",
        unit: "Pcs",
        purchaseCost: 20,
        sellingPrice: 35,
        stockQuantity: 0, // Zero inventory item
        reorderThreshold: 10,
      },
    });

    assert(Boolean(productA && productB && productC), "Seed business and catalog products created");

    // -------------------------------------------------------------------------
    // TEST 1: Default Warehouse Creation
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 1: Default Warehouse Creation ---");
    const defaultWh = await getOrCreateDefaultWarehouse(business.id, prisma);
    assert(defaultWh.name === "Main Warehouse", "Default warehouse name is 'Main Warehouse'");
    assert(defaultWh.code === "WH-MAIN", "Default warehouse code is 'WH-MAIN'");
    assert(defaultWh.isDefault === true, "isDefault flag is true");
    assert(defaultWh.status === "Active", "Warehouse status is 'Active'");
    assert(defaultWh.businessId === business.id, "Warehouse linked to correct business");

    // Calling again returns the existing default warehouse
    const defaultWh2 = await getOrCreateDefaultWarehouse(business.id, prisma);
    assert(defaultWh.id === defaultWh2.id, "getOrCreateDefaultWarehouse is idempotent");

    // -------------------------------------------------------------------------
    // TEST 2: Exactly One Default Warehouse per Business
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 2: Exactly One Default Warehouse per Business ---");
    const secondWh = await createWarehouse(
      {
        businessId: business.id,
        name: "Casablanca Port Terminal Depot",
        code: "WH-PORT-01",
        isDefault: true,
      },
      prisma
    );

    assert(secondWh.isDefault === true, "Second warehouse created as default");

    const refreshedFirstWh = await prisma.warehouse.findUnique({
      where: { id: defaultWh.id },
    });
    assert(refreshedFirstWh?.isDefault === false, "First warehouse was automatically demoted to non-default");

    // Check count of default warehouses in database
    const defaultCount = await prisma.warehouse.count({
      where: { businessId: business.id, isDefault: true },
    });
    assert(defaultCount === 1, "Exactly one default warehouse exists in database");

    // Elevate back to first warehouse using setDefaultWarehouse
    await setDefaultWarehouse(business.id, defaultWh.id, prisma);
    const refreshedFirstWhAgain = await prisma.warehouse.findUnique({
      where: { id: defaultWh.id },
    });
    const refreshedSecondWh = await prisma.warehouse.findUnique({
      where: { id: secondWh.id },
    });
    assert(refreshedFirstWhAgain?.isDefault === true, "First warehouse reinstated as default");
    assert(refreshedSecondWh?.isDefault === false, "Second warehouse correctly demoted");

    // -------------------------------------------------------------------------
    // TEST 3: Warehouse Creation & Editing
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 3: Warehouse Creation & Editing ---");
    const thirdWh = await createWarehouse(
      {
        businessId: business.id,
        name: "Tangier Free Zone Hub",
        code: "WH-TNG-01",
        city: "Tangier",
        address: "Zone Franche d'Exportation, Ilot 4",
        status: "Active",
        notes: "High security export depot",
      },
      prisma
    );
    assert(thirdWh.name === "Tangier Free Zone Hub", "Third warehouse created successfully");
    assert(thirdWh.isDefault === false, "Third warehouse created as non-default");

    // Update details
    const updatedThirdWh = await updateWarehouse(
      thirdWh.id,
      {
        name: "Tangier Med Logistics Center",
        address: "Tangier Med Port Gate 2",
        notes: "Updated customs clearance facility",
      },
      prisma
    );
    assert(updatedThirdWh.name === "Tangier Med Logistics Center", "Warehouse name updated");
    assert(updatedThirdWh.address === "Tangier Med Port Gate 2", "Warehouse address updated");

    // -------------------------------------------------------------------------
    // TEST 4: Duplicate Warehouse Code Prevention
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 4: Duplicate Warehouse Code Prevention ---");
    let duplicateCodeThrown = false;
    try {
      await createWarehouse(
        {
          businessId: business.id,
          name: "Duplicate Code Warehouse",
          code: "WH-MAIN", // Existing code
        },
        prisma
      );
    } catch (err: any) {
      duplicateCodeThrown = true;
      assert(err.message.includes("already exists"), "Duplicate warehouse code error caught");
    }
    assert(duplicateCodeThrown, "Creation of duplicate warehouse code was rejected");

    // -------------------------------------------------------------------------
    // TEST 5: Active / Inactive Warehouse Behavior
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 5: Active / Inactive Warehouse Behavior ---");
    // Non-default warehouse can be deactivated
    const deactivatedWh = await updateWarehouse(
      thirdWh.id,
      { status: "Inactive" },
      prisma
    );
    assert(deactivatedWh.status === "Inactive", "Non-default warehouse successfully deactivated");

    // Default warehouse CANNOT be deactivated
    let defaultDeactivateBlocked = false;
    try {
      await updateWarehouse(
        defaultWh.id,
        { status: "Inactive" },
        prisma
      );
    } catch (err: any) {
      defaultDeactivateBlocked = true;
      assert(err.message.includes("default warehouse cannot be deactivated"), "Deactivation guard caught");
    }
    assert(defaultDeactivateBlocked, "Deactivation of default warehouse was strictly prevented");

    // Reactivate third warehouse
    await updateWarehouse(thirdWh.id, { status: "Active" }, prisma);

    // -------------------------------------------------------------------------
    // TEST 6: Stock Initialization from Existing Product Quantities
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 6: Stock Initialization from Existing Product Quantities ---");
    const initResult = await initializeWarehouseStockFromProducts(business.id, prisma);
    assert(initResult.success === true, "Initialization returned success");
    assert(initResult.totalProducts === 3, "All 3 catalog products evaluated");
    assert(initResult.initializedCount === 3, "All 3 products initialized in Default Warehouse");

    const stockA = await prisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: productA.id,
        },
      },
    });
    assert(stockA?.quantity === 40, "Product A warehouse stock matches Product.stockQuantity (40 Units)");

    const stockB = await prisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: productB.id,
        },
      },
    });
    assert(stockB?.quantity === 250.75, "Product B warehouse stock matches Product.stockQuantity (250.75 Meters)");

    const stockC = await prisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: productC.id,
        },
      },
    });
    assert(stockC?.quantity === 0, "Product C warehouse stock matches Product.stockQuantity (0 Pcs)");

    // -------------------------------------------------------------------------
    // TEST 7: No Duplicate Initialization (Idempotence)
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 7: No Duplicate Initialization (Idempotence) ---");
    const repeatInit = await initializeWarehouseStockFromProducts(business.id, prisma);
    assert(repeatInit.initializedCount === 0, "Zero new balances created on repeat initialization");
    assert(repeatInit.alreadyExistingCount === 3, "All 3 existing warehouse stock records recognized");

    const recheckStockA = await prisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: productA.id,
        },
      },
    });
    assert(recheckStockA?.quantity === 40, "Product A quantity remains exactly 40 (never doubled)");

    // -------------------------------------------------------------------------
    // TEST 8: No Stock Movement Duplication
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 8: No Stock Movement Duplication ---");
    const movementCount = await prisma.stockMovement.count({
      where: { productId: productA.id },
    });
    assert(movementCount === 0, "Zero artificial StockMovement IN records were created during initialization");

    // -------------------------------------------------------------------------
    // TEST 9: Global Stock Unchanged After Initialization
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 9: Global Stock Unchanged After Initialization ---");
    const freshProductA = await prisma.product.findUnique({ where: { id: productA.id } });
    const freshProductB = await prisma.product.findUnique({ where: { id: productB.id } });
    const freshProductC = await prisma.product.findUnique({ where: { id: productC.id } });
    assert(freshProductA?.stockQuantity === 40, "Product A global stockQuantity unchanged (40)");
    assert(freshProductB?.stockQuantity === 250.75, "Product B global stockQuantity unchanged (250.75)");
    assert(freshProductC?.stockQuantity === 0, "Product C global stockQuantity unchanged (0)");

    // -------------------------------------------------------------------------
    // TEST 10: Decimal Stock Quantities Preserved
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 10: Decimal Stock Quantities Preserved ---");
    assert(stockB?.quantity === 250.75, "Fractional quantity 250.75 strictly preserved in warehouse stock");

    // -------------------------------------------------------------------------
    // TEST 11: Reconciliation of Global vs Warehouse Quantities
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 11: Reconciliation of Global vs Warehouse Quantities ---");
    const reconciliation = await reconcileWarehouseStock(business.id, prisma);
    assert(reconciliation.isSynchronized === true, "Inventory state is 100% in sync");
    assert(reconciliation.discrepancyCount === 0, "Discrepancy count is 0");
    assert(reconciliation.synchronizedCount === 3, "Synchronized product count is 3");
    assert(
      Math.abs(reconciliation.totalGlobalUnits - 290.75) < 0.001,
      `Total global units (290.75) matches total: ${reconciliation.totalGlobalUnits}`
    );
    assert(
      Math.abs(reconciliation.totalWarehouseUnits - 290.75) < 0.001,
      `Total warehouse units (290.75) matches total: ${reconciliation.totalWarehouseUnits}`
    );

    // -------------------------------------------------------------------------
    // TEST 12: Invalid Warehouse / Product Relationships Rejected
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 12: Invalid Warehouse / Product Relationships Rejected ---");
    // Duplicate (warehouseId, productId) should throw unique constraint violation
    let uniqueConstraintThrown = false;
    try {
      await prisma.warehouseStock.create({
        data: {
          warehouseId: defaultWh.id,
          productId: productA.id,
          quantity: 10,
        },
      });
    } catch (err: any) {
      uniqueConstraintThrown = true;
    }
    assert(uniqueConstraintThrown, "Duplicate warehouseStock record rejected by composite unique constraint");

    // -------------------------------------------------------------------------
    // TEST 13: Warehouse Deletion with Existing Stock Blocked
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 13: Warehouse Deletion with Existing Stock Blocked ---");
    // Cannot delete default warehouse
    let deleteDefaultBlocked = false;
    try {
      await deleteWarehouse(defaultWh.id, prisma);
    } catch (err: any) {
      deleteDefaultBlocked = true;
      assert(err.message.includes("Cannot delete the default warehouse"), "Default warehouse deletion guard caught");
    }
    assert(deleteDefaultBlocked, "Deletion of default warehouse was rejected");

    // Cannot delete warehouse with stock
    // Add stock to secondWh
    await prisma.warehouseStock.create({
      data: {
        warehouseId: secondWh.id,
        productId: productA.id,
        quantity: 15,
      },
    });

    let deleteWithStockBlocked = false;
    try {
      await deleteWarehouse(secondWh.id, prisma);
    } catch (err: any) {
      deleteWithStockBlocked = true;
      assert(err.message.includes("non-zero stock balances"), "Non-zero stock deletion guard caught");
    }
    assert(deleteWithStockBlocked, "Deletion of warehouse with non-zero stock balances was rejected");

    // Clean up temporary test stock on secondWh so only defaultWh has stock
    await prisma.warehouseStock.deleteMany({
      where: { warehouseId: secondWh.id },
    });

    // Empty warehouse can be deleted cleanly
    const deleteEmptyResult = await deleteWarehouse(thirdWh.id, prisma);
    assert(deleteEmptyResult.success === true, "Empty warehouse without history deleted successfully");
    const checkDeleted = await prisma.warehouse.findUnique({ where: { id: thirdWh.id } });
    assert(checkDeleted === null, "Deleted warehouse no longer exists in database");

    // -------------------------------------------------------------------------
    // TEST 14: Legacy Inventory Functionality & Movement History Unaffected
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 14: Legacy Inventory Functionality & Movements ---");
    // Perform manual adjustment on Product A: from 40 to 45
    const updatedProdA = await prisma.product.update({
      where: { id: productA.id },
      data: { stockQuantity: 45 },
    });
    const movementManual = await prisma.stockMovement.create({
      data: {
        productId: productA.id,
        type: "IN",
        quantity: 5,
        previousStock: 40,
        newStock: 45,
        reference: "MANUAL-COUNT",
        reason: "Stock adjustment audit",
      },
    });
    assert(updatedProdA.stockQuantity === 45, "Product A updated to 45 units");
    assert(movementManual.quantity === 5, "Stock movement logged without requiring warehouseId");

    // Check reconciliation now detects discrepancy between global 45 and warehouse 40
    const recheckSync = await reconcileWarehouseStock(business.id, prisma);
    assert(recheckSync.isSynchronized === false, "Reconciliation accurately detects unallocated variance");
    assert(recheckSync.discrepancyCount === 1, "Exactly 1 discrepancy detected");
    const prodAItem = recheckSync.items.find((i) => i.productId === productA.id);
    assert(prodAItem?.difference === 5, "Variance (+5 units) detected accurately");

    // Align warehouse balance
    await prisma.warehouseStock.update({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: productA.id,
        },
      },
      data: { quantity: 45 },
    });
    const realignedSync = await reconcileWarehouseStock(business.id, prisma);
    assert(realignedSync.isSynchronized === true, "Reconciliation returns to in-sync after allocation");

    // -------------------------------------------------------------------------
    // TEST 15: GRN Receiving & Sales Fulfillment Regression Compatibility
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 15: GRN Receiving & Sales Fulfillment Compatibility ---");
    // Create Vendor & PO
    const vendor = await prisma.vendor.create({
      data: {
        businessId: business.id,
        name: "Global Server Supplier",
      },
    });

    const po = await prisma.purchaseOrder.create({
      data: {
        businessId: business.id,
        vendorId: vendor.id,
        orderNumber: "PUR-P8S4-01",
        status: "Issued",
        items: {
          create: [
            {
              productId: productA.id,
              description: "Enterprise Server Rack",
              quantity: 10,
              unitPrice: 5000,
              unit: "Units",
            },
          ],
        },
      },
      include: { items: true },
    });

    // Confirm GRN receipt of 5 units
    const grnResult = await confirmGoodsReceipt(
      {
        purchaseOrderId: po.id,
        deliveryReference: "DEL-8877",
        items: [
          {
            purchaseOrderItemId: po.items[0].id,
            quantityReceived: 5,
            condition: "Good",
          },
        ],
      },
      prisma
    );
    assert(Boolean(grnResult?.grn?.id), "GRN receipt confirmed successfully");

    const postGrnProdA = await prisma.product.findUnique({ where: { id: productA.id } });
    assert(postGrnProdA?.stockQuantity === 50, "Product A stock incremented by 5 to 50 via GRN");

    // Create Client & Invoice
    const client = await prisma.client.create({
      data: {
        businessId: business.id,
        name: "Tech Client Enterprise",
      },
    });

    const invoice = await prisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "A-P8S4-01",
        dueDate: new Date(),
        status: "Sent",
        items: {
          create: [
            {
              productId: productA.id,
              description: "Enterprise Server Rack",
              quantity: 10,
              rate: 7500,
              unit: "Units",
            },
          ],
        },
      },
      include: { items: true },
    });

    // Fulfill Invoice (deduct 10 units)
    const fulfillResult = await fulfillInvoice(invoice.id, undefined, prisma);
    assert(fulfillResult.success === true, "Invoice fulfilled successfully");
    const postFulfillProdA = await prisma.product.findUnique({ where: { id: productA.id } });
    assert(postFulfillProdA?.stockQuantity === 40, "Product A stock deducted by 10 to 40 via fulfillment");

    // -------------------------------------------------------------------------
    // TEST 16: Sales Return & Reversal Compatibility
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 16: Sales Return & Reversal Compatibility ---");
    // Create Sales Return for 2 units
    const salesReturn = await prisma.salesReturn.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceId: invoice.id,
        returnNumber: "SR-P8S4-01",
        status: "Draft",
        items: {
          create: [
            {
              productId: productA.id,
              description: "Enterprise Server Rack",
              quantity: 2,
              unit: "Units",
              condition: "Resaleable",
              restockAction: "RESTOCK",
            },
          ],
        },
      },
      include: { items: true },
    });

    // Confirm Return (restock 2 units)
    await confirmSalesReturn(salesReturn.id, prisma);
    const refreshedSr = await prisma.salesReturn.findUnique({ where: { id: salesReturn.id } });
    assert(refreshedSr?.status === "Confirmed", "Sales return confirmed successfully");
    const postReturnProdA = await prisma.product.findUnique({ where: { id: productA.id } });
    assert(postReturnProdA?.stockQuantity === 42, "Product A stock restored by 2 to 42 via return restock");

    // -------------------------------------------------------------------------
    // TEST 17: Backup Export / Restore Compatibility with Warehouses
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 17: Backup Export / Restore with Warehouses ---");
    const backupData = await getWorkspaceBackupData(prisma);
    assert(backupData.manifest.counts.warehouses !== undefined, "Manifest contains warehouses count");
    assert(backupData.manifest.counts.warehouseStocks !== undefined, "Manifest contains warehouseStocks count");
    assert(backupData.manifest.counts.warehouses === 2, "Manifest reports 2 warehouses");
    assert(backupData.data.warehouses?.length === 2, "Backup data contains 2 warehouse records");

    // Validate backup
    const validation = await validateBackup(backupData, undefined, prisma);
    assert(validation.valid === true, "Backup validation succeeded with zero errors");

    // Restore into isolated restore DB
    execSync(`DATABASE_URL="file:${TEST_RESTORE_DB_PATH}" npx prisma db push --skip-generate --accept-data-loss`, {
      stdio: "pipe",
      env: { ...process.env, DATABASE_URL: `file:${TEST_RESTORE_DB_PATH}` },
    });

    const restorePrisma = new PrismaClient({
      datasources: { db: { url: `file:${TEST_RESTORE_DB_PATH}` } },
    });

    const restoreResult = await restoreWorkspace(backupData, { confirm: true, mode: "replace" }, restorePrisma);
    assert(restoreResult.success === true, "Restore completed successfully");

    const restoredWarehouses = await restorePrisma.warehouse.findMany();
    assert(restoredWarehouses.length === 2, "Restored database has exactly 2 warehouses");
    const restoredStocks = await restorePrisma.warehouseStock.findMany();
    assert(restoredStocks.length >= 3, "Restored database has warehouse stocks");

    // Test Warehouse CSV export
    const whCSV = await generateModuleCSV("warehouses", restorePrisma);
    assert(whCSV.csv.includes("Main Warehouse"), "Warehouses CSV export contains 'Main Warehouse'");
    assert(whCSV.csv.includes("WH-MAIN"), "Warehouses CSV export contains 'WH-MAIN'");

    // -------------------------------------------------------------------------
    // TEST 18: Older Backup Backward Compatibility
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 18: Older Backup Backward Compatibility ---");
    // Strip warehouses and warehouseStocks to emulate a v1.0.0 backup
    const legacyBackup = JSON.parse(JSON.stringify(backupData));
    delete legacyBackup.data.warehouses;
    delete legacyBackup.data.warehouseStocks;
    delete legacyBackup.manifest.counts.warehouses;
    delete legacyBackup.manifest.counts.warehouseStocks;
    // In genuine v1.0.0 backups, warehouseId did not exist on movements, GRNs, or sales returns
    legacyBackup.data.stockMovements?.forEach((sm: any) => delete sm.warehouseId);
    legacyBackup.data.goodsReceivingNotes?.forEach((grn: any) => delete grn.warehouseId);
    legacyBackup.data.salesReturns?.forEach((sr: any) => delete sr.warehouseId);

    const legacyValidation = await validateBackup(legacyBackup, undefined, restorePrisma);
    assert(legacyValidation.valid === true, "Legacy backup validates successfully without warehouse records");

    const legacyRestoreResult = await restoreWorkspace(legacyBackup, { confirm: true, mode: "replace" }, restorePrisma);
    assert(legacyRestoreResult.success === true, "Legacy backup restores successfully without errors");

    const legacyWhCount = await restorePrisma.warehouse.count();
    assert(legacyWhCount === 0, "No warehouses present immediately after legacy restore");

    // Lazy provisioning and initialization on legacy data
    const lazyWh = await getOrCreateDefaultWarehouse(business.id, restorePrisma);
    assert(lazyWh.name === "Main Warehouse", "Default warehouse lazily provisioned on restored legacy workspace");
    const lazyInit = await initializeWarehouseStockFromProducts(business.id, restorePrisma);
    assert(lazyInit.success === true, "Legacy workspace seamlessly initialized with warehouse balances");

    await restorePrisma.$disconnect();

    // -------------------------------------------------------------------------
    // TEST 19: Absolute Zero Mutation Guard on Active dev.db
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 19: Absolute Zero Mutation Guard on Active dev.db ---");
    const liveDbFinalStat = fs.statSync(LIVE_DB_PATH);
    const liveDbFinalChecksum = getFileChecksum(LIVE_DB_PATH);

    assert(
      liveDbInitialStat.size === liveDbFinalStat.size,
      `Live dev.db size remained 100% unchanged (${liveDbInitialStat.size} vs ${liveDbFinalStat.size} bytes)`
    );
    assert(
      liveDbInitialStat.mtime.getTime() === liveDbFinalStat.mtime.getTime(),
      `Live dev.db mtime remained 100% unchanged (${liveDbInitialStat.mtime.toISOString()})`
    );
    assert(
      liveDbInitialChecksum === liveDbFinalChecksum,
      `Live dev.db SHA256 checksum remained 100% byte-for-byte identical: ${liveDbFinalChecksum}`
    );

    console.log("\n================================================================================");
    console.log(`ALL ${passedTests} / ${totalTests} TESTS PASSED SUCCESSFULLY!`);
    console.log("================================================================================");
  } finally {
    await prisma.$disconnect();
    // Cleanup temporary test databases
    if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
    if (fs.existsSync(`${TEST_DB_PATH}-journal`)) fs.unlinkSync(`${TEST_DB_PATH}-journal`);
    if (fs.existsSync(TEST_RESTORE_DB_PATH)) fs.unlinkSync(TEST_RESTORE_DB_PATH);
    if (fs.existsSync(`${TEST_RESTORE_DB_PATH}-journal`)) fs.unlinkSync(`${TEST_RESTORE_DB_PATH}-journal`);
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
