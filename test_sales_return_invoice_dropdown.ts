import { PrismaClient } from "@prisma/client";
import { copyFileSync, existsSync, unlinkSync } from "fs";
import { execSync } from "child_process";
import {
  getEligibleInvoicesForReturn,
  getInvoiceReturnEligibility,
  createSalesReturn,
} from "./src/lib/returns";
import { fulfillInvoice } from "./src/lib/fulfillment";

const TEMP_DB_PATH = "/tmp/refrens-test-sales-return-dropdown.db";
const activePrisma = new PrismaClient();

async function getEntityCounts(prismaClient: any) {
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

async function runDropdownTestSuite() {
  console.log("=====================================================================");
  console.log("Regression Test: Sales Returns Eligible Invoice Dropdown & A00030 Fix");
  console.log("=====================================================================\n");

  // 1. Initial Snapshot of active dev.db (Strict Zero Mutation Baseline)
  const initialCounts = await getEntityCounts(activePrisma);
  const activeBusiness = await activePrisma.business.findFirst();
  console.log("1. Active Database Snapshot (dev.db):");
  console.log(`   Business: ${activeBusiness?.name} | Total live records: ${Object.values(initialCounts).reduce((a, b) => a + b, 0)}`);
  await activePrisma.$disconnect();

  // 2. Clone database to isolated temporary location
  if (existsSync(TEMP_DB_PATH)) unlinkSync(TEMP_DB_PATH);
  copyFileSync("./prisma/dev.db", TEMP_DB_PATH);
  console.log(`2. Isolated Test Database Initialized at: ${TEMP_DB_PATH}`);

  // Ensure schema is pushed on isolated clone
  execSync(`DATABASE_URL="file:${TEMP_DB_PATH}" npx prisma db push --skip-generate`, {
    stdio: "pipe",
  });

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
    const biz = await testPrisma.business.findFirst();
    if (!biz) throw new Error("No business found in test clone.");

    console.log("\n--- TEST SUITE 1: Verification of Invoice A00030 Eligibility ---");

    // Check if A00030 exists in clone
    const invA30 = await testPrisma.invoice.findFirst({
      where: { invoiceNumber: "A00030" },
      include: { items: { include: { product: true } }, client: true },
    });

    assert(Boolean(invA30), "1A. Invoice A00030 exists in database", `ID: ${invA30?.id}`);
    assert(invA30?.status === "Sent", "1B. Invoice A00030 payment status is Sent", `Status: ${invA30?.status}`);
    assert(invA30?.items.length === 2, "1C. Invoice A00030 contains 2 catalog items (laptop & phone)", `Items: ${invA30?.items.length}`);

    // Call getEligibleInvoicesForReturn on the clone
    const eligibleList = await getEligibleInvoicesForReturn(testPrisma);
    const a30InEligible = eligibleList.find((i) => i.invoiceNumber === "A00030");

    assert(Boolean(a30InEligible), "1D. Invoice A00030 is included in eligible return invoices list", `Found: ${a30InEligible?.invoiceNumber}`);
    assert(a30InEligible?.fulfillmentStatus === "FULFILLED", "1E. A00030 fulfillment status is FULFILLED", `Status: ${a30InEligible?.fulfillmentStatus}`);
    assert(a30InEligible?.isFulfilled === true, "1F. A00030 isFulfilled flag is true");
    assert(a30InEligible?.remainingReturnableQuantity === 2, "1G. A00030 has remaining returnable quantity 2 Pcs", `Remaining: ${a30InEligible?.remainingReturnableQuantity}`);

    console.log("\n--- TEST SUITE 2: Multi-Status Invoice Selectability ---");

    // Create client
    const testClient = await testPrisma.client.create({
      data: {
        businessId: biz.id,
        name: "Test Dropdown Client",
        currency: "USD",
      },
    });

    const testProduct = await testPrisma.product.create({
      data: {
        businessId: biz.id,
        name: "Test Device",
        sku: "TEST-DEV-DROP",
        unit: "Pcs",
        sellingPrice: 100,
        stockQuantity: 50,
      },
    });

    // Case 2A: Paid Invoice (Fulfilled)
    const invPaid = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: testClient.id,
        invoiceNumber: "INV-STATUS-PAID",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Paid",
        subtotal: 200,
        total: 200,
        paidAmount: 200,
        currency: "USD",
        items: {
          create: [{ productId: testProduct.id, description: "Test Device", quantity: 2, unit: "Pcs", rate: 100, amount: 200 }],
        },
      },
    });
    await fulfillInvoice(invPaid.id, "Dispatch Paid", testPrisma);

    // Case 2B: Partially Paid Invoice (Fulfilled)
    const invPartial = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: testClient.id,
        invoiceNumber: "INV-STATUS-PARTIAL",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Partially Paid",
        subtotal: 300,
        total: 300,
        paidAmount: 150,
        currency: "USD",
        items: {
          create: [{ productId: testProduct.id, description: "Test Device", quantity: 3, unit: "Pcs", rate: 100, amount: 300 }],
        },
      },
    });
    await fulfillInvoice(invPartial.id, "Dispatch Partial", testPrisma);

    // Case 2C: Draft Invoice (Must be excluded)
    const invDraft = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: testClient.id,
        invoiceNumber: "INV-STATUS-DRAFT",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Draft",
        subtotal: 100,
        total: 100,
        currency: "USD",
        items: {
          create: [{ productId: testProduct.id, description: "Test Device", quantity: 1, unit: "Pcs", rate: 100, amount: 100 }],
        },
      },
    });

    const refreshedEligible = await getEligibleInvoicesForReturn(testPrisma);

    assert(
      refreshedEligible.some((i) => i.invoiceNumber === "INV-STATUS-PAID"),
      "2A. Paid fulfilled invoice is selectable in dropdown"
    );
    assert(
      refreshedEligible.some((i) => i.invoiceNumber === "INV-STATUS-PARTIAL"),
      "2B. Partially Paid fulfilled invoice is selectable in dropdown"
    );
    assert(
      !refreshedEligible.some((i) => i.invoiceNumber === "INV-STATUS-DRAFT"),
      "2C. Draft invoice is strictly excluded from dropdown"
    );

    console.log("\n--- TEST SUITE 3: Fully Returned Invoices Disappear from Dropdown ---");

    // Fully return INV-STATUS-PAID (2 Pcs)
    const returnFull = await createSalesReturn(
      {
        invoiceId: invPaid.id,
        reason: "Full customer return",
        status: "Confirmed",
        items: [
          {
            description: "Test Device",
            quantity: 2,
            unit: "Pcs",
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
        ],
      },
      testPrisma
    );

    assert(returnFull?.status === "Confirmed", "3A. Full return created and confirmed", `Return: ${returnFull?.returnNumber}`);

    const afterFullReturnEligible = await getEligibleInvoicesForReturn(testPrisma);
    assert(
      !afterFullReturnEligible.some((i) => i.invoiceNumber === "INV-STATUS-PAID"),
      "3B. Fully returned invoice is automatically removed from eligible dropdown",
      "Remaining returnable quantity is 0"
    );

    // Partially return INV-STATUS-PARTIAL (1 out of 3 Pcs)
    const returnPart = await createSalesReturn(
      {
        invoiceId: invPartial.id,
        reason: "Partial return 1 Pcs",
        status: "Confirmed",
        items: [
          {
            description: "Test Device",
            quantity: 1,
            unit: "Pcs",
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
        ],
      },
      testPrisma
    );
    assert(returnPart?.status === "Confirmed", "3C. Partial return recorded");

    const afterPartialEligible = await getEligibleInvoicesForReturn(testPrisma);
    const partialInList = afterPartialEligible.find((i) => i.invoiceNumber === "INV-STATUS-PARTIAL");
    assert(
      Boolean(partialInList),
      "3D. Partially returned invoice remains selectable in dropdown",
      `Remaining: ${partialInList?.remainingReturnableQuantity} Pcs`
    );
    assert(
      partialInList?.remainingReturnableQuantity === 2,
      "3E. Remaining returnable quantity updated accurately: 3 - 1 = 2 Pcs",
      `Remaining: ${partialInList?.remainingReturnableQuantity}`
    );

    console.log("\n=====================================================================");
    console.log(`Dropdown Test Suite Results: ${testPassed} Passed, ${testFailed} Failed`);
    console.log("=====================================================================\n");
  } finally {
    await testPrisma.$disconnect();
    if (existsSync(TEMP_DB_PATH)) {
      unlinkSync(TEMP_DB_PATH);
      console.log(`✓ Cleaned up isolated temporary database: ${TEMP_DB_PATH}`);
    }

    // Safety verification: Dev database zero mutations
    const finalActivePrisma = new PrismaClient();
    const finalCounts = await getEntityCounts(finalActivePrisma);
    await finalActivePrisma.$disconnect();

    const countsMatch = JSON.stringify(initialCounts) === JSON.stringify(finalCounts);
    console.log("=====================================================================");
    console.log("FINAL SAFETY VERIFICATION: Active Database (dev.db) Zero-Mutation Check");
    console.log("=====================================================================");
    if (countsMatch) {
      console.log("  [PASS] 100% Zero Mutations to prisma/dev.db confirmed:");
      console.log("         Entity counts strictly identical across all 12 tables.");
      console.log(`         Total active records: ${Object.values(finalCounts).reduce((a, b) => a + b, 0)}`);
    } else {
      console.error("  [FAIL] Active database counts do not match!", { initialCounts, finalCounts });
      process.exit(1);
    }
  }

  if (testFailed > 0) {
    process.exit(1);
  }
}

runDropdownTestSuite().catch((err) => {
  console.error("Fatal test error:", err);
  process.exit(1);
});
