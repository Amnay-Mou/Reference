import { prisma } from "./src/lib/prisma";
import { round2 } from "./src/lib/invoice-utils";
import {
  generateProfitAndLossPDF,
  generateAccountsReceivablePDF,
  generateAccountsPayablePDF,
  generateCashFlowPDF,
  generateTransactionLedgerPDF,
} from "./src/lib/financial-pdf";

async function runPhase6Step2Tests() {
  console.log("=============================================================");
  console.log("Phase 6 Step 2: Accounting & Financial Reports Verification");
  console.log("=============================================================\n");

  let business = await prisma.business.findFirst();
  if (!business) {
    business = await prisma.business.create({
      data: { name: "Amnay all", plan: "Basic Plan", currency: "MAD" },
    });
  }

  const initialCounts = {
    clients: await prisma.client.count(),
    vendors: await prisma.vendor.count(),
    invoices: await prisma.invoice.count(),
    expenses: await prisma.expense.count(),
    paymentReceipts: await prisma.paymentReceipt.count(),
    payoutReceipts: await prisma.payoutReceipt.count(),
  };
  console.log("Initial database entity counts:", initialCounts);

  let testClient: any = null;
  let testVendor: any = null;
  let testInvoice: any = null;
  let testPayment: any = null;
  let testExpense: any = null;
  let testPayout: any = null;

  try {
    // 1. Create Test Client & Vendor
    console.log("\n--- 1. Setting up Test Entities ---");
    testClient = await prisma.client.create({
      data: {
        businessId: business.id,
        name: "Test Client ACME Corp",
        email: "billing@acme-corp.test",
        phone: "+212 600000001",
        currency: "MAD",
      },
    });
    console.log("✓ Created Test Client:", testClient.id, testClient.name);

    testVendor = await prisma.vendor.create({
      data: {
        businessId: business.id,
        name: "Test Cloud Hosting SARL",
        email: "support@cloud-sarl.test",
        category: "Infrastructure",
      },
    });
    console.log("✓ Created Test Vendor:", testVendor.id, testVendor.name);

    // 2. Create Test Invoice (Total: 1200 MAD, Due in 15 days)
    console.log("\n--- 2. Creating Invoice with Tax & Discount ---");
    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 15);

    testInvoice = await prisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: testClient.id,
        invoiceNumber: "INV-TEST-AR-001",
        invoiceDate: new Date(),
        dueDate,
        subtotal: 1000.0,
        discountTotal: 0.0,
        taxTotal: 200.0, // 20% VAT
        total: 1200.0,
        paidAmount: 0.0,
        status: "Sent",
        items: {
          create: [
            { description: "Cloud Consulting Services", quantity: 1, rate: 1000, taxRate: 20, amount: 1000 },
          ],
        },
      },
    });
    console.log("✓ Created Test Invoice:", testInvoice.invoiceNumber, `Total: ${testInvoice.total} MAD`);

    // 3. Create Partial Payment Receipt (500 MAD)
    console.log("\n--- 3. Recording Partial Payment Receipt (Handling Partial Payments) ---");
    testPayment = await prisma.paymentReceipt.create({
      data: {
        businessId: business.id,
        clientId: testClient.id,
        invoiceId: testInvoice.id,
        receiptNumber: "PR-TEST-001",
        paymentDate: new Date(),
        amount: 500.0,
        paymentMethod: "Bank Transfer",
        reference: "TX-PR-500",
      },
    });

    // Update linked Invoice status and paidAmount
    testInvoice = await prisma.invoice.update({
      where: { id: testInvoice.id },
      data: {
        paidAmount: 500.0,
        status: "Partially Paid",
      },
    });
    console.log(
      "✓ Recorded Partial Payment:",
      testPayment.receiptNumber,
      `Amount: ${testPayment.amount} MAD`
    );
    console.log(
      "✓ Updated Invoice Balance Due:",
      round2(testInvoice.total - testInvoice.paidAmount),
      "MAD, Status:",
      testInvoice.status
    );

    if (round2(testInvoice.total - testInvoice.paidAmount) !== 700.0) {
      throw new Error(`Expected balanceDue 700.00, got ${testInvoice.total - testInvoice.paidAmount}`);
    }

    // 4. Create Test Expense (Total: 400 MAD)
    console.log("\n--- 4. Recording Vendor Expense ---");
    testExpense = await prisma.expense.create({
      data: {
        businessId: business.id,
        vendorId: testVendor.id,
        expenseNumber: "EXP-TEST-AP-001",
        expenseDate: new Date(),
        category: "Infrastructure",
        amount: 333.33,
        taxRate: 20,
        taxAmount: 66.67,
        totalAmount: 400.0,
        paidAmount: 0.0,
        status: "Pending",
        paymentMode: "Bank Transfer",
      },
    });
    console.log("✓ Created Test Expense:", testExpense.expenseNumber, `Total: ${testExpense.totalAmount} MAD`);

    // 5. Create Partial Payout Receipt (150 MAD)
    console.log("\n--- 5. Recording Partial Payout Receipt ---");
    testPayout = await prisma.payoutReceipt.create({
      data: {
        businessId: business.id,
        vendorId: testVendor.id,
        expenseId: testExpense.id,
        receiptNumber: "PO-TEST-001",
        paymentDate: new Date(),
        amount: 150.0,
        paymentMethod: "Bank Transfer",
        reference: "TX-PO-150",
      },
    });

    testExpense = await prisma.expense.update({
      where: { id: testExpense.id },
      data: {
        paidAmount: 150.0,
        status: "Pending",
      },
    });
    console.log("✓ Recorded Partial Payout:", testPayout.receiptNumber, `Amount: ${testPayout.amount} MAD`);
    console.log(
      "✓ Updated Expense Balance Due:",
      round2(testExpense.totalAmount - testExpense.paidAmount),
      "MAD"
    );

    if (round2(testExpense.totalAmount - testExpense.paidAmount) !== 250.0) {
      throw new Error(`Expected AP balanceDue 250.00, got ${testExpense.totalAmount - testExpense.paidAmount}`);
    }

    // 6. Test Accounting Calculations (Accrual vs. Cash Basis & Double-Counting Prevention)
    console.log("\n--- 6. Verifying Financial Calculations ---");
    // Fetch all for current business to verify math
    const allInvoices = await prisma.invoice.findMany({
      where: { businessId: business.id, status: { not: "Cancelled" } },
    });
    const allPayments = await prisma.paymentReceipt.findMany({
      where: { businessId: business.id },
    });
    const allExpenses = await prisma.expense.findMany({
      where: { businessId: business.id },
    });
    const allPayouts = await prisma.payoutReceipt.findMany({
      where: { businessId: business.id },
    });

    const invoicedRev = round2(allInvoices.reduce((s, i) => s + i.total, 0));
    const cashCollected = round2(allPayments.reduce((s, p) => s + p.amount, 0));
    const recordedExp = round2(allExpenses.reduce((s, e) => s + (e.totalAmount || e.amount), 0));
    const cashDisbursed = round2(allPayouts.reduce((s, p) => s + p.amount, 0));
    const totalAR = round2(allInvoices.reduce((s, i) => s + Math.max(0, i.total - (i.paidAmount || 0)), 0));
    const totalAP = round2(allExpenses.reduce((s, e) => s + Math.max(0, (e.totalAmount || e.amount) - (e.paidAmount || 0)), 0));

    const netProfitAccrual = round2(invoicedRev - recordedExp);
    const netCashFlow = round2(cashCollected - cashDisbursed);

    console.log(`• Invoiced Revenue (Accrual): ${invoicedRev} MAD`);
    console.log(`• Cash Collected (Cash): ${cashCollected} MAD`);
    console.log(`• Recorded Expenses (Accrual): ${recordedExp} MAD`);
    console.log(`• Cash Disbursed (Cash): ${cashDisbursed} MAD`);
    console.log(`• Accounts Receivable (AR): ${totalAR} MAD`);
    console.log(`• Accounts Payable (AP): ${totalAP} MAD`);
    console.log(`• Net Profit (Accrual): ${netProfitAccrual} MAD`);
    console.log(`• Net Cash Flow: ${netCashFlow} MAD`);

    // Verify invariants
    if (totalAR < 700.0) {
      throw new Error(`Total AR must include at least test invoice balance (700 MAD), got ${totalAR}`);
    }
    if (totalAP < 250.0) {
      throw new Error(`Total AP must include at least test expense balance (250 MAD), got ${totalAP}`);
    }

    // 7. Test PDF Generator Routines
    console.log("\n--- 7. Testing Vector PDF Generation Functions ---");

    const sampleBusiness = {
      name: business.name,
      currency: "MAD",
      address: "123 Tech Boulevard",
      city: "Casablanca",
      country: "Morocco",
      taxId: "ICE-987654321",
    };

    // 7a. Profit and Loss PDF
    const plDoc = generateProfitAndLossPDF({
      business: sampleBusiness,
      periodLabel: "Fiscal Year 2026",
      basis: "Accrual Basis",
      generatedAt: new Date().toLocaleString(),
      currency: "MAD",
      income: {
        grossRevenue: 1000,
        discounts: 0,
        taxesCollected: 200,
        netRevenue: 1000,
      },
      expensesByCategory: [{ category: "Infrastructure", amount: 400, percentage: 100 }],
      totalExpenses: 400,
      netProfit: 800,
      profitMarginPercent: 66.7,
    });
    if (!plDoc || typeof plDoc.output !== "function") {
      throw new Error("Profit and Loss PDF generation failed");
    }
    console.log("✓ Profit & Loss PDF generated successfully (pages:", plDoc.internal.pages.length - 1, ")");

    // 7b. Accounts Receivable PDF
    const arDoc = generateAccountsReceivablePDF({
      business: sampleBusiness,
      periodLabel: "All Time",
      generatedAt: new Date().toLocaleString(),
      currency: "MAD",
      agingSummary: {
        current: 700,
        days1to30: 0,
        days31to60: 0,
        days61to90: 0,
        days90Plus: 0,
        totalReceivables: 700,
      },
      invoices: [
        {
          invoiceNumber: testInvoice.invoiceNumber,
          clientName: testClient.name,
          invoiceDate: testInvoice.invoiceDate.toISOString(),
          dueDate: testInvoice.dueDate.toISOString(),
          total: testInvoice.total,
          paidAmount: testInvoice.paidAmount,
          balanceDue: 700,
          daysOverdue: 0,
          status: testInvoice.status,
        },
      ],
    });
    if (!arDoc || typeof arDoc.output !== "function") {
      throw new Error("Accounts Receivable PDF generation failed");
    }
    console.log("✓ Accounts Receivable PDF generated successfully (pages:", arDoc.internal.pages.length - 1, ")");

    // 7c. Accounts Payable PDF
    const apDoc = generateAccountsPayablePDF({
      business: sampleBusiness,
      periodLabel: "All Time",
      generatedAt: new Date().toLocaleString(),
      currency: "MAD",
      totalPayable: 250,
      totalPaid: 150,
      expenses: [
        {
          expenseNumber: testExpense.expenseNumber,
          vendorName: testVendor.name,
          category: testExpense.category,
          expenseDate: testExpense.expenseDate.toISOString(),
          totalAmount: testExpense.totalAmount,
          paidAmount: testExpense.paidAmount,
          balanceDue: 250,
          status: testExpense.status,
        },
      ],
    });
    if (!apDoc || typeof apDoc.output !== "function") {
      throw new Error("Accounts Payable PDF generation failed");
    }
    console.log("✓ Accounts Payable PDF generated successfully (pages:", apDoc.internal.pages.length - 1, ")");

    // 7d. Cash Flow PDF
    const cfDoc = generateCashFlowPDF({
      business: sampleBusiness,
      periodLabel: "All Time",
      generatedAt: new Date().toLocaleString(),
      currency: "MAD",
      totalInflows: 500,
      totalOutflows: 150,
      netCashFlow: 350,
      inflowsByMethod: [{ method: "Bank Transfer", amount: 500 }],
      outflowsByMethod: [{ method: "Bank Transfer", amount: 150 }],
      transactions: [
        {
          date: new Date().toISOString(),
          type: "INFLOW",
          reference: "PR-TEST-001",
          contact: "Test Client ACME Corp",
          method: "Bank Transfer",
          amount: 500,
        },
        {
          date: new Date().toISOString(),
          type: "OUTFLOW",
          reference: "PO-TEST-001",
          contact: "Test Cloud Hosting SARL",
          method: "Bank Transfer",
          amount: 150,
        },
      ],
    });
    if (!cfDoc || typeof cfDoc.output !== "function") {
      throw new Error("Cash Flow PDF generation failed");
    }
    console.log("✓ Cash Flow PDF generated successfully (pages:", cfDoc.internal.pages.length - 1, ")");

    // 7e. Transaction Ledger PDF
    const ledgerDoc = generateTransactionLedgerPDF({
      business: sampleBusiness,
      periodLabel: "All Time",
      generatedAt: new Date().toLocaleString(),
      currency: "MAD",
      totalDebits: 1700,
      totalCredits: 550,
      entries: [
        {
          date: new Date().toISOString(),
          docType: "INVOICE",
          reference: "INV-TEST-AR-001",
          contact: "Test Client ACME Corp",
          description: "Invoice issued: INV-TEST-AR-001",
          amount: 1200,
          direction: "DEBIT",
          status: "Partially Paid",
        },
        {
          date: new Date().toISOString(),
          docType: "PAYMENT_RECEIPT",
          reference: "PR-TEST-001",
          contact: "Test Client ACME Corp",
          description: "Payment received via Bank Transfer",
          amount: 500,
          direction: "DEBIT",
          status: "Completed",
        },
      ],
    });
    if (!ledgerDoc || typeof ledgerDoc.output !== "function") {
      throw new Error("Transaction Ledger PDF generation failed");
    }
    console.log("✓ Transaction Ledger PDF generated successfully (pages:", ledgerDoc.internal.pages.length - 1, ")");

    console.log("\n=============================================================");
    console.log(">>> ALL FINANCIAL MODULE VERIFICATION TESTS PASSED SUCCESSFULLY! <<<");
    console.log("=============================================================\n");
  } finally {
    // 8. Clean up test records
    console.log("--- Cleaning up test records ---");
    if (testPayout?.id) await prisma.payoutReceipt.delete({ where: { id: testPayout.id } });
    if (testPayment?.id) await prisma.paymentReceipt.delete({ where: { id: testPayment.id } });
    if (testExpense?.id) await prisma.expense.delete({ where: { id: testExpense.id } });
    if (testInvoice?.id) await prisma.invoice.delete({ where: { id: testInvoice.id } });
    if (testVendor?.id) await prisma.vendor.delete({ where: { id: testVendor.id } });
    if (testClient?.id) await prisma.client.delete({ where: { id: testClient.id } });

    const finalCounts = {
      clients: await prisma.client.count(),
      vendors: await prisma.vendor.count(),
      invoices: await prisma.invoice.count(),
      expenses: await prisma.expense.count(),
      paymentReceipts: await prisma.paymentReceipt.count(),
      payoutReceipts: await prisma.payoutReceipt.count(),
    };
    console.log("Final database entity counts (clean state):", finalCounts);
  }
}

runPhase6Step2Tests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Test failed:", err);
    process.exit(1);
  });
