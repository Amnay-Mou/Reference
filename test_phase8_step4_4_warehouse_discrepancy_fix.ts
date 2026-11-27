import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import * as fs from "fs";
import * as crypto from "crypto";
import {
  getOrCreateDefaultWarehouse,
  createWarehouse,
  initializeWarehouseStockFromProducts,
  reconcileWarehouseStock,
  validateProductWarehouseConsistency,
  createWarehouseTransfer,
  confirmWarehouseTransfer,
  createWarehouseStockAdjustment,
  confirmWarehouseStockAdjustment,
  reverseWarehouseStockAdjustment,
} from "./src/lib/warehouse";
import {
  confirmGoodsReceipt,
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

const TEST_DB_PATH = "/tmp/refrens-test-phase8-step4-4-discrepancy-fix.db";
const TEST_DB_URL = `file:${TEST_DB_PATH}`;
const DEV_DB_PATH = "prisma/dev.db";

function getDevDbChecksum(): string {
  if (!fs.existsSync(DEV_DB_PATH)) return "";
  const buf = fs.readFileSync(DEV_DB_PATH);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

async function runDiscrepancyFixTests() {
  console.log("=== PHASE 8 STEP 4.4 WAREHOUSE STOCK DISCREPANCY INVESTIGATION & FIX REGRESSION SUITE ===");

  const initialDevDbHash = getDevDbChecksum();
  console.log("1. Baseline dev.db SHA256:", initialDevDbHash);
  if (!initialDevDbHash) {
    throw new Error("Cannot find dev.db at baseline!");
  }

  // 1. Prepare isolated test database
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }

  console.log("2. Pushing schema to isolated test DB:", TEST_DB_PATH);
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

    const defaultWh = await createWarehouse(
      {
        businessId: business.id,
        name: "TestWH",
        code: "0555550",
        address: "888 rara",
        city: "Rabat",
        country: "Morocco",
        isDefault: true,
      },
      testPrisma
    );
    console.log(`✓ Default warehouse created: ${defaultWh.name} (${defaultWh.code})`);
    passedAssertions++;

    const secondaryWh = await createWarehouse(
      {
        businessId: business.id,
        name: "WH-2",
        code: "03330",
        address: "saca",
        city: "casa",
        country: "Morocco",
        isDefault: false,
      },
      testPrisma
    );
    console.log(`✓ Secondary warehouse created: ${secondaryWh.name} (${secondaryWh.code})`);
    passedAssertions++;

    const vendor = await testPrisma.vendor.create({
      data: {
        businessId: business.id,
        name: "Global Tech Supplier Ltd",
        currency: "USD",
      },
    });

    const client = await testPrisma.client.create({
      data: {
        businessId: business.id,
        name: "Enterprise Client Corp",
        email: "contact@enterprise.com",
      },
    });

    // -------------------------------------------------------------
    // TEST 1: REPRODUCTION & VERIFICATION OF SERIAL PRODUCT RECEIPT
    // -------------------------------------------------------------
    console.log("\n--- TEST 1: SERIAL PRODUCT INTAKE INTO WH-2 & INIT SAFETY ---");
    const serialLaptop = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Serial Test Laptop",
        sku: "SKU-1796",
        unit: "Pcs",
        sellingPrice: 450,
        purchaseCost: 450,
        stockQuantity: 0,
        trackingMode: "SERIAL",
        trackingAllocated: true,
      },
    });

    // Create PO PUR-00006
    const poSerial = await testPrisma.purchaseOrder.create({
      data: {
        businessId: business.id,
        vendorId: vendor.id,
        orderNumber: "PUR-00006",
        status: "Issued",
        currency: "USD",
        orderDate: new Date(),
        subtotal: 2250,
        total: 2250,
        items: {
          create: [
            {
              productId: serialLaptop.id,
              description: "Serial Test Laptop",
              quantity: 5,
              unit: "Pcs",
              unitPrice: 450,
              amount: 2250,
            },
          ],
        },
      },
      include: { items: true },
    });

    // Confirm GRN-00011 into WH-2 with 5 Good serials
    const grnSerialResult = await confirmGoodsReceipt(
      {
        purchaseOrderId: poSerial.id,
        receiptDate: new Date().toISOString(),
        warehouseId: secondaryWh.id,
        items: [
          {
            purchaseOrderItemId: poSerial.items[0].id,
            quantityReceived: 5,
            condition: "Good",
            serials: [
              "SER-TEST-001",
              "SER-TEST-002",
              "SER-TEST-003",
              "SER-TEST-004",
              "SER-TEST-005",
            ],
          },
        ],
      },
      testPrisma
    );
    console.log(`✓ GRN confirmed into WH-2: ${grnSerialResult.grn.grnNumber}`);
    passedAssertions++;

    // Verify stock distribution immediately after GRN
    const prodAfterGrn = await testPrisma.product.findUnique({ where: { id: serialLaptop.id } });
    if (prodAfterGrn?.stockQuantity !== 5) {
      throw new Error(`Expected product stock 5, got ${prodAfterGrn?.stockQuantity}`);
    }

    const wh2Stock = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: secondaryWh.id,
          productId: serialLaptop.id,
        },
      },
    });
    if (!wh2Stock || wh2Stock.quantity !== 5) {
      throw new Error(`Expected WH-2 stock 5, got ${wh2Stock?.quantity}`);
    }

    const defaultWhStockBefore = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: serialLaptop.id,
        },
      },
    });
    if (defaultWhStockBefore && defaultWhStockBefore.quantity !== 0) {
      throw new Error(`Expected TestWH stock to be 0 or null, got ${defaultWhStockBefore.quantity}`);
    }
    console.log("✓ WH-2 stock is 5, TestWH stock is 0/absent before initialization");
    passedAssertions++;

    // CRITICAL: Call initializeWarehouseStockFromProducts
    // In buggy code: this created a row with quantity 5 in TestWH!
    console.log("Calling initializeWarehouseStockFromProducts()...");
    const initResult = await initializeWarehouseStockFromProducts(business.id, testPrisma);
    console.log("✓ Initialization executed:", initResult.message);

    // Verify TestWH did NOT receive phantom stock!
    const defaultWhStockAfter = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: serialLaptop.id,
        },
      },
    });
    if (defaultWhStockAfter && defaultWhStockAfter.quantity > 0) {
      throw new Error(`DEFECT DETECTED: TestWH received phantom stock of ${defaultWhStockAfter.quantity}!`);
    }
    console.log("✓ DEFECT PREVENTED: TestWH received 0 phantom stock (stock remains 0/absent)");
    passedAssertions++;

    // Verify reconciliation audit is 100% synchronized
    const reconcileAfterInit = await reconcileWarehouseStock(business.id, testPrisma);
    if (!reconcileAfterInit.isSynchronized) {
      throw new Error(`Reconciliation failed: ${reconcileAfterInit.diagnosticMessage}`);
    }
    if (reconcileAfterInit.discrepancyCount !== 0) {
      throw new Error(`Expected 0 discrepancies, got ${reconcileAfterInit.discrepancyCount}`);
    }
    console.log("✓ Stock reconciliation audit: 100% Synchronized (0 discrepancies, 0 variance)");
    passedAssertions++;

    // -------------------------------------------------------------
    // TEST 2: DAMAGED SERIAL INTAKE & ISOLATION
    // -------------------------------------------------------------
    console.log("\n--- TEST 2: DAMAGED SERIAL INTAKE INTO TestWH ---");
    const poDamaged = await testPrisma.purchaseOrder.create({
      data: {
        businessId: business.id,
        vendorId: vendor.id,
        orderNumber: "PUR-00008",
        status: "Issued",
        currency: "USD",
        orderDate: new Date(),
        subtotal: 900,
        total: 900,
        items: {
          create: [
            {
              productId: serialLaptop.id,
              description: "Serial Test Laptop (Damaged)",
              quantity: 2,
              unit: "Pcs",
              unitPrice: 450,
              amount: 900,
            },
          ],
        },
      },
      include: { items: true },
    });

    const grnDamagedResult = await confirmGoodsReceipt(
      {
        purchaseOrderId: poDamaged.id,
        receiptDate: new Date().toISOString(),
        warehouseId: defaultWh.id,
        items: [
          {
            purchaseOrderItemId: poDamaged.items[0].id,
            quantityReceived: 2,
            condition: "Damaged",
            serials: ["SER-TEST-006", "SER-TEST-007"],
          },
        ],
      },
      testPrisma
    );
    console.log(`✓ Damaged GRN confirmed: ${grnDamagedResult.grn.grnNumber}`);
    passedAssertions++;

    // Damaged serials must be marked Damaged and not increment saleable stock
    const prodAfterDamaged = await testPrisma.product.findUnique({ where: { id: serialLaptop.id } });
    if (prodAfterDamaged?.stockQuantity !== 5) {
      throw new Error(`Expected saleable stock to remain 5, got ${prodAfterDamaged?.stockQuantity}`);
    }

    const damagedSerials = await testPrisma.inventorySerial.findMany({
      where: {
        productId: serialLaptop.id,
        status: "Damaged",
      },
    });
    if (damagedSerials.length !== 2) {
      throw new Error(`Expected 2 damaged serials, got ${damagedSerials.length}`);
    }
    console.log("✓ Damaged serials isolated; saleable stock unchanged at 5 Pcs");
    passedAssertions++;

    // -------------------------------------------------------------
    // TEST 3: DUPLICATE SERIAL NUMBER REJECTION
    // -------------------------------------------------------------
    console.log("\n--- TEST 3: DUPLICATE SERIAL REJECTION ---");
    let duplicateRejected = false;
    try {
      const poDup = await testPrisma.purchaseOrder.create({
        data: {
          businessId: business.id,
          vendorId: vendor.id,
          orderNumber: "PUR-DUP-01",
          status: "Issued",
          currency: "USD",
          orderDate: new Date(),
          subtotal: 450,
          total: 450,
          items: {
            create: [
              {
                productId: serialLaptop.id,
                description: "Duplicate Serial PO",
                quantity: 1,
                unit: "Pcs",
                unitPrice: 450,
                amount: 450,
              },
            ],
          },
        },
        include: { items: true },
      });

      await confirmGoodsReceipt(
        {
          purchaseOrderId: poDup.id,
          receiptDate: new Date().toISOString(),
          warehouseId: secondaryWh.id,
          items: [
            {
              purchaseOrderItemId: poDup.items[0].id,
              quantityReceived: 1,
              condition: "Good",
              serials: ["SER-TEST-001"],
            },
          ],
        },
        testPrisma
      );
    } catch (err: any) {
      duplicateRejected = true;
      console.log(`✓ Duplicate serial correctly rejected: ${err.message}`);
    }
    if (!duplicateRejected) {
      throw new Error("Failed to reject duplicate serial number!");
    }
    passedAssertions++;

    // -------------------------------------------------------------
    // TEST 4: UNTRACKED LEGACY STOCK MIGRATION & IDEMPOTENCY
    // -------------------------------------------------------------
    console.log("\n--- TEST 4: UNTRACKED LEGACY STOCK MIGRATION ---");
    const legacyProd = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Legacy Mouse",
        sku: "SKU-LEGACY-01",
        unit: "Pcs",
        sellingPrice: 20,
        purchaseCost: 10,
        stockQuantity: 15, // legacy global stock without warehouse records
        trackingMode: "NONE",
      },
    });

    const initLegacy = await initializeWarehouseStockFromProducts(business.id, testPrisma);
    console.log("✓ Initialized legacy products:", initLegacy.message);

    const legacyInDefWh = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: legacyProd.id,
        },
      },
    });
    if (!legacyInDefWh || legacyInDefWh.quantity !== 15) {
      throw new Error(`Expected default warehouse to receive 15 legacy units, got ${legacyInDefWh?.quantity}`);
    }
    console.log("✓ Legacy product unallocated stock (15 units) correctly placed into default warehouse");
    passedAssertions++;

    // Idempotency: run again
    const initLegacy2 = await initializeWarehouseStockFromProducts(business.id, testPrisma);
    const legacyInDefWh2 = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: legacyProd.id,
        },
      },
    });
    if (legacyInDefWh2?.quantity !== 15) {
      throw new Error(`Idempotency violated: expected 15, got ${legacyInDefWh2?.quantity}`);
    }
    console.log("✓ Stock initialization is idempotent: no duplication on repeat invocation");
    passedAssertions++;

    // -------------------------------------------------------------
    // TEST 5: PARTIAL ALLOCATION SAFETY
    // -------------------------------------------------------------
    console.log("\n--- TEST 5: PARTIAL WAREHOUSE ALLOCATION SAFETY ---");
    const partialProd = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Partially Allocated Keyboard",
        sku: "SKU-PARTIAL-01",
        unit: "Pcs",
        sellingPrice: 50,
        purchaseCost: 25,
        stockQuantity: 10,
        trackingMode: "NONE",
      },
    });

    // Manually provision 4 units into WH-2
    await testPrisma.warehouseStock.create({
      data: {
        warehouseId: secondaryWh.id,
        productId: partialProd.id,
        quantity: 4,
      },
    });

    // Run initialization: default warehouse should ONLY receive the unallocated remainder (10 - 4 = 6)
    await initializeWarehouseStockFromProducts(business.id, testPrisma);

    const partialInDefWh = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: partialProd.id,
        },
      },
    });
    if (!partialInDefWh || partialInDefWh.quantity !== 6) {
      throw new Error(`Expected default warehouse to receive remainder of 6, got ${partialInDefWh?.quantity}`);
    }
    console.log("✓ Partial allocation: TestWH received remainder (6 Pcs), WH-2 holds 4 Pcs, total 10 Pcs");
    passedAssertions++;

    // -------------------------------------------------------------
    // TEST 6: FULLY ALLOCATED UNTRACKED PRODUCT IN SECONDARY WH
    // -------------------------------------------------------------
    console.log("\n--- TEST 6: FULLY ALLOCATED IN SECONDARY WH ---");
    const fullSecondaryProd = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "Full Secondary Monitor",
        sku: "SKU-FULL-SEC-01",
        unit: "Pcs",
        sellingPrice: 200,
        purchaseCost: 100,
        stockQuantity: 8,
        trackingMode: "NONE",
      },
    });

    // Provision all 8 units into WH-2
    await testPrisma.warehouseStock.create({
      data: {
        warehouseId: secondaryWh.id,
        productId: fullSecondaryProd.id,
        quantity: 8,
      },
    });

    await initializeWarehouseStockFromProducts(business.id, testPrisma);

    const fullInDefWh = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: fullSecondaryProd.id,
        },
      },
    });
    if (fullInDefWh && fullInDefWh.quantity > 0) {
      throw new Error(`Expected TestWH to have 0 units, got ${fullInDefWh.quantity}`);
    }
    console.log("✓ Fully allocated secondary product did not receive phantom stock in default warehouse");
    passedAssertions++;

    // -------------------------------------------------------------
    // TEST 7: INVOICE FULFILLMENT STATUS & UI STOCK ACCURACY
    // -------------------------------------------------------------
    console.log("\n--- TEST 7: INVOICE FULFILLMENT UI LOCATION STOCK ACCURACY ---");
    const invoice = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "A00045",
        status: "Sent",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 1350,
        total: 1350,
        items: {
          create: [
            {
              productId: serialLaptop.id,
              description: "Serial Test Laptop",
              quantity: 3,
              unit: "Pcs",
              rate: 450,
              amount: 1350,
            },
          ],
        },
      },
      include: { items: true },
    });

    // Check with Default Warehouse (TestWH) selected
    // Since serialLaptop only has stock in WH-2, TestWH stock must be 0, sufficient false, canFulfill false!
    const infoDefaultWh = await getInvoiceFulfillmentInfo(
      invoice.id,
      { warehouseId: defaultWh.id, client: testPrisma }
    );
    if (!infoDefaultWh) throw new Error("infoDefaultWh is null");

    const itemDefault = infoDefaultWh.items[0];
    if (itemDefault.warehouseStock !== 0) {
      throw new Error(`Expected TestWH warehouseStock to be 0, got ${itemDefault.warehouseStock}`);
    }
    if (itemDefault.sufficient !== false) {
      throw new Error("Expected item in TestWH to be insufficient");
    }
    if (infoDefaultWh.canFulfill !== false) {
      throw new Error("Expected canFulfill in TestWH to be false");
    }
    console.log("✓ Quick View with TestWH: warehouseStock = 0, sufficient = false, canFulfill = false");
    passedAssertions++;

    // Check with WH-2 selected: warehouseStock = 5, sufficient = true, canFulfill = true!
    const infoWh2 = await getInvoiceFulfillmentInfo(
      invoice.id,
      { warehouseId: secondaryWh.id, client: testPrisma }
    );
    if (!infoWh2) throw new Error("infoWh2 is null");

    const itemWh2 = infoWh2.items[0];
    if (itemWh2.warehouseStock !== 5) {
      throw new Error(`Expected WH-2 warehouseStock to be 5, got ${itemWh2.warehouseStock}`);
    }
    if (itemWh2.sufficient !== true) {
      throw new Error("Expected item in WH-2 to be sufficient");
    }
    if (infoWh2.canFulfill !== true) {
      throw new Error("Expected canFulfill in WH-2 to be true");
    }
    console.log("✓ Quick View with WH-2: warehouseStock = 5, sufficient = true, canFulfill = true");
    passedAssertions++;

    // -------------------------------------------------------------
    // TEST 8: REJECT FULFILLMENT ON INSUFFICIENT LOCATION STOCK
    // -------------------------------------------------------------
    console.log("\n--- TEST 8: FULFILLMENT REJECTION ON INSUFFICIENT WAREHOUSE STOCK ---");
    let fulfillTestWhRejected = false;
    try {
      await fulfillInvoice(
        invoice.id,
        {
          warehouseId: defaultWh.id,
          reason: "Attempt fulfillment from empty warehouse",
        },
        testPrisma
      );
    } catch (err: any) {
      fulfillTestWhRejected = true;
      console.log(`✓ Fulfillment from TestWH correctly rejected: ${err.message}`);
    }
    if (!fulfillTestWhRejected) {
      throw new Error("Fulfillment from warehouse with 0 stock was not rejected!");
    }
    passedAssertions++;

    // -------------------------------------------------------------
    // TEST 9: EXECUTE FULFILLMENT FROM WH-2 WITH SERIALS
    // -------------------------------------------------------------
    console.log("\n--- TEST 9: FULFILL INVOICE FROM WH-2 WITH SERIALS ---");
    const fulfillResult = await fulfillInvoice(
      invoice.id,
      {
        warehouseId: secondaryWh.id,
        reason: "Customer order dispatch",
        lineItemTracking: {
          [invoice.items[0].id]: {
            serialNumbers: ["SER-TEST-001", "SER-TEST-002", "SER-TEST-003"],
          },
        },
      },
      testPrisma
    );
    console.log(`✓ Invoice fulfilled from WH-2: deducted ${fulfillResult.deductedCount} items`);
    passedAssertions++;

    // Verify WH-2 stock is decremented to 2, global stock is 2
    const prodAfterFulfill = await testPrisma.product.findUnique({ where: { id: serialLaptop.id } });
    if (prodAfterFulfill?.stockQuantity !== 2) {
      throw new Error(`Expected global stock 2, got ${prodAfterFulfill?.stockQuantity}`);
    }

    const wh2AfterFulfill = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: secondaryWh.id,
          productId: serialLaptop.id,
        },
      },
    });
    if (wh2AfterFulfill?.quantity !== 2) {
      throw new Error(`Expected WH-2 stock 2, got ${wh2AfterFulfill?.quantity}`);
    }

    const fulfilledSerials = await testPrisma.inventorySerial.findMany({
      where: {
        productId: serialLaptop.id,
        status: "Dispatched",
      },
    });
    if (fulfilledSerials.length !== 3) {
      throw new Error(`Expected 3 fulfilled serials, got ${fulfilledSerials.length}`);
    }
    console.log("✓ WH-2 stock: 2 Pcs, Global stock: 2 Pcs, 3 serials marked Dispatched");
    passedAssertions++;

    // Verify reconciliation
    const reconcileAfterFulfill = await reconcileWarehouseStock(business.id, testPrisma);
    if (!reconcileAfterFulfill.isSynchronized) {
      throw new Error(`Reconciliation discrepancy after fulfillment: ${reconcileAfterFulfill.diagnosticMessage}`);
    }
    console.log("✓ Reconciliation audit: 100% Synchronized");
    passedAssertions++;

    // -------------------------------------------------------------
    // TEST 10: REVERSE FULFILLMENT & RESTORE SERIALS
    // -------------------------------------------------------------
    console.log("\n--- TEST 10: REVERSE FULFILLMENT & RESTORE STOCK ---");
    const revResult = await reverseFulfillment(invoice.id, "Customer cancellation", testPrisma);
    console.log(`✓ Fulfillment reversed: restored ${revResult.restoredCount} items`);
    passedAssertions++;

    const prodAfterRev = await testPrisma.product.findUnique({ where: { id: serialLaptop.id } });
    if (prodAfterRev?.stockQuantity !== 5) {
      throw new Error(`Expected global stock 5, got ${prodAfterRev?.stockQuantity}`);
    }

    const wh2AfterRev = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: secondaryWh.id,
          productId: serialLaptop.id,
        },
      },
    });
    if (wh2AfterRev?.quantity !== 5) {
      throw new Error(`Expected WH-2 stock 5, got ${wh2AfterRev?.quantity}`);
    }

    const availableSerials = await testPrisma.inventorySerial.findMany({
      where: {
        productId: serialLaptop.id,
        status: "Available",
      },
    });
    if (availableSerials.length !== 5) {
      throw new Error(`Expected 5 available serials, got ${availableSerials.length}`);
    }
    console.log("✓ Stock restored to WH-2 (5 Pcs), 5 serials back to Available");
    passedAssertions++;

    // -------------------------------------------------------------
    // TEST 11: WAREHOUSE TRANSFER WITH SERIALS
    // -------------------------------------------------------------
    console.log("\n--- TEST 11: WAREHOUSE TRANSFER WITH SERIALS ---");
    const transfer = await createWarehouseTransfer(
      {
        businessId: business.id,
        sourceWarehouseId: secondaryWh.id,
        destinationWarehouseId: defaultWh.id,
        notes: "Move 2 laptops from WH-2 to TestWH",
        items: [
          {
            productId: serialLaptop.id,
            quantity: 2,
            unit: "Pcs",
          },
        ],
      },
      testPrisma
    );

    await confirmWarehouseTransfer(
      transfer.id,
      {
        itemTracking: {
          [serialLaptop.id]: {
            serialNumbers: ["SER-TEST-004", "SER-TEST-005"],
          },
        },
      },
      testPrisma
    );
    console.log(`✓ Confirmed transfer of 2 serials to TestWH: ${transfer.transferNumber}`);
    passedAssertions++;

    const wh2AfterTransfer = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: secondaryWh.id,
          productId: serialLaptop.id,
        },
      },
    });
    const defWhAfterTransfer = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: serialLaptop.id,
        },
      },
    });
    if (wh2AfterTransfer?.quantity !== 3 || defWhAfterTransfer?.quantity !== 2) {
      throw new Error(
        `Expected WH-2: 3, TestWH: 2. Got WH-2: ${wh2AfterTransfer?.quantity}, TestWH: ${defWhAfterTransfer?.quantity}`
      );
    }

    const transferredSerials = await testPrisma.inventorySerial.findMany({
      where: {
        productId: serialLaptop.id,
        warehouseId: defaultWh.id,
        status: "Available",
      },
    });
    if (transferredSerials.length !== 2) {
      throw new Error(`Expected 2 serials in TestWH, got ${transferredSerials.length}`);
    }
    console.log("✓ WH-2 has 3 Pcs, TestWH has 2 Pcs; serials correctly relocated");
    passedAssertions++;

    const reconcileAfterTransfer = await reconcileWarehouseStock(business.id, testPrisma);
    if (!reconcileAfterTransfer.isSynchronized) {
      throw new Error(`Discrepancy after transfer: ${reconcileAfterTransfer.diagnosticMessage}`);
    }
    console.log("✓ Reconciliation audit: 100% Synchronized (3 + 2 = 5 Pcs)");
    passedAssertions++;

    // -------------------------------------------------------------
    // TEST 12: WAREHOUSE STOCK ADJUSTMENT
    // -------------------------------------------------------------
    console.log("\n--- TEST 12: WAREHOUSE STOCK ADJUSTMENT ---");
    const adj = await createWarehouseStockAdjustment(
      {
        businessId: business.id,
        warehouseId: defaultWh.id,
        productId: legacyProd.id,
        type: "Increase",
        quantity: 2,
        reason: "Cycle count surplus",
      },
      testPrisma
    );
    // 2-argument convention: (adjustmentId, client)
    await confirmWarehouseStockAdjustment(adj.id, testPrisma);

    const legacyInDefWhAfterAdj = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWh.id,
          productId: legacyProd.id,
        },
      },
    });
    const legacyProdAfterAdj = await testPrisma.product.findUnique({ where: { id: legacyProd.id } });
    if (legacyInDefWhAfterAdj?.quantity !== 17 || legacyProdAfterAdj?.stockQuantity !== 17) {
      throw new Error(
        `Expected 17 in both, got wh: ${legacyInDefWhAfterAdj?.quantity}, global: ${legacyProdAfterAdj?.stockQuantity}`
      );
    }
    console.log("✓ Adjustment Increase (2-arg signature): Location & global stock updated to 17 Pcs");
    passedAssertions++;

    // 3-argument convention with undefined options: (adjustmentId, undefined, client)
    const adjDec = await createWarehouseStockAdjustment(
      {
        businessId: business.id,
        warehouseId: defaultWh.id,
        productId: legacyProd.id,
        type: "Decrease",
        quantity: 1,
        reason: "Shrinkage write-off",
      },
      testPrisma
    );
    await confirmWarehouseStockAdjustment(adjDec.id, undefined, testPrisma);

    const legacyAfterDec = await testPrisma.product.findUnique({ where: { id: legacyProd.id } });
    if (legacyAfterDec?.stockQuantity !== 16) {
      throw new Error(`Expected 16 after decrease, got ${legacyAfterDec?.stockQuantity}`);
    }
    console.log("✓ Adjustment Decrease (3-arg signature with undefined options): Stock updated to 16 Pcs");
    passedAssertions++;

    // Reversal with (adjustmentId, reason, client)
    await reverseWarehouseStockAdjustment(adjDec.id, "Audit correction", testPrisma);
    const legacyAfterRev = await testPrisma.product.findUnique({ where: { id: legacyProd.id } });
    if (legacyAfterRev?.stockQuantity !== 17) {
      throw new Error(`Expected 17 after reversal, got ${legacyAfterRev?.stockQuantity}`);
    }
    console.log("✓ Adjustment Reversal: Compensating movement restored stock back to 17 Pcs");
    passedAssertions++;

    // -------------------------------------------------------------
    // TEST 13: SALES RETURN RESTOCKING
    // -------------------------------------------------------------
    console.log("\n--- TEST 13: SALES RETURN RESTOCKING ---");
    const invLegacy = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "A00046",
        status: "Sent",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 40,
        total: 40,
        items: {
          create: [
            {
              productId: legacyProd.id,
              description: "Legacy Mouse",
              quantity: 2,
              unit: "Pcs",
              rate: 20,
              amount: 40,
            },
          ],
        },
      },
      include: { items: true },
    });

    await fulfillInvoice(
      invLegacy.id,
      {
        warehouseId: defaultWh.id,
        reason: "Dispatch legacy mouse",
      },
      testPrisma
    );

    // Create and confirm Sales Return restocked to WH-2
    const sr = await createSalesReturn(
      {
        invoiceId: invLegacy.id,
        warehouseId: secondaryWh.id,
        reason: "Customer exchange",
        items: [
          {
            invoiceItemId: invLegacy.items[0].id,
            productId: legacyProd.id,
            description: "Legacy Mouse",
            quantity: 1,
            unit: "Pcs",
            rate: 20,
            condition: "Good",
            restockAction: "RESTOCK",
          },
        ],
      },
      testPrisma
    );

    await confirmSalesReturn(sr.id, testPrisma);
    console.log(`✓ Sales return confirmed: ${sr.returnNumber}`);
    passedAssertions++;

    const wh2LegacyStock = await testPrisma.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: secondaryWh.id,
          productId: legacyProd.id,
        },
      },
    });
    if (!wh2LegacyStock || wh2LegacyStock.quantity !== 1) {
      throw new Error(`Expected WH-2 legacy stock 1, got ${wh2LegacyStock?.quantity}`);
    }
    console.log("✓ Sales Return restocked 1 unit into WH-2 successfully");
    passedAssertions++;

    // Final reconciliation audit
    const finalReconcile = await reconcileWarehouseStock(business.id, testPrisma);
    if (!finalReconcile.isSynchronized) {
      throw new Error(`Final reconciliation failure: ${finalReconcile.diagnosticMessage}`);
    }
    console.log("✓ Final reconciliation across all 4 products: 100% Synchronized (0 discrepancies)");
    passedAssertions++;

    // -------------------------------------------------------------
    // FINAL DEV.DB INTEGRITY CHECK
    // -------------------------------------------------------------
    const finalDevDbHash = getDevDbChecksum();
    console.log("\n--- FINAL ACTIVE DB SAFETY VERIFICATION ---");
    console.log("Initial dev.db SHA256:", initialDevDbHash);
    console.log("Final   dev.db SHA256:", finalDevDbHash);
    if (initialDevDbHash !== finalDevDbHash) {
      throw new Error("CRITICAL SAFETY VIOLATION: dev.db was modified during tests!");
    }
    console.log("✓ ACTIVE DATABASE UNTOUCHED AND VERIFIED: dev.db is 100% identical");
    passedAssertions++;

    console.log(`\n=============================================================`);
    console.log(`ALL ${passedAssertions} REGRESSION ASSERTIONS PASSED WITH ZERO DISCREPANCIES!`);
    console.log(`=============================================================\n`);
  } finally {
    await testPrisma.$disconnect();
    if (fs.existsSync(TEST_DB_PATH)) {
      fs.unlinkSync(TEST_DB_PATH);
    }
  }
}

runDiscrepancyFixTests().catch((err) => {
  console.error("\n❌ TEST SUITE FAILED:", err);
  process.exit(1);
});
