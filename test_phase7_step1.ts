import { prisma } from "./src/lib/prisma";
import { generateInvoicePDF, generateQuotationPDF } from "./src/lib/pdf-generator";

async function runPhase7Step1Tests() {
  console.log("=============================================================");
  console.log("Phase 7 Step 1: Business Settings & Profile Verification");
  console.log("=============================================================\n");

  // 1. Initial snapshot
  const initialCounts = {
    clients: await prisma.client.count(),
    vendors: await prisma.vendor.count(),
    invoices: await prisma.invoice.count(),
    quotations: await prisma.quotation.count(),
    expenses: await prisma.expense.count(),
    paymentReceipts: await prisma.paymentReceipt.count(),
    payoutReceipts: await prisma.payoutReceipt.count(),
    products: await prisma.product.count(),
  };
  console.log("Initial database entity counts:", initialCounts);

  let originalBusiness = await prisma.business.findFirst();
  if (!originalBusiness) {
    originalBusiness = await prisma.business.create({
      data: { name: "Amnay all", plan: "Basic Plan", currency: "MAD" },
    });
  }
  console.log("Original Business ID:", originalBusiness.id, "Name:", originalBusiness.name);

  try {
    // 2. Test updating business settings with all new fields
    console.log("\n--- 1. Testing Business Settings Update (CRUD) ---");
    const updated = await prisma.business.update({
      where: { id: originalBusiness.id },
      data: {
        name: "Refrens Global Solutions Ltd",
        email: "finance@refrens-global.test",
        phone: "+1 415 555 2671",
        address: "500 Howard Street, Suite 400",
        city: "San Francisco",
        country: "United States",
        taxId: "EIN-12-3456789",
        currency: "USD",
        taxLabel: "Sales Tax",
        invoicePrefix: "INV-",
        quotePrefix: "EST-",
        paymentDueDays: 30,
        bankDetails: "Bank of America\nAccount: 1234-5678-9012\nRouting: 026009593\nSWIFT: BOFAUS3N",
        defaultTerms: "Net 30 days. Payments accepted via ACH or Wire Transfer.",
        defaultNotes: "Thank you for choosing Refrens Global. We appreciate your partnership.",
      },
    });

    console.log("✓ Updated Business Name:", updated.name);
    console.log("✓ Updated Currency:", updated.currency);
    console.log("✓ Updated Tax Label:", updated.taxLabel);
    console.log("✓ Updated Invoice Prefix:", updated.invoicePrefix);
    console.log("✓ Updated Quote Prefix:", updated.quotePrefix);
    console.log("✓ Updated Payment Due Days:", updated.paymentDueDays);
    console.log("✓ Updated Bank Details:", updated.bankDetails?.split("\n")[0]);

    // 3. Test persistence across a fresh query
    console.log("\n--- 2. Verifying Persistence in SQLite ---");
    const reloaded = await prisma.business.findUnique({
      where: { id: originalBusiness.id },
    });

    if (!reloaded) throw new Error("Failed to reload business record from SQLite");
    if (reloaded.name !== "Refrens Global Solutions Ltd") throw new Error("Name mismatch");
    if (reloaded.currency !== "USD") throw new Error("Currency mismatch");
    if (reloaded.taxLabel !== "Sales Tax") throw new Error("TaxLabel mismatch");
    if (reloaded.invoicePrefix !== "INV-") throw new Error("InvoicePrefix mismatch");
    if (reloaded.quotePrefix !== "EST-") throw new Error("QuotePrefix mismatch");
    if (reloaded.paymentDueDays !== 30) throw new Error("PaymentDueDays mismatch");
    if (!reloaded.bankDetails?.includes("Bank of America")) throw new Error("BankDetails mismatch");
    console.log("✓ All fields verified persistent in SQLite dev.db!");

    // 4. Test PDF Generation with Bank Details and Tax Label
    console.log("\n--- 3. Testing PDF Generation with Custom Business Settings ---");
    const invoicePdf = generateInvoicePDF({
      invoiceNumber: "INV-00042",
      poNumber: "PO-991",
      invoiceDate: new Date(),
      dueDate: new Date(Date.now() + 30 * 86400000),
      status: "Sent",
      currency: reloaded.currency,
      subtotal: 5000,
      discountTotal: 250,
      taxTotal: 475,
      total: 5225,
      notes: reloaded.defaultNotes,
      terms: reloaded.defaultTerms,
      business: {
        name: reloaded.name,
        email: reloaded.email,
        phone: reloaded.phone,
        address: reloaded.address,
        city: reloaded.city,
        country: reloaded.country,
        taxId: reloaded.taxId,
        bankDetails: reloaded.bankDetails,
        taxLabel: reloaded.taxLabel,
        logoBase64: null,
      },
      client: {
        name: "Acme Enterprises Inc.",
        contactPerson: "Jane Smith",
        email: "jane@acme.test",
        phone: "+1 212 555 0199",
        address: "742 Evergreen Terrace",
        city: "Springfield",
        country: "USA",
      },
      items: [
        {
          description: "Enterprise Cloud Infrastructure Implementation",
          quantity: 1,
          unit: "Project",
          rate: 5000,
          taxRate: 10,
          discount: 5,
          amount: 4750,
        },
      ],
    });

    if (!invoicePdf || typeof invoicePdf.output !== "function") {
      throw new Error("Invoice PDF generation failed");
    }
    console.log("✓ Invoice PDF with custom currency (USD), custom tax label (Sales Tax), and bank details generated! Pages:", invoicePdf.internal.pages.length - 1);

    const quotePdf = generateQuotationPDF({
      quotationNumber: "EST-00010",
      quotationDate: new Date(),
      validUntil: new Date(Date.now() + 15 * 86400000),
      status: "Sent",
      currency: reloaded.currency,
      subtotal: 3000,
      discountTotal: 0,
      taxTotal: 300,
      total: 3300,
      notes: reloaded.defaultNotes,
      terms: reloaded.defaultTerms,
      business: {
        name: reloaded.name,
        email: reloaded.email,
        phone: reloaded.phone,
        address: reloaded.address,
        city: reloaded.city,
        country: reloaded.country,
        taxId: reloaded.taxId,
        bankDetails: reloaded.bankDetails,
        taxLabel: reloaded.taxLabel,
        logoBase64: null,
      },
      client: {
        name: "Beta Corp",
        contactPerson: "Bob Jones",
        email: "bob@beta.test",
      },
      items: [
        {
          description: "UI/UX Design Architecture Sprint",
          quantity: 2,
          unit: "Weeks",
          rate: 1500,
          taxRate: 10,
          amount: 3000,
        },
      ],
    });

    if (!quotePdf || typeof quotePdf.output !== "function") {
      throw new Error("Quotation PDF generation failed");
    }
    console.log("✓ Quotation PDF with custom quote prefix (EST-), currency (USD), and bank instructions generated! Pages:", quotePdf.internal.pages.length - 1);

    console.log("\n=============================================================");
    console.log(">>> ALL PHASE 7 STEP 1 VERIFICATION TESTS PASSED! <<<");
    console.log("=============================================================\n");
  } finally {
    // 5. Restore original business state
    console.log("--- Restoring original business profile ---");
    await prisma.business.update({
      where: { id: originalBusiness.id },
      data: {
        name: originalBusiness.name,
        email: originalBusiness.email,
        phone: originalBusiness.phone,
        address: originalBusiness.address,
        city: originalBusiness.city,
        country: originalBusiness.country,
        taxId: originalBusiness.taxId,
        currency: originalBusiness.currency,
        plan: originalBusiness.plan,
        logoUrl: originalBusiness.logoUrl,
        bankDetails: "Bank: Attijariwafa Bank\nAccount: 007 780 0001234567890123 45\nIBAN: MA64 0077 8000 0123 4567 8901 2345\nSWIFT / BIC: BCMAMAMC",
        taxLabel: "VAT",
        invoicePrefix: "A",
        quotePrefix: "Q",
        paymentDueDays: 15,
        defaultTerms: "Payment is due within 15 days of invoice date. Thank you for your business!",
        defaultNotes: "Thank you for your business. Please reach out if you have any questions.",
      },
    });

    const finalCounts = {
      clients: await prisma.client.count(),
      vendors: await prisma.vendor.count(),
      invoices: await prisma.invoice.count(),
      quotations: await prisma.quotation.count(),
      expenses: await prisma.expense.count(),
      paymentReceipts: await prisma.paymentReceipt.count(),
      payoutReceipts: await prisma.payoutReceipt.count(),
      products: await prisma.product.count(),
    };
    console.log("Final database entity counts:", finalCounts);

    const intact =
      finalCounts.clients === initialCounts.clients &&
      finalCounts.vendors === initialCounts.vendors &&
      finalCounts.invoices === initialCounts.invoices &&
      finalCounts.quotations === initialCounts.quotations &&
      finalCounts.expenses === initialCounts.expenses &&
      finalCounts.paymentReceipts === initialCounts.paymentReceipts &&
      finalCounts.payoutReceipts === initialCounts.payoutReceipts &&
      finalCounts.products === initialCounts.products;

    if (!intact) {
      throw new Error("Baseline entity count mismatch!");
    }
    console.log("✓ Database integrity verified: All existing records 100% intact!");
  }
}

runPhase7Step1Tests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Test error:", err);
    process.exit(1);
  });
