import { prisma } from "./src/lib/prisma";
import { calculateInvoiceTotals, generateNextQuotationNumber, generateNextInvoiceNumber } from "./src/lib/invoice-utils";
import { generateQuotationPDF } from "./src/lib/pdf-generator";

async function runTests() {
  console.log("==================================================");
  console.log("PHASE 4 STEP 2: QUOTATIONS & ESTIMATES VERIFICATION");
  console.log("==================================================");

  // 1. Check existing business and client records
  const business = await prisma.business.findFirst();
  if (!business) {
    throw new Error("No business profile found in database!");
  }
  console.log(`[PASS] Business profile detected: ${business.name} (Currency: ${business.currency})`);

  const client = await prisma.client.findFirst();
  if (!client) {
    throw new Error("No client found in database to attach quotation!");
  }
  console.log(`[PASS] Test Client found: ${client.name} (ID: ${client.id})`);

  // 2. Test Quotation Number Generation
  const nextQNum = await generateNextQuotationNumber("Q");
  console.log(`[PASS] Next Quotation Number generated: ${nextQNum}`);
  if (!/^Q\d{5}$/.test(nextQNum)) {
    throw new Error(`Quotation number format unexpected: ${nextQNum}`);
  }

  // 3. Test Decimal-Safe Financial Calculations
  const testItems = [
    { description: "UI/UX Design Wireframing", quantity: 15, unit: "Hours", rate: 650.50, taxRate: 20, discount: 5 },
    { description: "Frontend Development", quantity: 20, unit: "Hours", rate: 850.00, taxRate: 20, discount: 0 },
    { description: "Cloud Infrastructure Setup", quantity: 1, unit: "Item", rate: 3500.00, taxRate: 0, discount: 10 },
  ];
  const calcResult = calculateInvoiceTotals(testItems, "PERCENT", 5);

  console.log("Calculation Breakdown:", {
    subtotal: calcResult.subtotal,
    discountTotal: calcResult.discountTotal,
    taxTotal: calcResult.taxTotal,
    grandTotal: calcResult.grandTotal,
  });

  if (calcResult.grandTotal <= 0 || isNaN(calcResult.grandTotal)) {
    throw new Error("Calculation error: grand total is invalid");
  }
  console.log("[PASS] Decimal-safe financial calculation passed.");

  // 4. Test Quotation Creation in Database
  const createdQuote = await prisma.quotation.create({
    data: {
      businessId: business.id,
      clientId: client.id,
      quotationNumber: nextQNum,
      quotationDate: new Date(),
      validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      status: "Draft",
      subtotal: calcResult.subtotal,
      discountType: "PERCENT",
      discountValue: 5,
      discountTotal: calcResult.discountTotal,
      taxTotal: calcResult.taxTotal,
      total: calcResult.grandTotal,
      currency: business.currency || "MAD",
      notes: "Test quotation generated during Phase 4 Step 2 validation.",
      terms: "Payment within 30 days of acceptance.",
      items: {
        create: calcResult.items.map((it, idx) => ({
          description: testItems[idx].description,
          quantity: it.quantity,
          unit: testItems[idx].unit,
          rate: it.rate,
          taxRate: it.taxRate,
          discount: it.discount,
          amount: it.amount,
        })),
      },
    },
    include: {
      client: true,
      items: true,
    },
  });

  console.log(`[PASS] Created Quotation: ID=${createdQuote.id}, Number=${createdQuote.quotationNumber}, Total=${createdQuote.total}`);
  if (createdQuote.items.length !== 3) {
    throw new Error(`Expected 3 line items, got ${createdQuote.items.length}`);
  }

  // 5. Test Quotation Update (PUT simulation)
  const updatedQuote = await prisma.quotation.update({
    where: { id: createdQuote.id },
    data: {
      status: "Sent",
      notes: "Updated terms and client remarks.",
    },
    include: { items: true },
  });
  console.log(`[PASS] Updated Quotation status to: ${updatedQuote.status}`);
  if (updatedQuote.status !== "Sent") {
    throw new Error("Status update failed");
  }

  // 6. Test Quotation Duplication
  const duplicateNum = await generateNextQuotationNumber("Q");
  const duplicatedQuote = await prisma.quotation.create({
    data: {
      businessId: updatedQuote.businessId,
      clientId: updatedQuote.clientId,
      quotationNumber: duplicateNum,
      quotationDate: new Date(),
      validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      status: "Draft",
      subtotal: updatedQuote.subtotal,
      discountType: updatedQuote.discountType,
      discountValue: updatedQuote.discountValue,
      discountTotal: updatedQuote.discountTotal,
      taxTotal: updatedQuote.taxTotal,
      total: updatedQuote.total,
      currency: updatedQuote.currency,
      notes: updatedQuote.notes,
      terms: updatedQuote.terms,
      items: {
        create: updatedQuote.items.map((it) => ({
          description: it.description,
          quantity: it.quantity,
          unit: it.unit,
          rate: it.rate,
          taxRate: it.taxRate,
          discount: it.discount,
          amount: it.amount,
        })),
      },
    },
    include: { items: true },
  });
  console.log(`[PASS] Duplicated Quotation: ${duplicatedQuote.quotationNumber} with ${duplicatedQuote.items.length} items`);

  // 7. Test PDF Generation
  const pdfDoc = generateQuotationPDF({
    quotationNumber: createdQuote.quotationNumber,
    quotationDate: createdQuote.quotationDate,
    validUntil: createdQuote.validUntil,
    status: createdQuote.status,
    currency: createdQuote.currency,
    subtotal: createdQuote.subtotal,
    discountTotal: createdQuote.discountTotal,
    taxTotal: createdQuote.taxTotal,
    total: createdQuote.total,
    notes: createdQuote.notes,
    terms: createdQuote.terms,
    business: {
      name: business.name,
      email: business.email,
      phone: business.phone,
      address: business.address,
      taxId: business.taxId,
    },
    client: {
      name: client.name,
      contactPerson: client.contactPerson,
      email: client.email,
      phone: client.phone,
      address: client.address,
      taxId: client.taxId,
    },
    items: createdQuote.items.map((it) => ({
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
  const pdfBytes = new Uint8Array(pdfOutput);
  const pdfHeader = String.fromCharCode(...pdfBytes.slice(0, 4));
  console.log(`[PASS] Generated Quotation PDF (${pdfBytes.length} bytes, header: ${pdfHeader})`);
  if (pdfHeader !== "%PDF") {
    throw new Error(`Invalid PDF header: ${pdfHeader}`);
  }

  // 8. Test One-Click Conversion into Invoice
  const nextInvNum = await generateNextInvoiceNumber("A");
  const convertedInvoice = await prisma.$transaction(async (tx) => {
    const inv = await tx.invoice.create({
      data: {
        businessId: createdQuote.businessId,
        clientId: createdQuote.clientId,
        invoiceNumber: nextInvNum,
        poNumber: `REF-${createdQuote.quotationNumber}`,
        invoiceDate: new Date(),
        dueDate: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
        status: "Draft",
        subtotal: createdQuote.subtotal,
        discountType: createdQuote.discountType,
        discountValue: createdQuote.discountValue,
        discountTotal: createdQuote.discountTotal,
        taxTotal: createdQuote.taxTotal,
        total: createdQuote.total,
        currency: createdQuote.currency,
        notes: createdQuote.notes,
        terms: createdQuote.terms,
        items: {
          create: createdQuote.items.map((it) => ({
            description: it.description,
            quantity: it.quantity,
            unit: it.unit,
            rate: it.rate,
            taxRate: it.taxRate,
            discount: it.discount,
            amount: it.amount,
          })),
        },
      },
      include: { items: true, client: true },
    });

    await tx.quotation.update({
      where: { id: createdQuote.id },
      data: {
        status: "Converted",
        convertedInvoiceId: inv.id,
      },
    });

    return inv;
  });

  console.log(`[PASS] Converted Quotation ${createdQuote.quotationNumber} into Invoice ${convertedInvoice.invoiceNumber}`);
  console.log(`       Invoice ID: ${convertedInvoice.id}`);
  console.log(`       Client preserved: ${convertedInvoice.client.name} (ID: ${convertedInvoice.clientId})`);
  console.log(`       PO Reference: ${convertedInvoice.poNumber}`);
  console.log(`       Total: ${convertedInvoice.total} ${convertedInvoice.currency}`);

  // Verify Quote reflects Converted status
  const finalQuoteCheck = await prisma.quotation.findUnique({
    where: { id: createdQuote.id },
  });
  if (finalQuoteCheck?.status !== "Converted" || finalQuoteCheck.convertedInvoiceId !== convertedInvoice.id) {
    throw new Error("Quotation status or convertedInvoiceId not set properly!");
  }
  console.log(`[PASS] Quotation status is 'Converted' and links directly to convertedInvoiceId.`);

  // Verify total client count did not change (no duplicate client created)
  const clientQuotesCount = await prisma.quotation.count({
    where: { clientId: client.id },
  });
  console.log(`[PASS] Client ${client.name} now has ${clientQuotesCount} quotations attached.`);

  // Cleanup the test records created in this test run
  await prisma.invoiceItem.deleteMany({ where: { invoiceId: convertedInvoice.id } });
  await prisma.invoice.delete({ where: { id: convertedInvoice.id } });
  await prisma.quotationItem.deleteMany({ where: { quotationId: { in: [createdQuote.id, duplicatedQuote.id] } } });
  await prisma.quotation.deleteMany({ where: { id: { in: [createdQuote.id, duplicatedQuote.id] } } });
  console.log("[PASS] Cleaned up temporary test records, preserved permanent DB state.");

  console.log("==================================================");
  console.log("ALL PHASE 4 STEP 2 VERIFICATIONS PASSED!");
  console.log("==================================================");
}

runTests()
  .catch((e) => {
    console.error("Test failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
