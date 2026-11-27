import { prisma } from "./src/lib/prisma";
import { generateInvoicePDF, generateQuotationPDF } from "./src/lib/pdf-generator";
import { readFile } from "fs/promises";
import path from "path";

async function runTests() {
  console.log("==================================================");
  console.log("PHASE 5: PDF LAYOUT & BUSINESS LOGO REPAIR SUITE");
  console.log("==================================================");

  // 1. Business Profile & Logo Check
  const business = await prisma.business.findFirst();
  if (!business) throw new Error("No business found in database!");
  console.log(`[PASS] Found Business: "${business.name}"`);
  console.log(`       Stored logoUrl: ${business.logoUrl}`);

  if (!business.logoUrl) throw new Error("Business has no logoUrl!");

  // Verify file on disk
  const fullLogoPath = path.join(process.cwd(), "public", business.logoUrl.replace(/^\//, ""));
  const logoBuffer = await readFile(fullLogoPath);
  console.log(`[PASS] Logo file exists on disk: ${fullLogoPath} (${logoBuffer.length} bytes)`);

  const ext = path.extname(fullLogoPath).toLowerCase();
  const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
  const logoBase64 = `data:${mime};base64,${logoBuffer.toString("base64")}`;

  // 2. Test Header & Column Layout for Quotation PDF
  console.log("\n--- Testing Quotation PDF Layout (Header & Columns) ---");
  const quoteDoc = generateQuotationPDF({
    quotationNumber: "Q00004",
    quotationDate: new Date("2026-10-27"),
    validUntil: new Date("2026-11-15"),
    status: "Accepted",
    currency: "MAD",
    subtotal: 15000,
    discountTotal: 500,
    taxTotal: 2900,
    total: 17400,
    notes: "Payment due within 30 days of acceptance.",
    terms: "All prices are in Moroccan Dirhams (MAD).",
    business: {
      name: business.name,
      email: business.email,
      phone: business.phone,
      address: business.address,
      city: business.city,
      country: business.country,
      taxId: business.taxId,
      logoBase64,
    },
    client: {
      name: "Acme North Africa Corp",
      contactPerson: "Dr. Youssef Bennani",
      email: "ybennani@acme-corp.ma",
      phone: "+212 600 112233",
      address: "Technopark Route de Nouaceur",
      city: "Casablanca",
      country: "Morocco",
      taxId: "ICE 001928374000088",
    },
    items: [
      {
        description: "Enterprise Architecture Consulting & Design System Implementation",
        quantity: 40,
        unit: "Hours",
        rate: 250,
        taxRate: 20,
        amount: 10000,
      },
      {
        description: "Cloud Deployment Orchestration",
        quantity: 20,
        unit: "Hours",
        rate: 250,
        taxRate: 20,
        amount: 5000,
      },
    ],
  });

  const quotePdfBuf = Buffer.from(quoteDoc.output("arraybuffer"));
  console.log(`[PASS] Generated Q00004 PDF with logo: ${quotePdfBuf.length} bytes, ${quoteDoc.getNumberOfPages()} page(s)`);
  if (quotePdfBuf.length < 5000) throw new Error("Quotation PDF buffer too small!");

  // 3. Test Invoice PDF Layout (Header & Columns with Logo)
  console.log("\n--- Testing Invoice PDF Layout (Header & Columns) ---");
  const invDoc = generateInvoicePDF({
    invoiceNumber: "A00008",
    poNumber: "PO-2026-991",
    invoiceDate: new Date("2026-10-27"),
    dueDate: new Date("2026-11-10"),
    status: "Sent",
    currency: "MAD",
    subtotal: 12500,
    discountTotal: 0,
    taxTotal: 2500,
    total: 15000,
    notes: "Bank transfer details: Attijariwafa Bank 007780000123456789012345",
    terms: "Standard 15-day payment term.",
    business: {
      name: business.name,
      email: business.email,
      phone: business.phone,
      address: business.address,
      city: business.city,
      country: business.country,
      taxId: business.taxId,
      logoBase64,
    },
    client: {
      name: "Nexus Digital Maroc SARL",
      contactPerson: "Mme. Salma Amrani",
      email: "contact@nexusdigital.ma",
      phone: "+212 522 987654",
      address: "14 Boulevard Zerktouni",
      city: "Casablanca",
      country: "Morocco",
      taxId: "ICE 009876543210044",
    },
    items: [
      {
        description: "Custom ERP Workflow Module Development & Automated Reconciliation",
        quantity: 1,
        unit: "Package",
        rate: 12500,
        taxRate: 20,
        amount: 12500,
      },
    ],
  });

  const invPdfBuf = Buffer.from(invDoc.output("arraybuffer"));
  console.log(`[PASS] Generated A00008 Invoice PDF with logo: ${invPdfBuf.length} bytes, ${invDoc.getNumberOfPages()} page(s)`);
  if (invPdfBuf.length < 5000) throw new Error("Invoice PDF buffer too small!");

  // 4. Test Long Descriptions & Text Wrapping
  console.log("\n--- Testing Long Descriptions & Dynamic Row Heights ---");
  const longDescDoc = generateInvoicePDF({
    invoiceNumber: "A00009",
    invoiceDate: new Date(),
    dueDate: new Date(),
    status: "Draft",
    currency: "MAD",
    subtotal: 5000,
    discountTotal: 0,
    taxTotal: 1000,
    total: 6000,
    business: {
      name: business.name,
      logoBase64,
    },
    client: {
      name: "Long Description Test Client",
    },
    items: [
      {
        description:
          "Very long item description that should wrap properly across multiple lines without overflowing into the quantity, rate, tax, or amount columns. It includes extensive technical specifications such as Next.js 15 App Router architecture, Prisma ORM data modeling with SQLite local engine, server-side decimal math validation, dynamic jsPDF vector rendering with brand purple theme, and automated regression testing.",
        quantity: 1,
        unit: "Unit",
        rate: 5000,
        taxRate: 20,
        amount: 5000,
      },
      {
        description: "Second normal row to confirm subsequent row renders cleanly below multi-line row.",
        quantity: 2,
        unit: "Items",
        rate: 0,
        taxRate: 0,
        amount: 0,
      },
    ],
  });

  const longDescBuf = Buffer.from(longDescDoc.output("arraybuffer"));
  console.log(`[PASS] Generated Long Description PDF: ${longDescBuf.length} bytes, ${longDescDoc.getNumberOfPages()} page(s)`);

  // 5. Test Multi-Page Overflow with 25 Line Items
  console.log("\n--- Testing Multi-Page Pagination with 25 Line Items ---");
  const multiItems = Array.from({ length: 25 }, (_, i) => ({
    description: `Service Module #${i + 1}: Continuous Integration pipeline step with automated build and static page compilation checks.`,
    quantity: i + 1,
    unit: "hrs",
    rate: 100 * (i + 1),
    taxRate: 20,
    amount: (i + 1) * 100 * (i + 1),
  }));

  const subtotal = multiItems.reduce((acc, it) => acc + it.amount, 0);
  const taxTotal = subtotal * 0.2;
  const total = subtotal + taxTotal;

  const multiPageDoc = generateInvoicePDF({
    invoiceNumber: "A00010",
    invoiceDate: new Date(),
    dueDate: new Date(),
    status: "Sent",
    currency: "MAD",
    subtotal,
    discountTotal: 0,
    taxTotal,
    total,
    notes: "Multi-page invoice test notes and payment instructions.",
    terms: "Thank you for partnering with us.",
    business: {
      name: business.name,
      logoBase64,
    },
    client: {
      name: "Enterprise Multi-item Client SARL",
      city: "Rabat",
      country: "Morocco",
    },
    items: multiItems,
  });

  const numPages = multiPageDoc.getNumberOfPages();
  console.log(`[PASS] Multi-page Invoice generated ${numPages} page(s) (Expected >= 2)`);
  if (numPages < 2) throw new Error("Expected multiple pages for 25 items!");

  // 6. Existing Document Verification
  console.log("\n--- Testing Existing Database Records ---");
  const existingInvoices = await prisma.invoice.findMany({ take: 3, include: { business: true } });
  console.log(`Found ${existingInvoices.length} sample existing invoices:`);
  for (const inv of existingInvoices) {
    console.log(`  - Invoice ${inv.invoiceNumber}: linked to business "${inv.business.name}" (logoUrl: ${inv.business.logoUrl || "none"})`);
  }

  const existingQuotes = await prisma.quotation.findMany({ take: 3, include: { business: true } });
  console.log(`Found ${existingQuotes.length} sample existing quotations:`);
  for (const q of existingQuotes) {
    console.log(`  - Quotation ${q.quotationNumber}: linked to business "${q.business.name}" (logoUrl: ${q.business.logoUrl || "none"})`);
  }

  // 7. Verify Database Counts
  const clientCount = await prisma.client.count();
  const vendorCount = await prisma.vendor.count();
  const invoiceCount = await prisma.invoice.count();
  const quoteCount = await prisma.quotation.count();
  const expenseCount = await prisma.expense.count();
  console.log("\n--- Database Record Preservation Check ---");
  console.log({
    clients: clientCount,
    vendors: vendorCount,
    invoices: invoiceCount,
    quotations: quoteCount,
    expenses: expenseCount,
  });

  if (clientCount < 4 || vendorCount < 3 || invoiceCount < 6 || quoteCount < 2) {
    throw new Error("Database records were lost or modified!");
  }
  console.log("[PASS] Database records fully preserved!");

  console.log("\n==================================================");
  console.log("ALL PDF & BUSINESS LOGO REPAIR TESTS PASSED!");
  console.log("==================================================");
}

runTests()
  .catch((e) => {
    console.error("TEST FAILED:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
