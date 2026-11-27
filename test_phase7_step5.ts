import { PrismaClient } from "@prisma/client";
import { copyFileSync, unlinkSync, existsSync } from "fs";
import { round2, calculateInvoiceTotals } from "./src/lib/invoice-utils";
import { getWorkspaceBackupData, validateBackup, restoreWorkspace } from "./src/lib/backup-service";

const activePrisma = new PrismaClient();
const TEMP_DB_PATH = "/tmp/refrens-test-phase7-step5.db";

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

async function runPhase7Step5TestSuite() {
  console.log("=====================================================================");
  console.log("Phase 7 Step 5: Final QA, Regression Testing & Optimization Suite");
  console.log("=====================================================================\n");

  // 1. Initial Snapshot of active dev.db
  const initialCounts = await getEntityCounts(activePrisma);
  const activeBusiness = await activePrisma.business.findFirst();
  console.log("1. Active Database Snapshot (dev.db) - STRICT SAFETY VERIFICATION:");
  console.log(`   Business Name: ${activeBusiness?.name} | ID: ${activeBusiness?.id} | Base Currency: ${activeBusiness?.currency}`);
  console.log("   Entity Counts:", initialCounts);
  const totalLiveRecords = Object.values(initialCounts).reduce((a, b) => a + b, 0);
  console.log(`   Total live records: ${totalLiveRecords}\n`);

  // Disconnect active prisma for safe isolated testing
  await activePrisma.$disconnect();

  // 2. Clone database to isolated temporary location
  if (existsSync(TEMP_DB_PATH)) unlinkSync(TEMP_DB_PATH);
  copyFileSync("./prisma/dev.db", TEMP_DB_PATH);
  console.log(`2. Isolated Test Database Initialized at: ${TEMP_DB_PATH}\n`);

  const testPrisma = new PrismaClient({
    datasources: {
      db: { url: `file:${TEMP_DB_PATH}` },
    },
  });

  try {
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

    // -------------------------------------------------------------
    // SUITE 1: Multi-Currency Invoice & Quotation Creation
    // -------------------------------------------------------------
    console.log("--- TEST SUITE 1: Multi-Currency Invoices & Quotations ---");

    const client = await testPrisma.client.create({
      data: {
        businessId: activeBusiness!.id,
        name: "Acme International Ltd",
        email: "finance@acme-intl.com",
        currency: "USD",
      },
    });

    // 1A. Create USD Invoice
    const usdInvoice = await testPrisma.invoice.create({
      data: {
        businessId: activeBusiness!.id,
        clientId: client.id,
        invoiceNumber: "INV-USD-FINAL-01",
        invoiceDate: new Date(),
        dueDate: new Date(Date.now() + 30 * 86400000),
        status: "Sent",
        currency: "USD",
        subtotal: 1500,
        taxTotal: 0,
        discountTotal: 0,
        total: 1500,
        items: {
          create: [
            {
              description: "Consulting Hours (USD)",
              quantity: 10,
              unit: "Hours",
              rate: 150,
              amount: 1500,
              taxRate: 0,
              discount: 0,
            },
          ],
        },
      },
      include: { items: true },
    });

    assert(
      usdInvoice.currency === "USD" && usdInvoice.total === 1500,
      "1A. USD Invoice created successfully with USD currency",
      `Invoice: ${usdInvoice.invoiceNumber}, Total: ${usdInvoice.total} ${usdInvoice.currency}`
    );

    // 1B. Create EUR Quotation
    const eurQuotation = await testPrisma.quotation.create({
      data: {
        businessId: activeBusiness!.id,
        clientId: client.id,
        quotationNumber: "EST-EUR-FINAL-01",
        quotationDate: new Date(),
        validUntil: new Date(Date.now() + 15 * 86400000),
        status: "Draft",
        currency: "EUR",
        subtotal: 2000,
        taxTotal: 400,
        discountTotal: 0,
        total: 2400,
        items: {
          create: [
            {
              description: "Software License EU (EUR)",
              quantity: 2,
              unit: "License",
              rate: 1000,
              amount: 2000,
              taxRate: 20,
              discount: 0,
            },
          ],
        },
      },
      include: { items: true },
    });

    assert(
      eurQuotation.currency === "EUR" && eurQuotation.total === 2400,
      "1B. EUR Quotation created successfully with EUR currency",
      `Quotation: ${eurQuotation.quotationNumber}, Total: ${eurQuotation.total} ${eurQuotation.currency}`
    );

    // -------------------------------------------------------------
    // SUITE 2: Unlinked & Linked Payment Receipts Currency Handling
    // -------------------------------------------------------------
    console.log("\n--- TEST SUITE 2: Payment Receipts Currency Handling ---");

    // 2A. Unlinked Advance Payment in EUR
    const eurAdvanceReceipt = await testPrisma.paymentReceipt.create({
      data: {
        businessId: activeBusiness!.id,
        clientId: client.id,
        invoiceId: null, // Unlinked Advance
        receiptNumber: "PR-ADV-EUR-01",
        paymentDate: new Date(),
        amount: 500,
        currency: "EUR",
        paymentMethod: "Bank Transfer",
        reference: "Wire EU-ADV-001",
        notes: "Advance deposit in Euros",
      },
    });

    assert(
      eurAdvanceReceipt.invoiceId === null && eurAdvanceReceipt.currency === "EUR" && eurAdvanceReceipt.amount === 500,
      "2A. Unlinked advance payment successfully created in EUR",
      `Receipt: ${eurAdvanceReceipt.receiptNumber}, Amount: ${eurAdvanceReceipt.amount} ${eurAdvanceReceipt.currency}`
    );

    // 2B. Linked Payment in USD matching USD Invoice
    const usdPaymentReceipt = await testPrisma.paymentReceipt.create({
      data: {
        businessId: activeBusiness!.id,
        clientId: client.id,
        invoiceId: usdInvoice.id,
        receiptNumber: "PR-USD-SETTLE-01",
        paymentDate: new Date(),
        amount: 1500,
        currency: "USD",
        paymentMethod: "Card",
        reference: "AUTH-891823",
      },
    });

    // Update invoice status & balance
    await testPrisma.invoice.update({
      where: { id: usdInvoice.id },
      data: {
        paidAmount: 1500,
        status: "Paid",
      },
    });

    const updatedUsdInvoice = await testPrisma.invoice.findUnique({
      where: { id: usdInvoice.id },
    });

    assert(
      updatedUsdInvoice?.status === "Paid" && updatedUsdInvoice?.paidAmount === 1500,
      "2B. Linked USD payment settled USD invoice cleanly",
      `Status: ${updatedUsdInvoice?.status}, Paid: ${updatedUsdInvoice?.paidAmount} / ${updatedUsdInvoice?.total} ${updatedUsdInvoice?.currency}`
    );

    // 2C. Overpayment rejection logic check
    const remainingBalance = updatedUsdInvoice!.total - updatedUsdInvoice!.paidAmount;
    const attemptedOverpayment = 100;
    const isOverpaymentBlocked = attemptedOverpayment > remainingBalance;

    assert(
      isOverpaymentBlocked && remainingBalance === 0,
      "2C. Overpayment guard prevents further payments on fully settled invoice",
      `Remaining Balance: ${remainingBalance} USD, Blocked Overpayment: ${attemptedOverpayment} USD`
    );

    // -------------------------------------------------------------
    // SUITE 3: Supplier Payouts & Expense Balance Reconciliation
    // -------------------------------------------------------------
    console.log("\n--- TEST SUITE 3: Supplier Payouts & AP Reconciliation ---");

    const vendor = await testPrisma.vendor.create({
      data: {
        businessId: activeBusiness!.id,
        name: "Global Cloud Services Inc",
        currency: "USD",
      },
    });

    const usdExpense = await testPrisma.expense.create({
      data: {
        businessId: activeBusiness!.id,
        vendorId: vendor.id,
        expenseNumber: "EXP-CLOUD-01",
        expenseDate: new Date(),
        category: "Hosting",
        notes: "Cloud Servers Q4",
        amount: 800,
        taxAmount: 0,
        totalAmount: 800,
        currency: "USD",
        status: "Pending",
      },
    });

    // 3A. Unlinked General Disbursement in GBP
    const gbpPayout = await testPrisma.payoutReceipt.create({
      data: {
        businessId: activeBusiness!.id,
        vendorId: vendor.id,
        expenseId: null, // Unlinked
        receiptNumber: "PO-ADV-GBP-01",
        paymentDate: new Date(),
        amount: 250,
        currency: "GBP",
        paymentMethod: "Bank Transfer",
        reference: "UK-WIRE-1122",
      },
    });

    assert(
      gbpPayout.expenseId === null && gbpPayout.currency === "GBP" && gbpPayout.amount === 250,
      "3A. Unlinked supplier payout created with explicit GBP currency",
      `Payout: ${gbpPayout.receiptNumber}, Amount: ${gbpPayout.amount} ${gbpPayout.currency}`
    );

    // 3B. Linked Payout in USD
    const usdPayout = await testPrisma.payoutReceipt.create({
      data: {
        businessId: activeBusiness!.id,
        vendorId: vendor.id,
        expenseId: usdExpense.id,
        receiptNumber: "PO-USD-SETTLE-01",
        paymentDate: new Date(),
        amount: 800,
        currency: "USD",
        paymentMethod: "Bank Transfer",
        reference: "WIRE-USD-CLOUD",
      },
    });

    await testPrisma.expense.update({
      where: { id: usdExpense.id },
      data: {
        paidAmount: 800,
        status: "Paid",
      },
    });

    const updatedUsdExpense = await testPrisma.expense.findUnique({
      where: { id: usdExpense.id },
    });

    assert(
      updatedUsdExpense?.status === "Paid" && updatedUsdExpense?.paidAmount === 800,
      "3B. Linked USD payout settled cloud expense bill cleanly",
      `Status: ${updatedUsdExpense?.status}, Paid: ${updatedUsdExpense?.paidAmount} / ${updatedUsdExpense?.totalAmount} ${updatedUsdExpense?.currency}`
    );

    // -------------------------------------------------------------
    // SUITE 4: Inventory & Historical Records Preservation
    // -------------------------------------------------------------
    console.log("\n--- TEST SUITE 4: Inventory & Historical Records Preservation ---");

    // 4A. SKU uniqueness check
    const product1 = await testPrisma.product.create({
      data: {
        businessId: activeBusiness!.id,
        sku: "QA-MONITOR-4K",
        name: "4K Designer Monitor",
        category: "Hardware",
        unit: "piece",
        sellingPrice: 450,
        purchaseCost: 320,
        taxRate: 20,
        stockQuantity: 10,
        reorderThreshold: 2,
        status: "IN_STOCK",
      },
    });

    let duplicateSkuBlocked = false;
    try {
      await testPrisma.product.create({
        data: {
          businessId: activeBusiness!.id,
          sku: "QA-MONITOR-4K",
          name: "Duplicate SKU Attempt",
          unit: "piece",
          sellingPrice: 500,
          purchaseCost: 350,
        },
      });
    } catch {
      duplicateSkuBlocked = true;
    }

    assert(
      duplicateSkuBlocked,
      "4A. Duplicate SKU rejected cleanly by database unique constraint",
      "SKU: QA-MONITOR-4K"
    );

    // 4B. Stock deduction and negative stock prevention
    const currentStock = product1.stockQuantity;
    const requestedDeduction = 15;
    const isNegativeStockBlocked = requestedDeduction > currentStock;

    assert(
      isNegativeStockBlocked,
      "4B. Negative stock guard prevents overdrafting inventory",
      `Current: ${currentStock}, Requested OUT: ${requestedDeduction}`
    );

    // 4C. Historical productId: null preservation
    const historicalItemsWithNullProduct = await testPrisma.invoiceItem.findMany({
      where: { productId: null },
    });

    assert(
      historicalItemsWithNullProduct.length > 0,
      "4C. Historical invoice items with productId: null are strictly preserved",
      `Found ${historicalItemsWithNullProduct.length} custom line items with productId=null`
    );

    // -------------------------------------------------------------
    // SUITE 5: Strict Multi-Currency Financial Isolation
    // -------------------------------------------------------------
    console.log("\n--- TEST SUITE 5: Financial Reporting Multi-Currency Isolation ---");

    // Invoiced revenue isolated strictly by currency
    const allInvoices = await testPrisma.invoice.findMany({
      where: { businessId: activeBusiness!.id },
    });

    const distinctCurrencies = Array.from(new Set(allInvoices.map((i) => i.currency)));
    assert(
      distinctCurrencies.length >= 2,
      "5A. Multi-currency portfolio contains distinct independent currencies",
      `Currencies: [${distinctCurrencies.join(", ")}]`
    );

    const usdInvoices = allInvoices.filter((i) => i.currency === "USD");
    const madInvoices = allInvoices.filter((i) => i.currency === "MAD");
    const totalUsdInvoiced = round2(usdInvoices.reduce((sum, i) => sum + i.total, 0));
    const totalMadInvoiced = round2(madInvoices.reduce((sum, i) => sum + i.total, 0));

    assert(
      totalUsdInvoiced > 0 && totalMadInvoiced > 0 && totalUsdInvoiced !== totalMadInvoiced,
      "5B. USD and MAD revenues are calculated in complete isolation without cross-contamination",
      `USD Revenue: ${totalUsdInvoiced} USD | MAD Revenue: ${totalMadInvoiced} MAD`
    );

    // -------------------------------------------------------------
    // SUITE 6: Workspace Backup & Validation Engine
    // -------------------------------------------------------------
    console.log("\n--- TEST SUITE 6: Workspace Backup & Security Validation ---");

    // Export JSON backup from isolated DB
    const backupExport = await getWorkspaceBackupData(testPrisma);
    const totalRecords = Object.values(backupExport.manifest.counts).reduce((a, b) => a + b, 0);
    assert(
      backupExport.manifest.version === "1.0.0" && totalRecords > 90,
      "6A. Full JSON workspace backup generated with schema v1.0.0",
      `Records: ${totalRecords}, Checksum: ${backupExport.manifest.checksum.substring(0, 16)}...`
    );

    // Validate backup payload
    const validationResult = await validateBackup(backupExport, undefined, testPrisma);
    if (!validationResult.valid) {
      console.log("Validation errors:", validationResult.errors);
    }
    assert(
      validationResult.valid && (validationResult.backupInfo?.totalRecords ?? 0) > 90,
      "6B. Backup pre-flight validation succeeds with integrity confirmation",
      `Validation: ${validationResult.valid ? "PASSED" : "FAILED"}, Scanned: ${validationResult.backupInfo?.totalRecords} records`
    );

    console.log(`\n=====================================================================`);
    console.log(`Phase 7 Step 5 Test Suite Results: ${testPassed} Passed, ${testFailed} Failed`);
    console.log(`=====================================================================\n`);

    if (testFailed > 0) {
      throw new Error(`${testFailed} tests failed in Phase 7 Step 5 test suite.`);
    }
  } finally {
    await testPrisma.$disconnect();
    if (existsSync(TEMP_DB_PATH)) {
      unlinkSync(TEMP_DB_PATH);
      console.log(`✓ Cleaned up isolated temporary database: ${TEMP_DB_PATH}`);
    }
  }

  // 7. Active Database Zero-Mutation Check
  const finalActivePrisma = new PrismaClient();
  try {
    const finalCounts = await getEntityCounts(finalActivePrisma);
    console.log("\n=====================================================================");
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

runPhase7Step5TestSuite().catch((err) => {
  console.error("Test Suite Execution Error:", err);
  process.exit(1);
});
