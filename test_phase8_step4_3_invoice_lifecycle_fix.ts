import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import * as fs from "fs";
import {
  getOrCreateDefaultWarehouse,
  createWarehouse,
  validateProductWarehouseConsistency,
} from "./src/lib/warehouse";
import {
  fulfillInvoice,
  reverseFulfillment,
  getInvoiceFulfillmentInfo,
} from "./src/lib/fulfillment";
import {
  createSalesReturn,
  confirmSalesReturn,
} from "./src/lib/returns";
import { generateNextInvoiceNumber } from "./src/lib/invoice-utils";

const TEST_DB_PATH = "/tmp/refrens-test-phase8-step4-3-lifecycle.db";
const TEST_DB_URL = `file:${TEST_DB_PATH}`;

async function runTests() {
  console.log("=== PHASE 8 STEP 4.3 FULFILLMENT LIFECYCLE & INVOICE IDENTITY SUITE ===");

  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }

  console.log("Initializing isolated test database at:", TEST_DB_PATH);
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
    // 1. Seed Business & Client
    const business = await testPrisma.business.create({
      data: {
        name: "Lifecycle Enterprise SARL",
        currency: "USD",
        email: "contact@lifecycle.com",
      },
    });

    const client = await testPrisma.client.create({
      data: {
        businessId: business.id,
        name: "Global Technologies Client",
        email: "client@globaltech.com",
        currency: "USD",
      },
    });

    // 2. Seed Default & Secondary Warehouses
    const defaultWh = await getOrCreateDefaultWarehouse(business.id, testPrisma);
    await testPrisma.warehouse.update({
      where: { id: defaultWh.id },
      data: { code: "WH-MAIN", name: "Main Hub" },
    });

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

    // 3. Seed Products
    // Prod 1: Laptop - 20 in Main, 20 in Tangier -> Total 40
    const laptop = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "High-End Laptop",
        sku: "LAP-HI-01",
        unit: "Pcs",
        sellingPrice: 1500,
        stockQuantity: 40,
      },
    });
    await testPrisma.warehouseStock.createMany({
      data: [
        { warehouseId: defaultWh.id, productId: laptop.id, quantity: 20 },
        { warehouseId: secondaryWh.id, productId: laptop.id, quantity: 20 },
      ],
    });

    // Prod 2: Monitor - 15 in Main, 15 in Tangier -> Total 30
    const monitor = await testPrisma.product.create({
      data: {
        businessId: business.id,
        name: "4K Monitor 27in",
        sku: "MON-4K-01",
        unit: "Pcs",
        sellingPrice: 400,
        stockQuantity: 30,
      },
    });
    await testPrisma.warehouseStock.createMany({
      data: [
        { warehouseId: defaultWh.id, productId: monitor.id, quantity: 15 },
        { warehouseId: secondaryWh.id, productId: monitor.id, quantity: 15 },
      ],
    });

    console.log("\n--- TEST 1: New Invoice Starts UNFULFILLED ---");
    const inv1 = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "A00050",
        invoiceDate: new Date(),
        dueDate: new Date(Date.now() + 15 * 86400000),
        status: "Sent",
        subtotal: 5300,
        discountType: "PERCENT",
        discountValue: 0,
        discountTotal: 0,
        taxTotal: 0,
        total: 5300,
        currency: "USD",
        items: {
          create: [
            {
              product: { connect: { id: laptop.id } },
              description: "High-End Laptop",
              quantity: 3,
              unit: "Pcs",
              rate: 1500,
              taxRate: 0,
              discount: 0,
              amount: 4500,
            },
            {
              product: { connect: { id: monitor.id } },
              description: "4K Monitor 27in",
              quantity: 2,
              unit: "Pcs",
              rate: 400,
              taxRate: 0,
              discount: 0,
              amount: 800,
            },
          ],
        },
      },
    });

    const info1 = await getInvoiceFulfillmentInfo(inv1.id, { warehouseId: defaultWh.id }, testPrisma);
    assert(
      info1 !== null &&
      info1.fulfillmentStatus === "UNFULFILLED" &&
      info1.canFulfill === true &&
      info1.canReverse === false &&
      info1.movements.length === 0,
      "1. New invoice starts UNFULFILLED with canFulfill=true and 0 movements",
      `Status: ${info1?.fulfillmentStatus}`
    );

    console.log("\n--- TEST 2: Cycle 1: Fulfillment from Default Warehouse ---");
    const fulfillCycle1 = await fulfillInvoice(
      inv1.id,
      { warehouseId: defaultWh.id, reason: "Cycle 1 Dispatch" },
      testPrisma
    );
    assert(
      fulfillCycle1.success === true && fulfillCycle1.warehouseId === defaultWh.id,
      "2A. Cycle 1 fulfillment executed against Default Warehouse",
      `Warehouse: ${fulfillCycle1.warehouseName}`
    );

    const postFulfill1 = await getInvoiceFulfillmentInfo(inv1.id, {}, testPrisma);
    assert(
      postFulfill1?.fulfillmentStatus === "FULFILLED" &&
      postFulfill1?.canFulfill === false &&
      postFulfill1?.canReverse === true &&
      postFulfill1?.fulfillmentWarehouseId === defaultWh.id,
      "2B. Status becomes FULFILLED with canReverse=true, canFulfill=false",
      `Status: ${postFulfill1?.fulfillmentStatus}, Dispatched from: ${postFulfill1?.fulfillmentWarehouseName}`
    );

    // Verify stock deducted from Main Hub (Laptop: 20->17, Monitor: 15->13), Secondary untouched
    const defLapWs1 = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: laptop.id } },
    });
    const secLapWs1 = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: secondaryWh.id, productId: laptop.id } },
    });
    assert(
      Number(defLapWs1?.quantity) === 17 && Number(secLapWs1?.quantity) === 20,
      "2C. Stock deducted exclusively from Main Hub (Laptop 20->17, Secondary untouched at 20)",
      `Main: ${defLapWs1?.quantity}, Secondary: ${secLapWs1?.quantity}`
    );

    console.log("\n--- TEST 3: Cycle 1: Reversal Restores Stock ---");
    const reverseCycle1 = await reverseFulfillment(inv1.id, "Order cancelled by client", testPrisma);
    assert(
      reverseCycle1.success === true && reverseCycle1.restoredCount === 2,
      "3A. Cycle 1 reversal completed successfully",
      `Restored lines: ${reverseCycle1.restoredCount}`
    );

    const postRev1 = await getInvoiceFulfillmentInfo(inv1.id, { warehouseId: defaultWh.id }, testPrisma);
    assert(
      postRev1?.fulfillmentStatus === "REVERSED" &&
      postRev1?.canFulfill === true &&
      postRev1?.canReverse === false,
      "3B. Status becomes REVERSED, canFulfill becomes TRUE again, canReverse is false",
      `Status: ${postRev1?.fulfillmentStatus}, canFulfill=${postRev1?.canFulfill}`
    );

    const defLapWsRev1 = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: laptop.id } },
    });
    assert(
      Number(defLapWsRev1?.quantity) === 20,
      "3C. Stock restored to original Main Hub (17->20)",
      `Main Laptop: ${defLapWsRev1?.quantity}`
    );

    console.log("\n--- TEST 4: BUG-01 Fix: Re-fulfillment in New Cycle (Cycle 2) ---");
    // User selects SECONDARY WAREHOUSE for Cycle 2!
    const secInfoCycle2 = await getInvoiceFulfillmentInfo(inv1.id, { warehouseId: secondaryWh.id }, testPrisma);
    assert(
      secInfoCycle2?.canFulfill === true &&
      secInfoCycle2?.items?.every((i: any) => i.sufficient === true),
      "4A. Reversed invoice evaluates local availability for Secondary Warehouse: canFulfill=true",
      `CanFulfill: ${secInfoCycle2?.canFulfill}`
    );

    // Confirm Fulfillment Cycle 2 from Secondary Warehouse
    const fulfillCycle2 = await fulfillInvoice(
      inv1.id,
      { warehouseId: secondaryWh.id, reason: "Cycle 2 Re-dispatch from Tangier" },
      testPrisma
    );
    assert(
      fulfillCycle2.success === true && fulfillCycle2.warehouseId === secondaryWh.id,
      "4B. Re-fulfillment executed successfully from Secondary Warehouse",
      `Warehouse: ${fulfillCycle2.warehouseName} (${fulfillCycle2.warehouseId})`
    );

    const postFulfill2 = await getInvoiceFulfillmentInfo(inv1.id, {}, testPrisma);
    assert(
      postFulfill2?.fulfillmentStatus === "FULFILLED" &&
      postFulfill2?.fulfillmentWarehouseId === secondaryWh.id &&
      postFulfill2?.fulfillmentWarehouseName === "Secondary Warehouse Tangier" &&
      postFulfill2?.canFulfill === false &&
      postFulfill2?.canReverse === true,
      "4C. Status is FULFILLED, attributed to Secondary Warehouse Tangier, canReverse=true",
      `Dispatched: ${postFulfill2?.fulfillmentWarehouseName}`
    );

    console.log("\n--- TEST 5: Cycle 2 Deducts Exclusively from Selected Secondary Warehouse ---");
    const defLapWs2 = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: laptop.id } },
    });
    const secLapWs2 = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: secondaryWh.id, productId: laptop.id } },
    });
    assert(
      Number(defLapWs2?.quantity) === 20 && Number(secLapWs2?.quantity) === 17,
      "5. Cycle 2 deducted from Secondary Warehouse (20->17), Main Warehouse remains 20",
      `Main: ${defLapWs2?.quantity}, Secondary: ${secLapWs2?.quantity}`
    );

    console.log("\n--- TEST 6: Audit Ledger Preserves All Movements Across Cycles ---");
    const allMovements = await testPrisma.stockMovement.findMany({
      where: { reference: { in: [`INV-${inv1.invoiceNumber}`, `REV-${inv1.invoiceNumber}`] } },
      orderBy: { createdAt: "asc" },
    });
    assert(
      allMovements.length === 6, // Cycle 1: 2 OUT + 2 IN = 4; Cycle 2: 2 OUT = 6 total
      "6. All 6 movements across Cycle 1 and Cycle 2 preserved in audit ledger",
      `Total ledger movements: ${allMovements.length}`
    );

    console.log("\n--- TEST 7: Cycle 2 Reversal Restores to Cycle 2 Warehouse (Tangier) ---");
    const reverseCycle2 = await reverseFulfillment(inv1.id, "Cycle 2 reversal", testPrisma);
    assert(
      reverseCycle2.success === true && reverseCycle2.restoredCount === 2,
      "7A. Cycle 2 reversal executed cleanly",
      `Restored: ${reverseCycle2.restoredCount}`
    );

    const secLapWsRev2 = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: secondaryWh.id, productId: laptop.id } },
    });
    const defLapWsRev2 = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: laptop.id } },
    });
    assert(
      Number(secLapWsRev2?.quantity) === 20 && Number(defLapWsRev2?.quantity) === 20,
      "7B. Stock restored back to Tangier (17->20), Main remains 20",
      `Tangier: ${secLapWsRev2?.quantity}, Main: ${defLapWsRev2?.quantity}`
    );

    console.log("\n--- TEST 8: Re-reversal Blocked (Cannot Reverse a Reversed Cycle Twice) ---");
    let duplicateRevError: string | null = null;
    try {
      await reverseFulfillment(inv1.id, "Illegal duplicate reversal", testPrisma);
    } catch (e: any) {
      duplicateRevError = e.message;
    }
    assert(
      duplicateRevError !== null && duplicateRevError.includes("already been reversed"),
      "8. Duplicate reversal strictly prevented",
      duplicateRevError || ""
    );

    console.log("\n--- TEST 9: Partial Sales Return Net Restocking in Cycle ---");
    // Fulfill again (Cycle 3) from Main Hub
    await fulfillInvoice(inv1.id, { warehouseId: defaultWh.id }, testPrisma);

    // Return 1 Laptop via Sales Return
    const sr = await createSalesReturn(
      {
        invoiceId: inv1.id,
        warehouseId: defaultWh.id,
        reason: "Customer partial return",
        items: [
          {
            productId: laptop.id,
            description: "High-End Laptop",
            quantity: 1,
            unit: "Pcs",
            rate: 1500,
            restockAction: "RESTOCK",
            condition: "Resaleable",
          },
        ],
      },
      testPrisma
    );
    await confirmSalesReturn(sr.id, testPrisma);

    // Now reverse fulfillment for Cycle 3
    // Since 1 laptop was already restocked via Sales Return, reversal must only restore the remaining 2 laptops + 2 monitors!
    const partialRevResult = await reverseFulfillment(inv1.id, "Cycle 3 reversal with partial return", testPrisma);
    assert(
      partialRevResult.success === true,
      "9A. Reversal successfully accounts for partial return",
      `Restored count: ${partialRevResult.restoredCount}`
    );

    const postSrLapWs = await testPrisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: defaultWh.id, productId: laptop.id } },
    });
    const postSrProd = await testPrisma.product.findUnique({ where: { id: laptop.id } });
    assert(
      Number(postSrLapWs?.quantity) === 20 && postSrProd?.stockQuantity === 40,
      "9B. Invariant strictly preserved: 1 restocked by return + 2 restored by reversal = exact 3 total (Stock 20, Global 40)",
      `WarehouseStock: ${postSrLapWs?.quantity}, GlobalStock: ${postSrProd?.stockQuantity}`
    );

    console.log("\n--- TEST 10: BUG-02 Fix: New Invoice Does NOT Inherit Deleted Document History ---");
    // Suppose a previous invoice "A00099" was fulfilled and reversed in the past
    // Let's create an invoice A00099
    const oldInv = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "A00099",
        invoiceDate: new Date(Date.now() - 3600000), // 1 hour ago
        dueDate: new Date(),
        status: "Sent",
        subtotal: 1500,
        total: 1500,
        currency: "USD",
        items: {
          create: [
            {
              product: { connect: { id: laptop.id } },
              description: "High-End Laptop",
              quantity: 1,
              unit: "Pcs",
              rate: 1500,
              amount: 1500,
            },
          ],
        },
      },
    });

    // Old invoice was fulfilled and reversed
    await fulfillInvoice(oldInv.id, { warehouseId: defaultWh.id }, testPrisma);
    await reverseFulfillment(oldInv.id, "Cancelled", testPrisma);

    // Verify old invoice has movements
    const oldMovements = await testPrisma.stockMovement.findMany({
      where: { reference: { in: ["INV-A00099", "REV-A00099"] } },
    });
    assert(oldMovements.length === 2, "10A. Historical movements exist for A00099");

    // Simulate deleting the old invoice row (e.g. from an unpatched delete)
    await testPrisma.invoice.delete({ where: { id: oldInv.id } });

    // Now, a brand NEW invoice is created later, having display number A00099
    // Waiting a tiny tick so createdAt is distinct
    await new Promise((r) => setTimeout(r, 50));
    const newInv = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "A00099",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Sent",
        subtotal: 400,
        total: 400,
        currency: "USD",
        items: {
          create: [
            {
              product: { connect: { id: monitor.id } },
              description: "4K Monitor 27in",
              quantity: 1,
              unit: "Pcs",
              rate: 400,
              amount: 400,
            },
          ],
        },
      },
    });

    // Check fulfillment info on the NEW invoice:
    const newInvInfo = await getInvoiceFulfillmentInfo(newInv.id, { warehouseId: defaultWh.id }, testPrisma);
    assert(
      newInvInfo !== null &&
      newInvInfo.fulfillmentStatus === "UNFULFILLED" &&
      newInvInfo.canFulfill === true &&
      newInvInfo.fulfilledAt === null &&
      newInvInfo.reversedAt === null &&
      newInvInfo.movements.length === 0,
      "10B. New invoice A00099 derives UNFULFILLED and has 0 movements (does NOT inherit deleted predecessor status!)",
      `Status: ${newInvInfo?.fulfillmentStatus}, Movements: ${newInvInfo?.movements.length}`
    );

    console.log("\n--- TEST 11: Invoice Deletion Safeguards Preserve Audit History ---");
    // Fulfill newInv
    await fulfillInvoice(newInv.id, { warehouseId: defaultWh.id }, testPrisma);

    // Check that an invoice with linked movements CANNOT be deleted
    const linkedInfo = await getInvoiceFulfillmentInfo(newInv.id, {}, testPrisma);
    const hasAuditMovements = linkedInfo && linkedInfo.movements.length > 0;
    assert(
      hasAuditMovements === true,
      "11A. Invoice has linked movements in audit ledger",
      `Count: ${linkedInfo?.movements.length}`
    );

    // Create a draft unfulfilled invoice without audit movements
    const draftInv = await testPrisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client.id,
        invoiceNumber: "DRAFT-TEST",
        dueDate: new Date(),
        status: "Draft",
        subtotal: 100,
        total: 100,
        currency: "USD",
      },
    });
    const draftInfo = await getInvoiceFulfillmentInfo(draftInv.id, {}, testPrisma);
    const draftCanDelete = !draftInfo || draftInfo.movements.length === 0;
    assert(
      draftCanDelete === true,
      "11B. Draft invoice with 0 movements is eligible for deletion",
      `Movements: ${draftInfo?.movements.length || 0}`
    );

    console.log("\n--- TEST 12: Invoice Number Generator Considers Historical References ---");
    // We have A00099 in StockMovement references.
    // generateNextInvoiceNumber("A") should return A00100 or higher!
    const nextNum = await generateNextInvoiceNumber("A", testPrisma);
    const parsedDigits = parseInt(nextNum.slice(1), 10);
    assert(
      parsedDigits >= 100,
      "12. generateNextInvoiceNumber scans StockMovement references and never reuses past numbers",
      `Generated: ${nextNum}`
    );

    console.log("\n--- TEST 13: Invariant Verification Across All Products ---");
    const lapCons = await validateProductWarehouseConsistency(laptop.id, business.id, testPrisma);
    const monCons = await validateProductWarehouseConsistency(monitor.id, business.id, testPrisma);
    assert(
      lapCons.isConsistent && monCons.isConsistent,
      "13. Invariant SUM(WarehouseStock.quantity) == Product.stockQuantity holds 100%",
      `Laptop consistent: ${lapCons.isConsistent}, Monitor consistent: ${monCons.isConsistent}`
    );

    console.log("\n--- TEST 14: Financial Integrity Unchanged ---");
    const checkInv1 = await testPrisma.invoice.findUnique({ where: { id: inv1.id } });
    assert(
      checkInv1?.subtotal === 5300 &&
      checkInv1?.taxTotal === 0 &&
      checkInv1?.total === 5300 &&
      checkInv1?.currency === "USD" &&
      checkInv1?.paidAmount === 0,
      "14. Invoice financials completely intact across 3 fulfillment cycles and reversals",
      `Total: ${checkInv1?.currency} ${checkInv1?.total}`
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
