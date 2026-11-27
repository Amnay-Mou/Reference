import { prisma } from "./src/lib/prisma";
import {
  generateCreditNotePDF,
  generateInvoicePDF,
  generateQuotationPDF,
} from "./src/lib/pdf-generator";

async function runTestSuite() {
  console.log("==================================================================");
  console.log("PHASE 8 STEP 2: CREDIT NOTE PDF CORRECTIONS VERIFICATION SUITE");
  console.log("==================================================================");

  let passed = 0;
  let total = 0;

  function assert(condition: boolean, testName: string, detail?: string) {
    total++;
    if (condition) {
      console.log(`  [PASS] #${total} ${testName}`);
      passed++;
    } else {
      console.error(`  [FAIL] #${total} ${testName}`);
      if (detail) console.error(`         Detail: ${detail}`);
      throw new Error(`Assertion failed: ${testName}`);
    }
  }

  // --- SECTION 1: LIVE CN-00002 VERIFICATION ---
  console.log("\n--- Section 1: CN-00002 Linked to Invoice A00030 ---");
  const cn = await prisma.creditNote.findFirst({
    where: { creditNoteNumber: "CN-00002" },
    include: { invoice: true, client: true, items: true, business: true },
  });

  assert(!!cn, "CN-00002 exists in the database");
  assert(cn?.invoice?.invoiceNumber === "A00030", "CN-00002 is linked to Invoice A00030");
  assert(!!cn?.business?.bankDetails, "CN-00002 business has bank details configured");

  if (cn) {
    const doc = generateCreditNotePDF({
      creditNoteNumber: cn.creditNoteNumber,
      invoiceNumber: cn.invoice.invoiceNumber,
      creditNoteDate: cn.creditNoteDate,
      status: cn.status,
      currency: cn.currency,
      subtotal: cn.subtotal,
      discountTotal: cn.discountTotal,
      taxTotal: cn.taxTotal,
      total: cn.total,
      reason: cn.reason,
      notes: cn.notes,
      business: {
        name: cn.business.name,
        email: cn.business.email,
        phone: cn.business.phone,
        address: cn.business.address,
        city: cn.business.city,
        country: cn.business.country,
        taxId: cn.business.taxId,
        bankDetails: cn.business.bankDetails,
        taxLabel: cn.business.taxLabel,
      },
      client: {
        name: cn.client.name,
        contactPerson: cn.client.contactPerson,
        email: cn.client.email,
        phone: cn.client.phone,
        address: cn.client.address,
        city: cn.client.city,
        country: cn.client.country,
        taxId: cn.client.taxId,
      },
      items: cn.items.map((it) => ({
        description: it.description,
        quantity: it.quantity,
        unit: it.unit,
        rate: it.rate,
        taxRate: it.taxRate,
        discount: it.discount,
        amount: it.amount,
      })),
    });

    const pdfOutput = doc.output();

    // 1. Original Invoice reference check
    assert(
      pdfOutput.includes("Original Invoice: A00030"),
      "Credit Note PDF displays 'Original Invoice: A00030'",
      "Expected 'Original Invoice: A00030' in PDF stream"
    );

    // 2. PO Number suppression check
    assert(
      !pdfOutput.includes("PO Number: Ref Invoice") && !pdfOutput.includes("PO Number:"),
      "Credit Note PDF does NOT label reference as 'PO Number'",
      "Found unexpected 'PO Number' in Credit Note PDF stream"
    );

    // 3. Invalid Date suppression check
    assert(
      !pdfOutput.includes("Invalid Date"),
      "Credit Note PDF contains zero occurrences of 'Invalid Date'",
      "Found 'Invalid Date' in Credit Note PDF stream"
    );

    // 4. No misleading "Invoice Ref:" as a date
    assert(
      !pdfOutput.includes("Invoice Ref:"),
      "Credit Note PDF does not render 'Invoice Ref' under dates",
      "Found unexpected 'Invoice Ref:' in PDF stream"
    );

    // 5. Valid Credit Date is rendered
    assert(
      pdfOutput.includes("Credit Date:"),
      "Credit Note PDF displays valid 'Credit Date:' label",
      "Missing 'Credit Date:' label in PDF stream"
    );

    // 6. Bank / Payment instructions suppression check
    assert(
      !pdfOutput.includes("BANK / PAYMENT INSTRUCTIONS"),
      "Credit Note PDF suppresses 'BANK / PAYMENT INSTRUCTIONS' even when business has bankDetails",
      "Found unexpected payment instructions in Credit Note PDF stream"
    );

    // 7. Client box title check
    assert(
      pdfOutput.includes("CREDITED TO"),
      "Credit Note PDF client box title is 'CREDITED TO'",
      "Expected 'CREDITED TO' in PDF stream"
    );

    // 8. Buffer size check
    const pdfBuf = Buffer.from(doc.output("arraybuffer"));
    assert(pdfBuf.length > 3000, `Credit note PDF generates valid buffer (${pdfBuf.length} bytes)`);
  }

  // --- SECTION 2: DATE ROBUSTNESS & CUSTOMER WRAPPING ---
  console.log("\n--- Section 2: Date Robustness & Customer Wrapping ---");

  // String date format test
  const stringDateDoc = generateCreditNotePDF({
    creditNoteNumber: "CN-TEST-01",
    invoiceNumber: "A00099",
    creditNoteDate: "2026-11-08T01:00:00.000Z",
    status: "Issued",
    currency: "USD",
    subtotal: 500,
    discountTotal: 0,
    taxTotal: 50,
    total: 550,
    business: { name: "Test Corp" },
    client: {
      name: "Long Client Name International Logistics LLC",
      contactPerson: "Jane Doe-Smith",
      email: "jane.doe-smith@longcompanynameexample.com",
      phone: "+1 (555) 019-2834 ext 402",
      address: "Suite 400, 1234 Enterprise Boulevard, Building B",
      city: "San Francisco, CA 94105",
      country: "United States",
      taxId: "EIN-98-7654321",
    },
    items: [{ description: "Consulting", quantity: 1, unit: "Hours", rate: 500, taxRate: 10, amount: 500 }],
  });

  const stringDateOutput = stringDateDoc.output();
  assert(!stringDateOutput.includes("Invalid Date"), "ISO string date converts without 'Invalid Date'");
  assert(stringDateOutput.includes("Original Invoice: A00099"), "Reference renders correctly with ISO string date");
  assert(stringDateOutput.includes("CREDITED TO"), "Client box renders with structured details");

  // Invalid date resilience test (should fallback gracefully to current date, not crash or write 'Invalid Date')
  const invalidDateDoc = generateCreditNotePDF({
    creditNoteNumber: "CN-TEST-02",
    invoiceNumber: "A00099",
    creditNoteDate: "not-a-valid-date-string" as any,
    status: "Draft",
    currency: "EUR",
    subtotal: 100,
    discountTotal: 0,
    taxTotal: 0,
    total: 100,
    business: { name: "Test Corp" },
    client: { name: "Client A" },
    items: [{ description: "Item A", quantity: 1, unit: "Pcs", rate: 100, taxRate: 0, amount: 100 }],
  });
  const invalidDateOutput = invalidDateDoc.output();
  assert(!invalidDateOutput.includes("Invalid Date"), "Invalid date string falls back cleanly without displaying 'Invalid Date'");

  // --- SECTION 3: REGRESSION TEST FOR INVOICE PDF ---
  console.log("\n--- Section 3: Regression Verification for Invoice PDF ---");
  const invDoc = generateInvoicePDF({
    invoiceNumber: "A00030",
    poNumber: "PO-8842",
    invoiceDate: new Date("2026-11-01"),
    dueDate: new Date("2026-11-15"),
    status: "Sent",
    currency: "USD",
    subtotal: 1000,
    discountTotal: 0,
    taxTotal: 200,
    total: 1200,
    business: {
      name: "Amnay all",
      bankDetails: "Bank: Attijariwafa Bank\nAccount: 007780000123456789",
    },
    client: {
      name: "Global Tech Solutions",
      email: "billing@globaltech.com",
      address: "100 Innovation Way",
    },
    items: [{ description: "Hardware", quantity: 1, unit: "Pcs", rate: 1000, taxRate: 20, amount: 1000 }],
  });
  const invOutput = invDoc.output();

  assert(invOutput.includes("PO Number: PO-8842"), "Invoice PDF preserves 'PO Number: PO-8842' label");
  assert(invOutput.includes("Due Date:"), "Invoice PDF preserves 'Due Date:' label");
  assert(invOutput.includes("BILLED TO"), "Invoice PDF preserves 'BILLED TO' client box title");
  assert(
    invOutput.includes("BANK / PAYMENT INSTRUCTIONS"),
    "Invoice PDF preserves 'BANK / PAYMENT INSTRUCTIONS' when bank details exist"
  );
  assert(!invOutput.includes("Invalid Date"), "Invoice PDF has zero occurrences of 'Invalid Date'");

  // --- SECTION 4: REGRESSION TEST FOR QUOTATION PDF ---
  console.log("\n--- Section 4: Regression Verification for Quotation PDF ---");
  const quoteDoc = generateQuotationPDF({
    quotationNumber: "Q00010",
    quotationDate: new Date("2026-11-01"),
    validUntil: new Date("2026-11-20"),
    status: "Draft",
    currency: "MAD",
    subtotal: 2000,
    discountTotal: 0,
    taxTotal: 400,
    total: 2400,
    business: {
      name: "Amnay all",
      bankDetails: "Bank: Attijariwafa Bank\nAccount: 007780000123456789",
    },
    client: {
      name: "Local Client",
    },
    items: [{ description: "Consulting", quantity: 2, unit: "Hours", rate: 1000, taxRate: 20, amount: 2000 }],
  });
  const quoteOutput = quoteDoc.output();

  assert(quoteOutput.includes("Quote No: Q00010"), "Quotation PDF preserves 'Quote No: Q00010'");
  assert(quoteOutput.includes("Valid Until:"), "Quotation PDF preserves 'Valid Until:' label");
  assert(quoteOutput.includes("ESTIMATE PREPARED FOR"), "Quotation PDF preserves 'ESTIMATE PREPARED FOR' client box title");
  assert(!quoteOutput.includes("Invalid Date"), "Quotation PDF has zero occurrences of 'Invalid Date'");

  console.log("\n==================================================================");
  console.log(`ALL TESTS PASSED: ${passed}/${total} assertions verified!`);
  console.log("==================================================================");
}

runTestSuite()
  .catch((err) => {
    console.error("Test Suite Failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
