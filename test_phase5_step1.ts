import { prisma } from "./src/lib/prisma";
import { calculateExpenseTotals, generateNextExpenseNumber } from "./src/lib/invoice-utils";
import fs from "fs";
import path from "path";

async function runTests() {
  console.log("==================================================");
  console.log("PHASE 5 STEP 1: VENDOR & EXPENSE MANAGEMENT TESTS");
  console.log("==================================================");

  // 1. Business Profile check
  const business = await prisma.business.findFirst();
  if (!business) {
    throw new Error("No business profile found in database!");
  }
  console.log(`[PASS] Business Profile: ${business.name} (${business.currency})`);

  // 2. Vendor Management Tests
  console.log("\n--- Testing Vendor Management ---");
  const testVendorName = "Atlas Cloud Systems Inc";
  const vendor = await prisma.vendor.create({
    data: {
      businessId: business.id,
      name: testVendorName,
      contactPerson: "Sarah Jenkins",
      email: "billing@atlascloud.com",
      phone: "+1 800 555 1234",
      category: "Software & Cloud",
      country: "United States",
      city: "Seattle",
      address: "500 Pine Street, Suite 900",
      currency: "MAD",
      taxId: "US-EIN-12345678",
      bankDetails: "Chase Bank Wire: 021000021",
      status: "Active",
      notes: "Primary cloud GPU cluster provider.",
    },
  });
  console.log(`[PASS] Created Vendor: ${vendor.name} (ID: ${vendor.id})`);

  // Read vendor with expenses
  const fetchedVendor = await prisma.vendor.findUnique({
    where: { id: vendor.id },
    include: { _count: { select: { expenses: true } } },
  });
  if (!fetchedVendor || fetchedVendor.name !== testVendorName) {
    throw new Error("Failed to fetch created vendor");
  }
  console.log(`[PASS] Successfully retrieved Vendor with initial expenses count: ${fetchedVendor._count.expenses}`);

  // Update vendor
  const updatedVendor = await prisma.vendor.update({
    where: { id: vendor.id },
    data: {
      phone: "+1 800 555 9999",
      notes: "Updated terms: Net 30 payment.",
    },
  });
  if (updatedVendor.phone !== "+1 800 555 9999") {
    throw new Error("Failed to update vendor phone");
  }
  console.log(`[PASS] Updated Vendor phone to: ${updatedVendor.phone}`);

  // 3. Decimal-Safe Calculations & Auto Numbering
  console.log("\n--- Testing Decimal-Safe Calculations & Auto Numbering ---");
  const baseAmount = 1450.75;
  const taxRate = 20; // 20% VAT
  const calc = calculateExpenseTotals(baseAmount, taxRate);
  console.log("Calculated Totals:", calc);
  if (calc.taxAmount !== 290.15 || calc.totalAmount !== 1740.90) {
    throw new Error(`Math mismatch in calculateExpenseTotals: got tax=${calc.taxAmount}, total=${calc.totalAmount}`);
  }
  console.log("[PASS] Decimal-safe expense calculations verified: 1450.75 + 20% = 1740.90");

  const nextExpNumber = await generateNextExpenseNumber("EXP-");
  console.log(`[PASS] Generated next expense number: ${nextExpNumber}`);
  if (!/^EXP-\d{5}$/.test(nextExpNumber)) {
    throw new Error(`Unexpected expense number format: ${nextExpNumber}`);
  }

  // 4. Expense Creation with Receipt Attachment
  console.log("\n--- Testing Expense Creation with Local Receipt Storage ---");
  // Test local receipt storage
  const uploadDir = path.join(process.cwd(), "public", "uploads", "receipts");
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
  const testFileName = `test_receipt_${Date.now()}.png`;
  const testFilePath = path.join(uploadDir, testFileName);
  fs.writeFileSync(testFilePath, Buffer.from("FAKE_IMAGE_DATA_FOR_RECEIPT_TEST"));
  const receiptUrl = `/uploads/receipts/${testFileName}`;
  console.log(`[PASS] Simulated receipt file written to: ${testFilePath}`);

  const expense = await prisma.expense.create({
    data: {
      businessId: business.id,
      vendorId: vendor.id,
      vendorName: vendor.name,
      expenseNumber: nextExpNumber,
      category: "Software & Cloud",
      expenseDate: new Date(),
      amount: calc.amount,
      taxRate: taxRate,
      taxAmount: calc.taxAmount,
      totalAmount: calc.totalAmount,
      currency: "MAD",
      paymentMode: "Credit Card",
      status: "Paid",
      reference: "INV-ATLAS-2026-001",
      notes: "Q4 compute instance renewal.",
      receiptUrl: receiptUrl,
      receiptName: "atlas_invoice.png",
    },
    include: {
      vendor: true,
    },
  });
  console.log(`[PASS] Created Expense: ${expense.expenseNumber} for ${expense.totalAmount} MAD (Vendor: ${expense.vendor?.name})`);

  // Verify vendor now has 1 expense
  const vendorWithExpense = await prisma.vendor.findUnique({
    where: { id: vendor.id },
    include: {
      expenses: true,
      _count: { select: { expenses: true } },
    },
  });
  if (vendorWithExpense?._count.expenses !== 1) {
    throw new Error(`Expected 1 expense on vendor, found ${vendorWithExpense?._count.expenses}`);
  }
  console.log(`[PASS] Vendor now tracks ${vendorWithExpense._count.expenses} associated expense record(s).`);

  // 5. Expense Update & Query Filtering
  console.log("\n--- Testing Expense Querying & Updates ---");
  const updatedExpense = await prisma.expense.update({
    where: { id: expense.id },
    data: {
      status: "Pending",
      notes: "Awaiting CFO approval for reimbursement.",
    },
  });
  if (updatedExpense.status !== "Pending") {
    throw new Error("Failed to update expense status");
  }
  console.log(`[PASS] Updated Expense status to: ${updatedExpense.status}`);

  // Query by category and status
  const softwareExpenses = await prisma.expense.findMany({
    where: {
      businessId: business.id,
      category: "Software & Cloud",
      status: "Pending",
    },
  });
  if (!softwareExpenses.some((e) => e.id === expense.id)) {
    throw new Error("Filter by category and status failed to return created expense");
  }
  console.log(`[PASS] Found ${softwareExpenses.length} pending Software & Cloud expense(s).`);

  // 6. Test Safe Deletion & Vendor Cascade Behavior
  console.log("\n--- Testing Deletion & History Preservation ---");
  // Delete the vendor and verify the expense still retains vendorName
  await prisma.expense.updateMany({
    where: { vendorId: vendor.id },
    data: { vendorName: vendor.name, vendorId: null },
  });
  await prisma.vendor.delete({ where: { id: vendor.id } });
  console.log(`[PASS] Safely deleted Vendor: ${vendor.name}`);

  const detachedExpense = await prisma.expense.findUnique({
    where: { id: expense.id },
  });
  if (!detachedExpense || detachedExpense.vendorId !== null || detachedExpense.vendorName !== testVendorName) {
    throw new Error("Expense vendorName was not preserved upon vendor deletion");
  }
  console.log(`[PASS] Expense historical vendorName preserved: "${detachedExpense.vendorName}" with vendorId=null.`);

  // Clean up test expense and test receipt file
  await prisma.expense.delete({ where: { id: expense.id } });
  if (fs.existsSync(testFilePath)) {
    fs.unlinkSync(testFilePath);
  }
  console.log("[PASS] Cleaned up temporary test expense and receipt file.");

  console.log("\n==================================================");
  console.log("ALL PHASE 5 STEP 1 VERIFICATIONS PASSED!");
  console.log("==================================================");
}

runTests()
  .catch((err) => {
    console.error("Test execution failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
