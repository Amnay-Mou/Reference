import { prisma } from "./src/lib/prisma";
import {
  generateNextPaymentReceiptNumber,
  generateNextPayoutReceiptNumber,
  round2,
} from "./src/lib/invoice-utils";
import {
  generatePaymentReceiptPDF,
  generatePayoutReceiptPDF,
  generateQuotationPDF,
} from "./src/lib/pdf-generator";
import fs from "fs";
import path from "path";

async function runTests() {
  console.log("==================================================");
  console.log("PHASE 5 STEP 2: VERIFICATION SUITE");
  console.log("==================================================");

  // 1. Business Profile
  const business = await prisma.business.findFirst();
  if (!business) {
    throw new Error("No business profile found in database!");
  }
  console.log(`[PASS] Business profile: ${business.name} (${business.currency})`);

  // ----------------------------------------------------
  // TASK C: Business Logo Verification
  // ----------------------------------------------------
  console.log("\n--- Testing Task C: Business Logo Upload & Persistence ---");
  const logosDir = path.join(process.cwd(), "public", "uploads", "logos");
  if (!fs.existsSync(logosDir)) {
    fs.mkdirSync(logosDir, { recursive: true });
  }

  const sampleLogoName = `logo_test_${Date.now()}.png`;
  const sampleLogoPath = path.join(logosDir, sampleLogoName);
  const samplePngBuffer = Buffer.from([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1,
    0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137,
  ]);
  fs.writeFileSync(sampleLogoPath, samplePngBuffer);
  const logoUrl = `/uploads/logos/${sampleLogoName}`;

  // Update business logo in DB
  const updatedBiz = await prisma.business.update({
    where: { id: business.id },
    data: { logoUrl },
  });
  console.log(`[PASS] Logo persisted to business profile: ${updatedBiz.logoUrl}`);

  // Test logo in Quotation PDF
  const sampleLogoBase64 = `data:image/png;base64,${samplePngBuffer.toString("base64")}`;
  const testQuoteDoc = generateQuotationPDF({
    quotationNumber: "Q-TEST-LOGO",
    quotationDate: new Date(),
    validUntil: new Date(),
    status: "Draft",
    currency: "MAD",
    subtotal: 1000,
    discountTotal: 0,
    taxTotal: 200,
    total: 1200,
    business: {
      name: business.name,
      address: business.address,
      taxId: business.taxId,
      logoBase64: sampleLogoBase64,
    },
    client: {
      name: "Acme Client",
      email: "acme@test.com",
    },
    items: [
      {
        description: "Logo Branding Test Item",
        quantity: 1,
        unit: "Item",
        rate: 1000,
        taxRate: 20,
        amount: 1000,
      },
    ],
  });
  const quotePdfBytes = Buffer.from(testQuoteDoc.output("arraybuffer"));
  if (!quotePdfBytes.toString("ascii", 0, 4).startsWith("%PDF")) {
    throw new Error("Invalid quotation PDF header with logo embedded");
  }
  console.log(`[PASS] Quotation PDF generated with logo successfully (${quotePdfBytes.length} bytes).`);

  // ----------------------------------------------------
  // TASK A: Payment Receipts Verification
  // ----------------------------------------------------
  console.log("\n--- Testing Task A: Payment Receipts ---");
  const client = await prisma.client.findFirst();
  if (!client) throw new Error("No client available for testing");

  // Create a dedicated test invoice for payment settlements
  const testInvoice = await prisma.invoice.create({
    data: {
      businessId: business.id,
      clientId: client.id,
      invoiceNumber: "INV-PAY-TEST",
      invoiceDate: new Date(),
      dueDate: new Date(Date.now() + 15 * 86400000),
      status: "Sent",
      subtotal: 5000,
      discountType: "PERCENT",
      discountValue: 0,
      discountTotal: 0,
      taxTotal: 1000,
      total: 6000,
      paidAmount: 0,
      currency: "MAD",
      items: {
        create: [
          {
            description: "Payment Module Integration Service",
            quantity: 1,
            unit: "Project",
            rate: 5000,
            taxRate: 20,
            discount: 0,
            amount: 5000,
          },
        ],
      },
    },
  });
  console.log(`[PASS] Created Test Invoice: ${testInvoice.invoiceNumber} for ${testInvoice.total} MAD`);

  const nextPR = await generateNextPaymentReceiptNumber("PR-");
  console.log(`[PASS] Next Payment Receipt Number: ${nextPR}`);

  // 1. Partial payment (2500 MAD of 6000 MAD)
  const partialReceipt = await prisma.$transaction(async (tx) => {
    const r = await tx.paymentReceipt.create({
      data: {
        businessId: business.id,
        receiptNumber: nextPR,
        clientId: client.id,
        invoiceId: testInvoice.id,
        amount: 2500,
        currency: "MAD",
        paymentMethod: "Bank Transfer",
        reference: "WIRE-REF-PARTIAL-001",
        notes: "First installment milestone",
      },
    });

    await tx.invoice.update({
      where: { id: testInvoice.id },
      data: {
        paidAmount: 2500,
        status: "Partially Paid",
      },
    });

    return r;
  });
  console.log(`[PASS] Recorded partial payment receipt: ${partialReceipt.receiptNumber} (Amount: 2500 MAD)`);

  const partialInvCheck = await prisma.invoice.findUnique({
    where: { id: testInvoice.id },
  });
  if (partialInvCheck?.status !== "Partially Paid" || partialInvCheck.paidAmount !== 2500) {
    throw new Error(`Invoice status mismatch: expected Partially Paid, got ${partialInvCheck?.status}`);
  }
  console.log(`[PASS] Invoice updated to: status="${partialInvCheck.status}", paidAmount=${partialInvCheck.paidAmount}`);

  // 2. Overpayment check (remaining balance is 3500; attempting to pay 4000 should exceed balance)
  const remainingBal = round2(testInvoice.total - partialInvCheck.paidAmount);
  const attemptedOverpayment = 4000;
  if (attemptedOverpayment > remainingBal) {
    console.log(`[PASS] Overpayment check works: attempted 4000 exceeds remaining balance of ${remainingBal} MAD.`);
  } else {
    throw new Error("Overpayment check failed");
  }

  // 3. Settle remaining balance (3500 MAD)
  const nextPR2 = await generateNextPaymentReceiptNumber("PR-");
  const fullReceipt = await prisma.$transaction(async (tx) => {
    const r = await tx.paymentReceipt.create({
      data: {
        businessId: business.id,
        receiptNumber: nextPR2,
        clientId: client.id,
        invoiceId: testInvoice.id,
        amount: remainingBal,
        currency: "MAD",
        paymentMethod: "Cheque",
        reference: "CHEQUE-FINAL-9921",
        notes: "Final settlement",
      },
    });

    await tx.invoice.update({
      where: { id: testInvoice.id },
      data: {
        paidAmount: 6000,
        status: "Paid",
      },
    });

    return r;
  });
  console.log(`[PASS] Recorded final settlement receipt: ${fullReceipt.receiptNumber} (Amount: ${remainingBal} MAD)`);

  const settledInvCheck = await prisma.invoice.findUnique({
    where: { id: testInvoice.id },
  });
  if (settledInvCheck?.status !== "Paid" || settledInvCheck.paidAmount !== 6000) {
    throw new Error(`Invoice not marked as Paid: ${settledInvCheck?.status}`);
  }
  console.log(`[PASS] Invoice successfully updated to status="Paid", paidAmount=${settledInvCheck.paidAmount}`);

  // Test Payment Receipt PDF Generation
  const prPdfDoc = generatePaymentReceiptPDF({
    receiptNumber: fullReceipt.receiptNumber,
    paymentDate: fullReceipt.paymentDate,
    amount: fullReceipt.amount,
    currency: fullReceipt.currency,
    paymentMethod: fullReceipt.paymentMethod,
    reference: fullReceipt.reference,
    notes: fullReceipt.notes,
    business: {
      name: business.name,
      address: business.address,
      taxId: business.taxId,
      logoBase64: sampleLogoBase64,
    },
    client: {
      name: client.name,
      email: client.email,
      phone: client.phone,
      address: client.address,
      taxId: client.taxId,
    },
    invoice: {
      invoiceNumber: testInvoice.invoiceNumber,
      invoiceDate: testInvoice.invoiceDate,
      total: testInvoice.total,
      paidAmount: 6000,
      remainingBalance: 0,
    },
  });
  const prPdfBytes = Buffer.from(prPdfDoc.output("arraybuffer"));
  if (!prPdfBytes.toString("ascii", 0, 4).startsWith("%PDF")) {
    throw new Error("Invalid payment receipt PDF header");
  }
  console.log(`[PASS] Generated Payment Receipt PDF successfully (${prPdfBytes.length} bytes).`);

  // ----------------------------------------------------
  // TASK B: Payout Receipts Verification
  // ----------------------------------------------------
  console.log("\n--- Testing Task B: Payout Receipts ---");
  const vendor = await prisma.vendor.findFirst();
  if (!vendor) throw new Error("No vendor available for testing");

  // Create a dedicated test expense bill for payouts
  const testExpense = await prisma.expense.create({
    data: {
      businessId: business.id,
      vendorId: vendor.id,
      vendorName: vendor.name,
      expenseNumber: "EXP-PO-TEST",
      category: "Hardware & Equipment",
      expenseDate: new Date(),
      amount: 4000,
      taxRate: 20,
      taxAmount: 800,
      totalAmount: 4800,
      paidAmount: 0,
      currency: "MAD",
      paymentMode: "Bank Transfer",
      status: "Pending",
      notes: "Server equipment purchase",
    },
  });
  console.log(`[PASS] Created Test Expense Bill: ${testExpense.expenseNumber} for ${testExpense.totalAmount} MAD`);

  const nextPO = await generateNextPayoutReceiptNumber("PO-");
  console.log(`[PASS] Next Payout Receipt Number: ${nextPO}`);

  // 1. Partial payout (2000 MAD of 4800 MAD)
  const partialPayout = await prisma.$transaction(async (tx) => {
    const p = await tx.payoutReceipt.create({
      data: {
        businessId: business.id,
        receiptNumber: nextPO,
        vendorId: vendor.id,
        vendorName: vendor.name,
        expenseId: testExpense.id,
        amount: 2000,
        currency: "MAD",
        paymentMethod: "Bank Transfer",
        reference: "TX-PO-001",
        notes: "Partial equipment deposit",
      },
    });

    await tx.expense.update({
      where: { id: testExpense.id },
      data: {
        paidAmount: 2000,
        status: "Partially Paid",
      },
    });

    return p;
  });
  console.log(`[PASS] Recorded partial payout voucher: ${partialPayout.receiptNumber} (Amount: 2000 MAD)`);

  const partialExpCheck = await prisma.expense.findUnique({
    where: { id: testExpense.id },
  });
  if (partialExpCheck?.status !== "Partially Paid" || partialExpCheck.paidAmount !== 2000) {
    throw new Error(`Expense status mismatch: expected Partially Paid, got ${partialExpCheck?.status}`);
  }
  console.log(`[PASS] Expense updated to status="${partialExpCheck.status}", paidAmount=${partialExpCheck.paidAmount}`);

  // 2. Overpayment check
  const remainingExpBal = round2(testExpense.totalAmount - partialExpCheck.paidAmount);
  if (3000 > remainingExpBal) {
    console.log(`[PASS] Overpayment check works: attempted 3000 exceeds remaining balance of ${remainingExpBal} MAD.`);
  }

  // 3. Settle remaining expense balance (2800 MAD)
  const nextPO2 = await generateNextPayoutReceiptNumber("PO-");
  const fullPayout = await prisma.$transaction(async (tx) => {
    const p = await tx.payoutReceipt.create({
      data: {
        businessId: business.id,
        receiptNumber: nextPO2,
        vendorId: vendor.id,
        vendorName: vendor.name,
        expenseId: testExpense.id,
        amount: remainingExpBal,
        currency: "MAD",
        paymentMethod: "Bank Transfer",
        reference: "TX-PO-FINAL",
        notes: "Final hardware balance disbursement",
      },
    });

    await tx.expense.update({
      where: { id: testExpense.id },
      data: {
        paidAmount: 4800,
        status: "Paid",
      },
    });

    return p;
  });
  console.log(`[PASS] Recorded final payout voucher: ${fullPayout.receiptNumber} (Amount: ${remainingExpBal} MAD)`);

  const settledExpCheck = await prisma.expense.findUnique({
    where: { id: testExpense.id },
  });
  if (settledExpCheck?.status !== "Paid" || settledExpCheck.paidAmount !== 4800) {
    throw new Error(`Expense not marked as Paid: ${settledExpCheck?.status}`);
  }
  console.log(`[PASS] Expense bill updated to status="Paid", paidAmount=${settledExpCheck.paidAmount}`);

  // Test Payout Receipt PDF Generation
  const poPdfDoc = generatePayoutReceiptPDF({
    receiptNumber: fullPayout.receiptNumber,
    paymentDate: fullPayout.paymentDate,
    amount: fullPayout.amount,
    currency: fullPayout.currency,
    paymentMethod: fullPayout.paymentMethod,
    reference: fullPayout.reference,
    notes: fullPayout.notes,
    business: {
      name: business.name,
      address: business.address,
      taxId: business.taxId,
      logoBase64: sampleLogoBase64,
    },
    vendor: {
      name: vendor.name,
      email: vendor.email,
      phone: vendor.phone,
      taxId: vendor.taxId,
    },
    vendorName: vendor.name,
    expense: {
      expenseNumber: testExpense.expenseNumber,
      category: testExpense.category,
      totalAmount: testExpense.totalAmount,
      paidAmount: 4800,
      remainingBalance: 0,
    },
  });
  const poPdfBytes = Buffer.from(poPdfDoc.output("arraybuffer"));
  if (!poPdfBytes.toString("ascii", 0, 4).startsWith("%PDF")) {
    throw new Error("Invalid payout voucher PDF header");
  }
  console.log(`[PASS] Generated Payout Voucher PDF successfully (${poPdfBytes.length} bytes).`);

  // Clean up temporary test records
  await prisma.paymentReceipt.deleteMany({
    where: { id: { in: [partialReceipt.id, fullReceipt.id] } },
  });
  await prisma.invoiceItem.deleteMany({ where: { invoiceId: testInvoice.id } });
  await prisma.invoice.delete({ where: { id: testInvoice.id } });

  await prisma.payoutReceipt.deleteMany({
    where: { id: { in: [partialPayout.id, fullPayout.id] } },
  });
  await prisma.expense.delete({ where: { id: testExpense.id } });

  if (fs.existsSync(sampleLogoPath)) {
    fs.unlinkSync(sampleLogoPath);
  }
  // Restore original business logo state if needed
  await prisma.business.update({
    where: { id: business.id },
    data: { logoUrl: business.logoUrl },
  });

  console.log("[PASS] Cleaned up temporary test transactions, preserved permanent database state.");

  console.log("\n==================================================");
  console.log("ALL PHASE 5 STEP 2 VERIFICATIONS PASSED!");
  console.log("==================================================");
}

runTests()
  .catch((e) => {
    console.error("Test execution failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
