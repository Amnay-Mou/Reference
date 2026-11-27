import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import * as fs from "fs";
import {
  getOrCreateDefaultWarehouse,
  createWarehouse,
  listWarehouses,
  validateProductWarehouseConsistency,
} from "./src/lib/warehouse";
import {
  fulfillInvoice,
  reverseFulfillment,
  getInvoiceFulfillmentInfo,
} from "./src/lib/fulfillment";

const TEST_DB_PATH = "/tmp/refrens-test-phase8-step4-3-ui-fix.db";
const TEST_DB_URL = `file:${TEST_DB_PATH}`;

async function runTests() {
  console.log("=== PHASE 8 STEP 4.3 FULFILLMENT SOURCE WAREHOUSE FIX TEST SUITE ===");

  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }

  console.log("Initializing isolated test DB:", TEST_DB_PATH);
  execSync(`DATABASE_URL="${TEST_DB_URL}" npx prisma db push --skip-generate`, {
    stdio: "pipe",
  });

  const testPrisma = new PrismaClient({
    datasources: {
      db: { url: TEST_DB_URL },
    },
  });

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string, detail?: string) {
    if (condition) {
      console.log(`  [PASS] ${testName}${detail ? ` -> ${detail}` : ""}`);
      passed++;
    } else {
      console.error(`  [FAIL] ${testName}${detail ? ` -> ${detail}` : ""}`);
      failed++;
    }
  }

  try {
    // Seed Business & Client
    const business = await testPrisma.business.create({
      data: {
        name: "Test Fix Enterprise",
        currency: "USD",
        email: "fix@enterprise.com",
      },
    });

    const client = await testPrisma.client.create({
      data: {
        businessId: business.id,
        name: "Acme Client Corp",
        email: "acme@client.com",
        currency: "USD",
      },
    });

    // Seed Default Warehouse
    const defaultWh = await getOrCreateDefaultWarehouse(business.id, testPrisma);
    await testPrisma.warehouse.update({
      where: { id: defaultWh.id },
      data: { code: "WH-MAIN", name: "Main Hub" },
    });

    // Seed Secondary Warehouse
    const secondaryWh = await createWarehouse(
      {
        businessId: business.id,
        name: "Secondary Warehouse Tangier",
        code: "WH-TNG",
        city: "Tangier",
        status: "Active",
      },
      testPrisma
    );

    // Seed Inactive Warehouse
    const inactiveWh = await createWarehouse(
      {
        businessId: business.id,
        name: "Decommissioned Fez",
        code: "WH-FEZ-INACTIVE",
        city: "Fez",
        status: "Inactive",
      },
      testPrisma
    );

    // Seed Products
    // Laptop: 10 in Default, 20 in Secondary -> Global: 30
    const laptop = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "LapTop",
        sku: "SKU-5267",
        unit: "Pcs",
        sellingPrice: 1000,
        stockQuantity: 30,
      },
    });
    await testPrisma.warehouseStock.createMany({
      data: [
        { warehouseId: defaultWh.id, productId: laptop.id, quantity: 10 },
        { warehouseId: secondaryWh.id, productId: laptop.id, quantity: 20 },
      ],
    });

    // Phone: 15 in Default, 2 in Secondary -> Global: 17
    const phone = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "phone",
        sku: "SKU-LAP-001",
        unit: "Pcs",
        sellingPrice: 500,
        stockQuantity: 17,
      },
    });
    await testPrisma.warehouseStock.createMany({
      data: [
        { warehouseId: defaultWh.id, productId: phone.id, quantity: 15 },
        { warehouseId: secondaryWh.id, productId: phone.id, quantity: 2 },
      ],
    });

    // Create Invoice A00036
    const invA36 = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "A00036",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Sent",
        subtotal: 4500,
        discountType: "PERCENT",
        discountValue: 0,
        discountTotal: 0,
        taxTotal: 450,
        total: 4950,
        paidAmount: 0,
        currency: "USD",
        items: {
          create: [
            {
              product: { connect: { id: laptop.id } },
              description: "LapTop",
              quantity: 3,
              unit: "Pcs",
              rate: 1000,
              taxRate: 10,
              discount: 0,
              amount: 3000,
            },
            {
              product: { connect: { id: phone.id } },
              description: "phone",
              quantity: 3,
              unit: "Pcs",
              rate: 500,
              taxRate: 10,
              discount: 0,
              amount: 1500,
            },
          ],
        },
      },
      include: { items: true },
    });

    console.log("\n--- TEST 1: Active Warehouses Load Correctly ---");
    const activeWarehouses = await listWarehouses(business.id, { status: "Active" }, testPrisma);
    assert(
      activeWarehouses.length === 2 && !activeWarehouses.some((w: any) => w.status === "Inactive"),
      "1. Active warehouses load correctly and filter out inactive",
      `Count: ${activeWarehouses.length}`
    );

    console.log("\n--- TEST 2: Default Warehouse Preselection Suggestion ---");
    const foundDefault = activeWarehouses.find((w: any) => w.isDefault);
    assert(
      foundDefault !== undefined && foundDefault.id === defaultWh.id,
      "2. Default warehouse appears as suggested selection",
      `Default: ${foundDefault?.name} (${foundDefault?.code})`
    );

    console.log("\n--- TEST 3: Secondary Warehouse Is Selectable ---");
    const foundSecondary = activeWarehouses.find((w: any) => w.id === secondaryWh.id);
    assert(
      foundSecondary !== undefined && foundSecondary.name === "Secondary Warehouse Tangier",
      "3. Secondary warehouse is selectable in active list",
      `Found: ${foundSecondary?.name}`
    );

    console.log("\n--- TEST 4: Local Stock Availability Changes with Selection ---");
    // Check against Default Warehouse
    const defaultInfo = await getInvoiceFulfillmentInfo(invA36.id, { warehouseId: defaultWh.id }, testPrisma);
    const defaultLaptop = defaultInfo?.items?.find((i: any) => i.productId === laptop.id);
    const defaultPhone = defaultInfo?.items?.find((i: any) => i.productId === phone.id);
    assert(
      defaultLaptop?.warehouseStock === 10 && defaultPhone?.warehouseStock === 15 && defaultInfo?.canFulfill === true,
      "4A. Default warehouse availability: Laptop=10, Phone=15, canFulfill=true",
      `CanFulfill: ${defaultInfo?.canFulfill}`
    );

    // Check against Secondary Warehouse
    const secInfo = await getInvoiceFulfillmentInfo(invA36.id, { warehouseId: secondaryWh.id }, testPrisma);
    const secLaptop = secInfo?.items?.find((i: any) => i.productId === laptop.id);
    const secPhone = secInfo?.items?.find((i: any) => i.productId === phone.id);
    assert(
      secLaptop?.warehouseStock === 20 && secPhone?.warehouseStock === 2 && secInfo?.canFulfill === false,
      "4B. Secondary warehouse availability: Laptop=20, Phone=2 (Required: 3) -> canFulfill=false",
      `CanFulfill: ${secInfo?.canFulfill}, Reason: ${secInfo?.reasonNotFulfillable}`
    );

    console.log("\n--- TEST 5: Insufficient Local Stock Blocks Fulfillment ---");
    // Attempting to fulfill from Secondary Warehouse (only 2 phones available, 3 requested)
    let blockedError: string | null = null;
    try {
      await fulfillInvoice(invA36.id, { warehouseId: secondaryWh.id }, testPrisma);
    } catch (e: any) {
      blockedError = e.message;
    }
    assert(
      blockedError !== null && blockedError.includes("Insufficient stock in warehouse"),
      "5. Insufficient local stock blocks fulfillment with descriptive error",
      blockedError || ""
    );

    // Verify balances untouched after rollback
    const secPhoneWs = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: secondaryWh.id, productId: phone.id } },
    });
    assert(
      Number(secPhoneWs?.quantity) === 2,
      "5B. Balances untouched after rollback on insufficient stock",
      `Secondary Phone Stock: ${secPhoneWs?.quantity}`
    );

    console.log("\n--- TEST 6: Selected WarehouseId Sent & Deducted ---");
    // Restock 5 phones into Secondary Warehouse to make it eligible
    await testPrisma.warehouseStock.update({
      where: { warehouseId_productId: { warehouseId: secondaryWh.id, productId: phone.id } },
      data: { quantity: 7 }, // 2 + 5 = 7
    });
    await testPrisma.product.update({
      where: { id: phone.id },
      data: { stockQuantity: 22 }, // 17 + 5 = 22
    });

    // Check again: now Secondary Warehouse should be eligible
    const eligibleSecInfo = await getInvoiceFulfillmentInfo(invA36.id, { warehouseId: secondaryWh.id }, testPrisma);
    assert(
      eligibleSecInfo?.canFulfill === true,
      "6A. Secondary warehouse now eligible after restock",
      `CanFulfill: ${eligibleSecInfo?.canFulfill}`
    );

    // Fulfill explicitly from Secondary Warehouse
    const fulfillResult = await fulfillInvoice(
      invA36.id,
      { warehouseId: secondaryWh.id, reason: "Dispatched from Tangier branch" },
      testPrisma
    );
    assert(
      fulfillResult.success === true && fulfillResult.warehouseId === secondaryWh.id,
      "6B. Fulfillment explicitly executed against Secondary Warehouse",
      `Warehouse: ${fulfillResult.warehouseName} (${fulfillResult.warehouseId})`
    );

    console.log("\n--- TEST 7: Deduct Only from Selected Warehouse (Default Unchanged) ---");
    const updatedSecLaptop = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: secondaryWh.id, productId: laptop.id } },
    });
    const updatedSecPhone = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: secondaryWh.id, productId: phone.id } },
    });
    const updatedDefLaptop = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: laptop.id } },
    });
    const updatedDefPhone = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: phone.id } },
    });

    assert(
      Number(updatedSecLaptop?.quantity) === 17 && Number(updatedSecPhone?.quantity) === 4,
      "7A. Secondary warehouse stock decremented: Laptop 20->17, Phone 7->4",
      `SecLaptop: ${updatedSecLaptop?.quantity}, SecPhone: ${updatedSecPhone?.quantity}`
    );
    assert(
      Number(updatedDefLaptop?.quantity) === 10 && Number(updatedDefPhone?.quantity) === 15,
      "7B. Default warehouse stock remains strictly unchanged (Laptop=10, Phone=15)",
      `DefLaptop: ${updatedDefLaptop?.quantity}, DefPhone: ${updatedDefPhone?.quantity}`
    );

    console.log("\n--- TEST 8: Global Inventory Decreases Correctly & Invariant Holds ---");
    const freshLaptop = await testPrisma.product.findUnique({ where: { id: laptop.id } });
    const freshPhone = await testPrisma.product.findUnique({ where: { id: phone.id } });
    assert(
      freshLaptop?.stockQuantity === 27 && freshPhone?.stockQuantity === 19,
      "8A. Global product stock decremented correctly (Laptop 30->27, Phone 22->19)",
      `Global Laptop: ${freshLaptop?.stockQuantity}, Global Phone: ${freshPhone?.stockQuantity}`
    );

    const laptopConsistent = await validateProductWarehouseConsistency(laptop.id, business.id, testPrisma);
    const phoneConsistent = await validateProductWarehouseConsistency(phone.id, business.id, testPrisma);
    assert(
      laptopConsistent.isConsistent && phoneConsistent.isConsistent,
      "8B. Invariant SUM(WarehouseStock) == Product.stockQuantity holds 100%",
      `Laptop: sum=${laptopConsistent.warehouseSum} vs prod=${laptopConsistent.globalStock}`
    );

    console.log("\n--- TEST 9: StockMovement References Selected Warehouse ---");
    const movements = await testPrisma.stockMovement.findMany({
      where: { reference: `INV-${invA36.invoiceNumber}` },
    });
    assert(
      movements.length === 2 && movements.every((m: any) => m.warehouseId === secondaryWh.id),
      "9. Stock movements reference the selected warehouse",
      `Recorded warehouseId on movements: ${movements[0]?.warehouseId}`
    );

    console.log("\n--- TEST 10: Inactive / Invalid Warehouse Rejected ---");
    let inactiveError: string | null = null;
    try {
      // Create a second invoice
      const inv2 = await testPrisma.invoice.create({
        data: {
          businessId: business.id,
          clientId: client.id,
          invoiceNumber: "A00037",
          invoiceDate: new Date(),
          dueDate: new Date(),
          status: "Sent",
          subtotal: 1000,
          discountType: "PERCENT",
          discountValue: 0,
          discountTotal: 0,
          taxTotal: 0,
          total: 1000,
          currency: "USD",
          items: {
            create: [
              {
                product: { connect: { id: laptop.id } },
                description: "LapTop",
                quantity: 1,
                unit: "Pcs",
                rate: 1000,
                taxRate: 0,
                discount: 0,
                amount: 1000,
              },
            ],
          },
        },
      });
      await fulfillInvoice(inv2.id, { warehouseId: inactiveWh.id }, testPrisma);
    } catch (e: any) {
      inactiveError = e.message;
    }
    assert(
      inactiveError !== null && inactiveError.includes("inactive"),
      "10A. Inactive warehouse rejected",
      inactiveError || ""
    );

    let invalidError: string | null = null;
    try {
      const inv3 = await testPrisma.invoice.create({
        data: {
          businessId: business.id,
          clientId: client.id,
          invoiceNumber: "A00038",
          invoiceDate: new Date(),
          dueDate: new Date(),
          status: "Sent",
          subtotal: 1000,
          discountType: "PERCENT",
          discountValue: 0,
          discountTotal: 0,
          taxTotal: 0,
          total: 1000,
          currency: "USD",
          items: {
            create: [
              {
                product: { connect: { id: laptop.id } },
                description: "LapTop",
                quantity: 1,
                unit: "Pcs",
                rate: 1000,
                taxRate: 0,
                discount: 0,
                amount: 1000,
              },
            ],
          },
        },
      });
      await fulfillInvoice(inv3.id, { warehouseId: "non-existent-id" }, testPrisma);
    } catch (e: any) {
      invalidError = e.message;
    }
    assert(
      invalidError !== null && invalidError.includes("not found"),
      "10B. Invalid warehouse ID rejected",
      invalidError || ""
    );

    console.log("\n--- TEST 11: Duplicate Fulfillment Prevented ---");
    let duplicateError: string | null = null;
    try {
      await fulfillInvoice(invA36.id, { warehouseId: defaultWh.id }, testPrisma);
    } catch (e: any) {
      duplicateError = e.message;
    }
    assert(
      duplicateError !== null && duplicateError.includes("already been fulfilled"),
      "11. Duplicate fulfillment prevented",
      duplicateError || ""
    );

    console.log("\n--- TEST 12: Fulfillment Cycle Details Display Dispatched Warehouse ---");
    const fulfilledInfo = await getInvoiceFulfillmentInfo(invA36.id, {}, testPrisma);
    assert(
      fulfilledInfo?.fulfillmentStatus === "FULFILLED" &&
      fulfilledInfo.fulfillmentWarehouseId === secondaryWh.id &&
      fulfilledInfo.fulfillmentWarehouseName === "Secondary Warehouse Tangier",
      "12. Fulfillment cycle details display dispatched warehouse name and ID",
      `Dispatched: ${fulfilledInfo?.fulfillmentWarehouseName}`
    );

    console.log("\n--- TEST 13: Reversal Restores to Original Source Warehouse ---");
    const reverseResult = await reverseFulfillment(invA36.id, "Customer cancellation", testPrisma);
    assert(
      reverseResult.success === true && reverseResult.restoredCount === 2,
      "13A. Reversal successfully executed",
      `Restored lines: ${reverseResult.restoredCount}`
    );

    const reversedSecLaptop = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: secondaryWh.id, productId: laptop.id } },
    });
    const reversedDefLaptop = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: laptop.id } },
    });
    const reversedGlobalLaptop = await testPrisma.product.findUnique({ where: { id: laptop.id } });

    assert(
      Number(reversedSecLaptop?.quantity) === 20 &&
      Number(reversedDefLaptop?.quantity) === 10 &&
      reversedGlobalLaptop?.stockQuantity === 30,
      "13B. Reversal restored units to Secondary Warehouse (17->20), Default untouched (10), Global=30",
      `SecLaptop=${reversedSecLaptop?.quantity}, DefLaptop=${reversedDefLaptop?.quantity}, Global=${reversedGlobalLaptop?.stockQuantity}`
    );

    console.log("\n--- TEST 14: Reversal Movement Attributes to Source Warehouse ---");
    const revMovements = await testPrisma.stockMovement.findMany({
      where: { reference: `REV-${invA36.invoiceNumber}` },
    });
    assert(
      revMovements.length === 2 && revMovements.every((m: any) => m.warehouseId === secondaryWh.id && m.type === "IN"),
      "14. Compensating IN movements reference the original source warehouse",
      `Reversal movement warehouseId: ${revMovements[0]?.warehouseId}`
    );

    console.log("\n--- TEST 15: Invoice Totals, Taxes, Currency Unchanged ---");
    const finalInv = await testPrisma.invoice.findUnique({ where: { id: invA36.id } });
    assert(
      finalInv?.subtotal === 4500 &&
      finalInv?.taxTotal === 450 &&
      finalInv?.total === 4950 &&
      finalInv?.currency === "USD" &&
      finalInv?.paidAmount === 0,
      "15. Invoice financial integrity intact: totals, taxes, currency, paidAmount unmodified",
      `Total: ${finalInv?.currency} ${finalInv?.total}`
    );

    console.log("\n--- TEST 16: Historical Movements with Null WarehouseId Readable ---");
    // Create an artificial legacy movement with warehouseId: null
    const legacyInv = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "LEGACY-001",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Sent",
        subtotal: 100,
        total: 100,
        currency: "USD",
        items: {
          create: [
            {
              product: { connect: { id: laptop.id } },
              description: "Legacy LapTop",
              quantity: 1,
              unit: "Pcs",
              rate: 100,
              amount: 100,
            },
          ],
        },
      },
    });

    await testPrisma.stockMovement.create({
      data: {
        productId: laptop.id,
        warehouseId: null, // genuine legacy record
        type: "OUT",
        quantity: 1,
        previousStock: 30,
        newStock: 29,
        reference: `INV-LEGACY-001`,
        reason: "Legacy Sales Fulfillment",
      },
    });

    const legacyInfo = await getInvoiceFulfillmentInfo(legacyInv.id, {}, testPrisma);
    assert(
      legacyInfo !== null &&
      legacyInfo.fulfillmentStatus === "FULFILLED" &&
      legacyInfo.fulfillmentWarehouseId === null &&
      legacyInfo.fulfillmentWarehouseName === null,
      "16. Historical fulfillment with null warehouseId readable without errors or fabricated names",
      `FulfillmentWarehouseName: ${legacyInfo?.fulfillmentWarehouseName ?? "null (as expected)"}`
    );

    console.log("\n=====================================================================");
    console.log(`Results: ${passed} Passed, ${failed} Failed`);
    console.log("=====================================================================");

    if (failed > 0) {
      process.exit(1);
    }
  } finally {
    await testPrisma.$disconnect();
    if (fs.existsSync(TEST_DB_PATH)) {
      fs.unlinkSync(TEST_DB_PATH);
    }
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
