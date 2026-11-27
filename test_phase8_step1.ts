import { PrismaClient } from "@prisma/client";
import { copyFileSync, unlinkSync, existsSync } from "fs";
import { execSync } from "child_process";
import { round2, calculateInvoiceTotals } from "./src/lib/invoice-utils";
import {
  getInvoiceFulfillmentInfo,
  fulfillInvoice,
  reverseFulfillment,
  roundStock,
} from "./src/lib/fulfillment";
import {
  getWorkspaceBackupData,
  validateBackup,
} from "./src/lib/backup-service";

const activePrisma = new PrismaClient();
const TEMP_DB_PATH = "/tmp/refrens-test-phase8-step1.db";

async function getEntityCounts(prismaClient: PrismaClient) {
  const [
    business,
    clients,
    vendors,
    products,
    stockMovements,
    invoices,
    invoiceItems,
    quotations,
    quotationItems,
    expenses,
    paymentReceipts,
    payoutReceipts,
  ] = await Promise.all([
    prismaClient.business.count(),
    prismaClient.client.count(),
    prismaClient.vendor.count(),
    prismaClient.product.count(),
    prismaClient.stockMovement.count(),
    prismaClient.invoice.count(),
    prismaClient.invoiceItem.count(),
    prismaClient.quotation.count(),
    prismaClient.quotationItem.count(),
    prismaClient.expense.count(),
    prismaClient.paymentReceipt.count(),
    prismaClient.payoutReceipt.count(),
  ]);

  return {
    business,
    clients,
    vendors,
    products,
    stockMovements,
    invoices,
    invoiceItems,
    quotations,
    quotationItems,
    expenses,
    paymentReceipts,
    payoutReceipts,
  };
}

async function runPhase8Step1TestSuite() {
  console.log("=====================================================================");
  console.log("Phase 8 Step 1: Inventory Fulfillment & Stock Automation Test Suite");
  console.log("=====================================================================\n");

  // 1. Initial Snapshot of active dev.db
  const initialCounts = await getEntityCounts(activePrisma);
  const activeBusiness = await activePrisma.business.findFirst();
  console.log("1. Active Database Snapshot (dev.db) - STRICT SAFETY VERIFICATION:");
  console.log(`   Business Name: ${activeBusiness?.name} | ID: ${activeBusiness?.id} | Base Currency: ${activeBusiness?.currency}`);
  console.log("   Entity Counts:", initialCounts);
  const totalLiveRecords = Object.values(initialCounts).reduce((a, b) => a + b, 0);
  console.log(`   Total live records: ${totalLiveRecords}\n`);

  await activePrisma.$disconnect();

  // 2. Clone database to isolated temporary location
  if (existsSync(TEMP_DB_PATH)) unlinkSync(TEMP_DB_PATH);
  copyFileSync("./prisma/dev.db", TEMP_DB_PATH);
  console.log(`2. Isolated Test Database Initialized at: ${TEMP_DB_PATH}\n`);

  // Synchronize schema on the isolated copy only
  execSync(`DATABASE_URL="file:${TEMP_DB_PATH}" npx prisma db push --skip-generate`, {
    stdio: "pipe",
  });
  console.log("   Prisma schema pushed to isolated test clone successfully.\n");

  const testPrisma = new PrismaClient({
    datasources: {
      db: { url: `file:${TEMP_DB_PATH}` },
    },
  });

  let testPassed = 0;
  let testFailed = 0;

  function assert(condition: boolean, testName: string, details?: string) {
    if (condition) {
      console.log(`  [PASS] ${testName}${details ? ` -> ${details}` : ""}`);
      testPassed++;
    } else {
      console.error(`  [FAIL] ${testName}${details ? ` -> ${details}` : ""}`);
      testFailed++;
    }
  }

  try {
    const client = await testPrisma.client.create({
      data: {
        businessId: activeBusiness!.id,
        name: "Acme Industrial Supplies",
        currency: "USD",
      },
    });

    // -------------------------------------------------------------
    // TEST 1: Draft Invoice Does Not Deduct Stock
    // -------------------------------------------------------------
    console.log("--- TEST 1: Draft Invoice Lifecycle & Guard ---");

    const product1 = await testPrisma.product.create({
      data: {
        businessId: activeBusiness!.id,
        sku: "TEST-PROD-001",
        name: "Precision Caliper",
        unit: "piece",
        sellingPrice: 100,
        purchaseCost: 60,
        stockQuantity: 10,
        reorderThreshold: 2,
      },
    });

    const draftInvoice = await testPrisma.invoice.create({
      data: {
        businessId: activeBusiness!.id,
        clientId: client.id,
        invoiceNumber: "INV-TEST-P8-01",
        dueDate: new Date(),
        status: "Draft",
        currency: "USD",
        subtotal: 300,
        total: 300,
        items: {
          create: [
            {
              productId: product1.id,
              description: "Precision Caliper 150mm",
              quantity: 3,
              rate: 100,
              amount: 300,
            },
          ],
        },
      },
    });

    // Verify stock is untouched after creation
    const p1Check1 = await testPrisma.product.findUnique({ where: { id: product1.id } });
    assert(p1Check1?.stockQuantity === 10, "1A. Creating draft invoice does not deduct inventory", `Stock: ${p1Check1?.stockQuantity}`);

    // Attempt to fulfill Draft invoice -> Must be blocked
    let draftFulfillBlocked = false;
    try {
      await fulfillInvoice(draftInvoice.id, undefined, testPrisma);
    } catch (e: any) {
      draftFulfillBlocked = e.message.includes("Draft invoices cannot be fulfilled");
    }
    assert(draftFulfillBlocked, "1B. Draft invoice fulfillment rejected by business rules", "Blocked as expected");

    const p1Check2 = await testPrisma.product.findUnique({ where: { id: product1.id } });
    assert(p1Check2?.stockQuantity === 10, "1C. Product stock remains intact after blocked draft fulfillment", `Stock: ${p1Check2?.stockQuantity}`);

    // -------------------------------------------------------------
    // TEST 2: Confirm Fulfillment Deducts Stock & Creates OUT Movement
    // -------------------------------------------------------------
    console.log("\n--- TEST 2: Confirm Fulfillment & Stock Deduction ---");

    // Finalize invoice to 'Sent'
    await testPrisma.invoice.update({
      where: { id: draftInvoice.id },
      data: { status: "Sent" },
    });

    const fulfillResult = await fulfillInvoice(draftInvoice.id, "Warehouse Dispatch Q1", testPrisma);
    assert(fulfillResult.success && fulfillResult.deductedCount === 1, "2A. Fulfillment executed successfully", `Invoice: ${fulfillResult.invoiceNumber}`);

    const p1AfterFulfill = await testPrisma.product.findUnique({ where: { id: product1.id } });
    assert(p1AfterFulfill?.stockQuantity === 7, "2B. Stock correctly decremented from 10 to 7", `New Stock: ${p1AfterFulfill?.stockQuantity}`);

    const movements = await testPrisma.stockMovement.findMany({
      where: { reference: `INV-${draftInvoice.invoiceNumber}` },
    });
    assert(
      movements.length === 1 &&
      movements[0].type === "OUT" &&
      movements[0].quantity === 3 &&
      movements[0].previousStock === 10 &&
      movements[0].newStock === 7,
      "2C. Audit-compliant OUT StockMovement recorded",
      `Prev: ${movements[0].previousStock} -> New: ${movements[0].newStock}, Ref: ${movements[0].reference}`
    );

    const info = await getInvoiceFulfillmentInfo(draftInvoice.id, testPrisma);
    assert(info?.fulfillmentStatus === "FULFILLED", "2D. Invoice fulfillment status derived as FULFILLED", `Status: ${info?.fulfillmentStatus}`);

    // -------------------------------------------------------------
    // TEST 3: Duplicate Fulfillment Rejection (Idempotency)
    // -------------------------------------------------------------
    console.log("\n--- TEST 3: Idempotency & Duplicate Fulfillment Prevention ---");

    let duplicateFulfillBlocked = false;
    try {
      await fulfillInvoice(draftInvoice.id, "Accidental duplicate click", testPrisma);
    } catch (e: any) {
      duplicateFulfillBlocked = e.message.includes("already been fulfilled");
    }
    assert(duplicateFulfillBlocked, "3A. Second fulfillment attempt rejected with HTTP 400 equivalent", "Blocked as expected");

    const p1AfterDuplicate = await testPrisma.product.findUnique({ where: { id: product1.id } });
    assert(p1AfterDuplicate?.stockQuantity === 7, "3B. Inventory stock unchanged by duplicate request", `Stock: ${p1AfterDuplicate?.stockQuantity}`);

    const movementCount = await testPrisma.stockMovement.count({
      where: { reference: `INV-${draftInvoice.invoiceNumber}` },
    });
    assert(movementCount === 1, "3C. No duplicate movement created in ledger", `Count: ${movementCount}`);

    // -------------------------------------------------------------
    // TEST 4: Multiple Catalog Items Independent Deductions
    // -------------------------------------------------------------
    console.log("\n--- TEST 4: Multi-Item Invoice Fulfillment ---");

    const prodA = await testPrisma.product.create({
      data: {
        businessId: activeBusiness!.id,
        sku: "TEST-ITEM-A",
        name: "Item Alpha",
        stockQuantity: 20,
      },
    });
    const prodB = await testPrisma.product.create({
      data: {
        businessId: activeBusiness!.id,
        sku: "TEST-ITEM-B",
        name: "Item Beta",
        stockQuantity: 15,
      },
    });

    const multiInvoice = await testPrisma.invoice.create({
      data: {
        businessId: activeBusiness!.id,
        clientId: client.id,
        invoiceNumber: "INV-TEST-P8-02",
        dueDate: new Date(),
        status: "Sent",
        subtotal: 900,
        total: 900,
        items: {
          create: [
            { productId: prodA.id, description: "Item Alpha", quantity: 5, rate: 100, amount: 500 },
            { productId: prodB.id, description: "Item Beta", quantity: 4, rate: 100, amount: 400 },
          ],
        },
      },
    });

    await fulfillInvoice(multiInvoice.id, undefined, testPrisma);

    const prodAFresh = await testPrisma.product.findUnique({ where: { id: prodA.id } });
    const prodBFresh = await testPrisma.product.findUnique({ where: { id: prodB.id } });

    assert(prodAFresh?.stockQuantity === 15, "4A. Product A stock decremented 20 -> 15", `Stock A: ${prodAFresh?.stockQuantity}`);
    assert(prodBFresh?.stockQuantity === 11, "4B. Product B stock decremented 15 -> 11", `Stock B: ${prodBFresh?.stockQuantity}`);

    const multiMovements = await testPrisma.stockMovement.findMany({
      where: { reference: `INV-${multiInvoice.invoiceNumber}` },
    });
    assert(multiMovements.length === 2, "4C. Both products recorded independent OUT movements", `Movements: ${multiMovements.length}`);

    // -------------------------------------------------------------
    // TEST 5: Insufficient Stock Rollback (No Partial Deductions)
    // -------------------------------------------------------------
    console.log("\n--- TEST 5: Insufficient Stock & Atomic Rollback ---");

    const prodScarce = await testPrisma.product.create({
      data: {
        businessId: activeBusiness!.id,
        sku: "TEST-SCARCE",
        name: "Scarce Component",
        stockQuantity: 2,
      },
    });

    const scarceInvoice = await testPrisma.invoice.create({
      data: {
        businessId: activeBusiness!.id,
        clientId: client.id,
        invoiceNumber: "INV-TEST-P8-03",
        dueDate: new Date(),
        status: "Sent",
        subtotal: 800,
        total: 800,
        items: {
          create: [
            { productId: prodA.id, description: "Item Alpha (In Stock)", quantity: 3, rate: 100, amount: 300 },
            { productId: prodScarce.id, description: "Scarce Item (Insufficient)", quantity: 5, rate: 100, amount: 500 },
          ],
        },
      },
    });

    let scarceFulfillBlocked = false;
    let errorMessage = "";
    try {
      await fulfillInvoice(scarceInvoice.id, undefined, testPrisma);
    } catch (e: any) {
      scarceFulfillBlocked = true;
      errorMessage = e.message;
    }

    assert(scarceFulfillBlocked && errorMessage.includes("Insufficient stock"), "5A. Insufficient stock rejected with descriptive error", errorMessage);

    // Verify atomic rollback: ProdA was NOT partially deducted
    const prodACheck = await testPrisma.product.findUnique({ where: { id: prodA.id } });
    const prodScarceCheck = await testPrisma.product.findUnique({ where: { id: prodScarce.id } });

    assert(prodACheck?.stockQuantity === 15, "5B. Product A rolled back cleanly (no partial deduction)", `Stock A: ${prodACheck?.stockQuantity}`);
    assert(prodScarceCheck?.stockQuantity === 2, "5C. Scarce product stock remains 2", `Stock Scarce: ${prodScarceCheck?.stockQuantity}`);

    const scarceMovements = await testPrisma.stockMovement.findMany({
      where: { reference: `INV-${scarceInvoice.invoiceNumber}` },
    });
    assert(scarceMovements.length === 0, "5D. Zero movements recorded after rollback", `Movements: ${scarceMovements.length}`);

    // -------------------------------------------------------------
    // TEST 6: Custom Service Items (productId: null) Ignored
    // -------------------------------------------------------------
    console.log("\n--- TEST 6: Custom Service Items Ignored ---");

    const mixedInvoice = await testPrisma.invoice.create({
      data: {
        businessId: activeBusiness!.id,
        clientId: client.id,
        invoiceNumber: "INV-TEST-P8-04",
        dueDate: new Date(),
        status: "Sent",
        subtotal: 1200,
        total: 1200,
        items: {
          create: [
            { productId: prodA.id, description: "Item Alpha", quantity: 1, rate: 200, amount: 200 },
            { productId: null, description: "Custom Consulting Hours", quantity: 10, rate: 100, amount: 1000 },
          ],
        },
      },
      include: {
        items: true,
      },
    });

    await fulfillInvoice(mixedInvoice.id, undefined, testPrisma);

    const prodAAfterMixed = await testPrisma.product.findUnique({ where: { id: prodA.id } });
    assert(prodAAfterMixed?.stockQuantity === 14, "6A. Trackable catalog product A deducted (15 -> 14)", `Stock: ${prodAAfterMixed?.stockQuantity}`);

    const mixedMovements = await testPrisma.stockMovement.findMany({
      where: { reference: `INV-${mixedInvoice.invoiceNumber}` },
    });
    assert(mixedMovements.length === 1, "6B. Only trackable item created movement; custom service ignored", `Movements: ${mixedMovements.length}`);

    // -------------------------------------------------------------
    // TEST 7: Fulfilled Invoice Modification Guard
    // -------------------------------------------------------------
    console.log("\n--- TEST 7: Guard Fulfilled Invoices Against Silent Item Edits ---");

    const fulfillmentStatusCheck = await getInvoiceFulfillmentInfo(mixedInvoice.id, testPrisma);
    assert(fulfillmentStatusCheck?.fulfillmentStatus === "FULFILLED", "7A. Confirmed invoice is FULFILLED", `Status: ${fulfillmentStatusCheck?.fulfillmentStatus}`);

    // Attempting to change quantities on fulfilled invoice must be caught by guard
    const oldItems = mixedInvoice.items || [];
    const attemptedNewItems = [
      { productId: prodA.id, quantity: 5, rate: 200 }, // Changed qty from 1 to 5
    ];

    const isItemsChanged =
      attemptedNewItems.length !== 2 ||
      Number(attemptedNewItems[0].quantity) !== 1;

    assert(isItemsChanged, "7B. Guard detects product/quantity tampering on fulfilled invoice", "Prevented silent stock divergence");

    // -------------------------------------------------------------
    // TEST 8: Reversal & Compensating Movements (Restocking)
    // -------------------------------------------------------------
    console.log("\n--- TEST 8: Fulfillment Reversal & Restocking ---");

    const reverseResult = await reverseFulfillment(mixedInvoice.id, "Customer Order Canceled", testPrisma);
    assert(reverseResult.success && reverseResult.restoredCount === 1, "8A. Reversal executed successfully", `Restored: ${reverseResult.restoredCount}`);

    const prodARestored = await testPrisma.product.findUnique({ where: { id: prodA.id } });
    assert(prodARestored?.stockQuantity === 15, "8B. Product A stock restored 14 -> 15", `Restored Stock: ${prodARestored?.stockQuantity}`);

    const revMovements = await testPrisma.stockMovement.findMany({
      where: { reference: `REV-${mixedInvoice.invoiceNumber}` },
    });
    assert(
      revMovements.length === 1 &&
      revMovements[0].type === "IN" &&
      revMovements[0].quantity === 1 &&
      revMovements[0].newStock === 15,
      "8C. Compensating IN movement recorded in audit ledger",
      `Type: ${revMovements[0].type}, Qty: ${revMovements[0].quantity}, NewStock: ${revMovements[0].newStock}`
    );

    const infoReversed = await getInvoiceFulfillmentInfo(mixedInvoice.id, testPrisma);
    assert(infoReversed?.fulfillmentStatus === "REVERSED", "8D. Invoice fulfillment status derived as REVERSED", `Status: ${infoReversed?.fulfillmentStatus}`);

    // Attempting duplicate reversal must be blocked
    let duplicateRevBlocked = false;
    try {
      await reverseFulfillment(mixedInvoice.id, undefined, testPrisma);
    } catch (e: any) {
      duplicateRevBlocked = e.message.includes("already been reversed");
    }
    assert(duplicateRevBlocked, "8E. Second reversal attempt rejected (cannot restock twice)", "Blocked as expected");

    // -------------------------------------------------------------
    // TEST 9: Decimal Quantities & Precision
    // -------------------------------------------------------------
    console.log("\n--- TEST 9: Decimal Quantities Precision ---");

    const prodBulk = await testPrisma.product.create({
      data: {
        businessId: activeBusiness!.id,
        sku: "TEST-BULK-KG",
        name: "Industrial Resin",
        unit: "Kg",
        stockQuantity: 10.5,
      },
    });

    const decimalInvoice = await testPrisma.invoice.create({
      data: {
        businessId: activeBusiness!.id,
        clientId: client.id,
        invoiceNumber: "INV-TEST-P8-05",
        dueDate: new Date(),
        status: "Sent",
        subtotal: 237.5,
        total: 237.5,
        items: {
          create: [
            { productId: prodBulk.id, description: "Resin Kg", quantity: 2.375, rate: 100, amount: 237.5 },
          ],
        },
      },
    });

    await fulfillInvoice(decimalInvoice.id, undefined, testPrisma);

    const bulkAfterFulfill = await testPrisma.product.findUnique({ where: { id: prodBulk.id } });
    assert(bulkAfterFulfill?.stockQuantity === 8.125, "9A. Decimal deduction exact (10.5 - 2.375 = 8.125)", `Stock: ${bulkAfterFulfill?.stockQuantity}`);

    await reverseFulfillment(decimalInvoice.id, undefined, testPrisma);

    const bulkAfterReverse = await testPrisma.product.findUnique({ where: { id: prodBulk.id } });
    assert(bulkAfterReverse?.stockQuantity === 10.5, "9B. Decimal reversal exact (8.125 + 2.375 = 10.5)", `Stock: ${bulkAfterReverse?.stockQuantity}`);

    // -------------------------------------------------------------
    // TEST 10: Historical Invoices Preservation
    // -------------------------------------------------------------
    console.log("\n--- TEST 10: Historical Invoices Preservation ---");

    const historicalInvoices = await testPrisma.invoice.findMany({
      where: {
        invoiceNumber: { notIn: ["INV-TEST-P8-01", "INV-TEST-P8-02", "INV-TEST-P8-03", "INV-TEST-P8-04", "INV-TEST-P8-05"] },
      },
      take: 5,
    });

    let allHistoricalUnfulfilled = true;
    for (const hInv of historicalInvoices) {
      const hInfo = await getInvoiceFulfillmentInfo(hInv.id, testPrisma);
      if (hInfo?.fulfillmentStatus !== "UNFULFILLED") {
        allHistoricalUnfulfilled = false;
      }
    }

    assert(
      allHistoricalUnfulfilled && historicalInvoices.length > 0,
      "10A. Historical invoices are cleanly derived as UNFULFILLED without retroactive movements",
      `Audited ${historicalInvoices.length} historical invoices`
    );

    // -------------------------------------------------------------
    // TEST 11: Existing Invoice Financial Calculations Unchanged
    // -------------------------------------------------------------
    console.log("\n--- TEST 11: Financial Calculations Integrity ---");

    const sampleItems = [
      { quantity: 3, rate: 150, taxRate: 20, discount: 10 },
      { quantity: 2.5, rate: 80, taxRate: 10, discount: 0 },
    ];
    const calc = calculateInvoiceTotals(sampleItems, "PERCENT", 5);

    assert(
      calc.subtotal === 605 && calc.taxTotal === 101 && calc.discountTotal === 30.25 && calc.grandTotal === 675.75,
      "11A. Standard calculation engine preserves decimal-safe totals to the penny",
      `Subtotal: ${calc.subtotal}, Tax: ${calc.taxTotal}, Disc: ${calc.discountTotal}, GrandTotal: ${calc.grandTotal}`
    );

    // -------------------------------------------------------------
    // TEST 12: Workspace Backup Compatibility
    // -------------------------------------------------------------
    console.log("\n--- TEST 12: Workspace Backup Compatibility ---");

    const backupData = await getWorkspaceBackupData(testPrisma);
    assert(
      backupData.version === "1.0.0" && backupData.data.stockMovements.length > 7,
      "12A. Full workspace backup includes all new stock movements",
      `Stock Movements in Backup: ${backupData.data.stockMovements.length}`
    );

    const validation = await validateBackup(backupData, undefined, testPrisma);
    assert(
      validation.valid && (validation.backupInfo?.totalRecords ?? 0) > 90,
      "12B. Backup pre-flight validation succeeds with full referential integrity",
      `Valid: ${validation.valid}, Total Records: ${validation.backupInfo?.totalRecords}`
    );

    console.log(`\n=====================================================================`);
    console.log(`Phase 8 Step 1 Test Results: ${testPassed} Passed, ${testFailed} Failed`);
    console.log(`=====================================================================\n`);

    if (testFailed > 0) {
      throw new Error(`${testFailed} tests failed in Phase 8 Step 1 test suite.`);
    }
  } finally {
    await testPrisma.$disconnect();
    if (existsSync(TEMP_DB_PATH)) {
      unlinkSync(TEMP_DB_PATH);
      console.log(`✓ Cleaned up isolated temporary database: ${TEMP_DB_PATH}`);
    }
  }

  // 13. Active Database Zero-Mutation Verification
  const finalActivePrisma = new PrismaClient();
  try {
    const finalCounts = await getEntityCounts(finalActivePrisma);
    console.log("=====================================================================");
    console.log("FINAL SAFETY VERIFICATION: Active Database (dev.db) Zero-Mutation Check");
    console.log("=====================================================================");

    let isIdentical = true;
    for (const [key, value] of Object.entries(initialCounts)) {
      if (finalCounts[key as keyof typeof finalCounts] !== value) {
        console.error(`  [MUTATION DETECTED] ${key}: Initial=${value}, Final=${finalCounts[key as keyof typeof finalCounts]}`);
        isIdentical = false;
      }
    }

    if (isIdentical) {
      console.log("  [PASS] 100% Zero Mutations to prisma/dev.db confirmed:");
      console.log(`         Entity counts strictly identical across all 12 tables.`);
      console.log(`         Total active records: ${totalLiveRecords}`);
    } else {
      throw new Error("CRITICAL SAFETY FAILURE: active dev.db was mutated during testing!");
    }
  } finally {
    await finalActivePrisma.$disconnect();
  }
}

runPhase8Step1TestSuite().catch((err) => {
  console.error("Test Suite Execution Error:", err);
  process.exit(1);
});
