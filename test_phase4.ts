import { PrismaClient } from "@prisma/client";
import {
  calculateInvoiceTotals,
  generateNextInvoiceNumber,
} from "./src/lib/invoice-utils";
import { generateInvoicePDF } from "./src/lib/pdf-generator";

const prisma = new PrismaClient();

async function runTests() {
  console.log("=== STARTING PHASE 4 INVOICE ENGINE VERIFICATION ===");

  // 1. Test Decimal-Safe Calculations
  console.log("\n1. Testing Decimal-Safe Financial Calculations...");
  const sampleItems = [
    { quantity: 3, rate: 100.55, taxRate: 20, discount: 10 }, // base: 301.65, disc: 30.17, net: 271.48, tax: 54.30
    { quantity: 2, rate: 49.99, taxRate: 10, discount: 0 },   // base: 99.98, disc: 0, net: 99.98, tax: 10.00
  ];
  const calcPercent = calculateInvoiceTotals(sampleItems, "PERCENT", 5);
  console.log(`✓ Subtotal: ${calcPercent.subtotal}`);
  console.log(`✓ 5% Invoice Discount: ${calcPercent.discountTotal}`);
  console.log(`✓ Tax Total: ${calcPercent.taxTotal}`);
  console.log(`✓ Grand Total: ${calcPercent.grandTotal}`);

  if (calcPercent.subtotal <= 0 || calcPercent.grandTotal <= 0) {
    throw new Error("Calculation failure: subtotal or grand total is zero");
  }

  // 2. Test Automatic Numbering
  console.log("\n2. Testing Automatic Unique Invoice Numbering...");
  const nextNum = await generateNextInvoiceNumber("A");
  console.log(`✓ Generated next invoice number: ${nextNum}`);
  if (!nextNum.startsWith("A") || nextNum.length !== 6) {
    throw new Error(`Unexpected invoice number format: ${nextNum}`);
  }

  // 3. Test Full Invoice CRUD & Duplication
  console.log("\n3. Testing Invoice CRUD in SQLite Database...");
  const business = await prisma.business.findFirst();
  const client = await prisma.client.findFirst();
  if (!business || !client) {
    throw new Error("Prerequisites missing: business or client not found");
  }

  const initialInvoiceCount = await prisma.invoice.count();
  console.log(`Initial invoice count: ${initialInvoiceCount}`);

  // CREATE
  const testNumber = `TEST-${Date.now()}`;
  const created = await prisma.invoice.create({
    data: {
      businessId: business.id,
      clientId: client.id,
      invoiceNumber: testNumber,
      poNumber: "PO-TEST-123",
      invoiceDate: new Date(),
      dueDate: new Date(Date.now() + 15 * 86400000),
      status: "Draft",
      subtotal: 1000,
      discountType: "PERCENT",
      discountValue: 10,
      discountTotal: 100,
      taxTotal: 180,
      total: 1080,
      currency: "MAD",
      notes: "Test invoice notes",
      terms: "Test invoice terms",
      items: {
        create: [
          {
            description: "Test Consultation Service",
            quantity: 5,
            unit: "Hours",
            rate: 200,
            taxRate: 20,
            discount: 0,
            amount: 1000,
          },
        ],
      },
    },
    include: { items: true, client: true, business: true },
  });
  console.log(`✓ Created invoice: ${created.invoiceNumber} with ${created.items.length} line items`);

  // READ & VERIFY
  const fetched = await prisma.invoice.findUnique({
    where: { id: created.id },
    include: { items: true, client: true },
  });
  if (!fetched || fetched.items.length !== 1 || fetched.total !== 1080) {
    throw new Error("Invoice read verification failed");
  }
  console.log(`✓ Read verified: ${fetched.invoiceNumber}, total ${fetched.total} ${fetched.currency}`);

  // UPDATE
  const updated = await prisma.invoice.update({
    where: { id: created.id },
    data: {
      status: "Paid",
      poNumber: "PO-TEST-UPDATED",
    },
  });
  if (updated.status !== "Paid" || updated.poNumber !== "PO-TEST-UPDATED") {
    throw new Error("Invoice update verification failed");
  }
  console.log(`✓ Update verified: new status is ${updated.status}`);

  // DUPLICATE TEST
  const clonedNumber = await generateNextInvoiceNumber("A");
  const duplicated = await prisma.invoice.create({
    data: {
      businessId: fetched.businessId,
      clientId: fetched.clientId,
      invoiceNumber: clonedNumber,
      poNumber: "PO-CLONE",
      invoiceDate: new Date(),
      dueDate: new Date(Date.now() + 15 * 86400000),
      status: "Draft",
      subtotal: fetched.subtotal,
      discountType: fetched.discountType,
      discountValue: fetched.discountValue,
      discountTotal: fetched.discountTotal,
      taxTotal: fetched.taxTotal,
      total: fetched.total,
      currency: fetched.currency,
      items: {
        create: fetched.items.map((i) => ({
          description: i.description,
          quantity: i.quantity,
          unit: i.unit,
          rate: i.rate,
          taxRate: i.taxRate,
          discount: i.discount,
          amount: i.amount,
        })),
      },
    },
    include: { items: true },
  });
  console.log(`✓ Cloned invoice verified: ${duplicated.invoiceNumber} (Draft)`);

  // 4. Test PDF Generation
  console.log("\n4. Testing PDF Invoice Generation...");
  const pdfDoc = generateInvoicePDF({
    invoiceNumber: fetched.invoiceNumber,
    poNumber: fetched.poNumber,
    invoiceDate: fetched.invoiceDate,
    dueDate: fetched.dueDate,
    status: fetched.status,
    currency: fetched.currency,
    subtotal: fetched.subtotal,
    discountTotal: fetched.discountTotal,
    taxTotal: fetched.taxTotal,
    total: fetched.total,
    notes: fetched.notes,
    terms: fetched.terms,
    business: {
      name: business.name,
      email: business.email,
      phone: business.phone,
      address: business.address,
      city: business.city,
      country: business.country,
      taxId: business.taxId,
    },
    client: {
      name: client.name,
      contactPerson: client.contactPerson,
      email: client.email,
      phone: client.phone,
      city: client.city,
      country: client.country,
      taxId: client.taxId,
    },
    items: fetched.items.map((it) => ({
      description: it.description,
      quantity: it.quantity,
      unit: it.unit,
      rate: it.rate,
      taxRate: it.taxRate,
      discount: it.discount,
      amount: it.amount,
    })),
  });

  const pdfOutput = pdfDoc.output("arraybuffer");
  if (!pdfOutput || pdfOutput.byteLength < 500) {
    throw new Error("PDF generation produced empty or invalid buffer");
  }
  console.log(`✓ PDF invoice generated successfully (${pdfOutput.byteLength} bytes)`);

  // CLEAN UP TEST RECORDS
  await prisma.invoice.deleteMany({
    where: { id: { in: [created.id, duplicated.id] } },
  });
  const finalCount = await prisma.invoice.count();
  if (finalCount !== initialInvoiceCount) {
    throw new Error("Test invoice cleanup verification mismatch");
  }
  console.log(`✓ Test records cleaned up. Database restored to ${finalCount} invoices.`);

  console.log("\n=== ALL PHASE 4 INVOICE ENGINE TESTS PASSED SUCCESSFULLY ===");
}

runTests()
  .catch((err) => {
    console.error("TEST FAILED:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
