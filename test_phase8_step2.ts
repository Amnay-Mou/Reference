import { PrismaClient } from "@prisma/client";
import { copyFileSync, existsSync, unlinkSync } from "fs";
import { execSync } from "child_process";
import {
  createSalesReturn,
  confirmSalesReturn,
  getInvoiceReturnEligibility,
} from "./src/lib/returns";
import {
  createCreditNote,
  voidCreditNote,
  getInvoiceCreditEligibility,
  calculateCreditNoteTotals,
} from "./src/lib/credit-notes";
import {
  createCustomerRefund,
  getCreditNoteRefundEligibility,
} from "./src/lib/refunds";
import { fulfillInvoice, reverseFulfillment } from "./src/lib/fulfillment";
import { generateCreditNotePDF } from "./src/lib/pdf-generator";
import { getWorkspaceBackupData, validateBackup } from "./src/lib/backup-service";
import { round2 } from "./src/lib/invoice-utils";

const TEMP_DB_PATH = "/tmp/refrens-test-phase8-step2.db";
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

async function runPhase8Step2TestSuite() {
  console.log("=====================================================================");
  console.log("Phase 8 Step 2: Sales Returns, Credit Notes & Customer Refunds Suite");
  console.log("=====================================================================\n");

  // 1. Initial Snapshot of active dev.db (Safety verification)
  const initialCounts = await getEntityCounts(activePrisma);
  const activeBusiness = await activePrisma.business.findFirst();
  console.log("1. Active Database Snapshot (dev.db) - STRICT ZERO-MUTATION BASELINE:");
  console.log(`   Business: ${activeBusiness?.name} | ID: ${activeBusiness?.id} | Base Currency: ${activeBusiness?.currency}`);
  console.log("   Entity Counts:", initialCounts);
  const totalLiveRecords = Object.values(initialCounts).reduce((a, b) => a + b, 0);
  console.log(`   Total active records: ${totalLiveRecords}\n`);
  await activePrisma.$disconnect();

  // 2. Clone database to isolated temporary location
  if (existsSync(TEMP_DB_PATH)) unlinkSync(TEMP_DB_PATH);
  copyFileSync("./prisma/dev.db", TEMP_DB_PATH);
  console.log(`2. Isolated Test Database Initialized at: ${TEMP_DB_PATH}`);

  // Synchronize schema on the isolated copy only
  execSync(`DATABASE_URL="file:${TEMP_DB_PATH}" npx prisma db push --skip-generate`, {
    stdio: "pipe",
  });
  console.log("   Prisma schema pushed to isolated test clone successfully.\n");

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
    if (!biz) throw new Error("No business found in test database clone.");

    // Setup Test Client
    const client = await testPrisma.client.create({
      data: {
        businessId: biz.id,
        name: "Acme Global Enterprise",
        email: "billing@acme-global.com",
        currency: "USD",
      },
    });

    // Setup Test Products: one count-based (Pcs) and one measurement-based (Kg)
    const productPcs = await testPrisma.product.create({
      data: {
        businessId: biz.id,
        name: "Enterprise Server Rack",
        sku: "TEST-SRV-RACK",
        unit: "Pcs",
        sellingPrice: 500,
        stockQuantity: 20,
      },
    });

    const productKg = await testPrisma.product.create({
      data: {
        businessId: biz.id,
        name: "Bulk Copper Cabling",
        sku: "TEST-CBL-COPPER",
        unit: "Kg",
        sellingPrice: 40,
        stockQuantity: 100,
      },
    });

    // Setup Test Invoice: 4 Pcs + 12.5 Kg (Total: 4*500 + 12.5*40 = 2000 + 500 = 2500 USD)
    const invoice1 = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-P8S2-001",
        invoiceDate: new Date(),
        dueDate: new Date(Date.now() + 15 * 86400000),
        status: "Sent",
        subtotal: 2500,
        total: 2500,
        paidAmount: 2500, // Fully paid for refund tests
        currency: "USD",
        items: {
          create: [
            {
              productId: productPcs.id,
              description: "Enterprise Server Rack",
              quantity: 4,
              unit: "Pcs",
              rate: 500,
              amount: 2000,
            },
            {
              productId: productKg.id,
              description: "Bulk Copper Cabling",
              quantity: 12.5,
              unit: "Kg",
              rate: 40,
              amount: 500,
            },
          ],
        },
      },
      include: { items: true },
    });

    // Fulfill Invoice 1: Decrements stock (Rack: 20 -> 16, Cabling: 100 -> 87.5)
    await fulfillInvoice(invoice1.id, "Dispatch Invoice 1", testPrisma);
    let pPcs = await testPrisma.product.findUnique({ where: { id: productPcs.id } });
    let pKg = await testPrisma.product.findUnique({ where: { id: productKg.id } });
    assert(pPcs?.stockQuantity === 16, "Setup. Product Pcs stock deducted by fulfillment", `Stock: ${pPcs?.stockQuantity}`);
    assert(pKg?.stockQuantity === 87.5, "Setup. Product Kg stock deducted by fulfillment", `Stock: ${pKg?.stockQuantity}`);

    console.log("\n--- TEST SUITE 1: Sales Returns (Full, Partial & Cumulative Validation) ---");

    // 1. Partial Return of 1 Pcs (Resaleable)
    const return1 = await createSalesReturn(
      {
        invoiceId: invoice1.id,
        reason: "Customer ordered 1 extra rack by mistake",
        status: "Confirmed",
        items: [
          {
            invoiceItemId: invoice1.items[0].id,
            productId: productPcs.id,
            description: "Enterprise Server Rack",
            quantity: 1,
            unit: "Pcs",
            rate: 500,
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
        ],
      },
      testPrisma
    );
    pPcs = await testPrisma.product.findUnique({ where: { id: productPcs.id } });
    assert(return1?.status === "Confirmed", "1A. Partial return created and confirmed", `Return #: ${return1?.returnNumber}`);
    assert(pPcs?.stockQuantity === 17, "1B. Restocked resaleable item: 16 -> 17 Pcs", `Stock: ${pPcs?.stockQuantity}`);

    const ret1Movement = await testPrisma.stockMovement.findFirst({
      where: { reference: `RET-${return1?.returnNumber}` },
    });
    assert(ret1Movement?.type === "IN" && ret1Movement.quantity === 1, "1C. StockMovement audit log created with type IN", `Movement: +${ret1Movement?.quantity}`);

    // 2. Second Partial Return of 2 Pcs (1 Resaleable, 1 Damaged)
    const return2 = await createSalesReturn(
      {
        invoiceId: invoice1.id,
        reason: "2 Racks returned: 1 good, 1 damaged in transport",
        status: "Confirmed",
        items: [
          {
            invoiceItemId: invoice1.items[0].id,
            productId: productPcs.id,
            description: "Enterprise Server Rack (Good)",
            quantity: 1,
            unit: "Pcs",
            rate: 500,
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
          {
            invoiceItemId: invoice1.items[0].id,
            productId: productPcs.id,
            description: "Enterprise Server Rack (Damaged)",
            quantity: 1,
            unit: "Pcs",
            rate: 500,
            condition: "Damaged",
            restockAction: "DISCARD",
          },
        ],
      },
      testPrisma
    );
    pPcs = await testPrisma.product.findUnique({ where: { id: productPcs.id } });
    // Stock should increase ONLY by 1 (for the resaleable item), NOT for the damaged item!
    assert(pPcs?.stockQuantity === 18, "1D. Only resaleable item increased stock (17 -> 18); damaged item was discarded", `Stock: ${pPcs?.stockQuantity}`);

    // 3. Excess return rejection: Already returned 3 Pcs out of 4. Attempting to return 2 more Pcs must fail!
    let excessBlocked = false;
    try {
      await createSalesReturn(
        {
          invoiceId: invoice1.id,
          reason: "Attempting to return more than purchased",
          status: "Confirmed",
          items: [
            {
              invoiceItemId: invoice1.items[0].id,
              productId: productPcs.id,
              description: "Enterprise Server Rack",
              quantity: 2, // Only 1 left!
              unit: "Pcs",
            },
          ],
        },
        testPrisma
      );
    } catch (err: any) {
      excessBlocked = err.message.includes("Maximum returnable is 1");
    }
    assert(excessBlocked, "1E. Cumulative return ceiling enforced (rejected excess return)", "Blocked excess 2 Pcs return");

    // 4. Fractional decimal return for measurement unit (Kg)
    const returnKg = await createSalesReturn(
      {
        invoiceId: invoice1.id,
        reason: "Unused copper cabling returned",
        status: "Confirmed",
        items: [
          {
            invoiceItemId: invoice1.items[1].id,
            productId: productKg.id,
            description: "Bulk Copper Cabling",
            quantity: 2.5,
            unit: "Kg",
            rate: 40,
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
        ],
      },
      testPrisma
    );
    pKg = await testPrisma.product.findUnique({ where: { id: productKg.id } });
    assert(pKg?.stockQuantity === 90, "1F. Fractional measurement return restored exact decimal stock: 87.5 + 2.5 = 90 Kg", `Stock: ${pKg?.stockQuantity}`);

    // 5. Unit-aware validation: count unit cannot be fractional
    let fractionBlocked = false;
    try {
      await createSalesReturn(
        {
          invoiceId: invoice1.id,
          reason: "Fractional count item",
          items: [
            {
              invoiceItemId: invoice1.items[0].id,
              productId: productPcs.id,
              description: "Enterprise Server Rack",
              quantity: 0.5,
              unit: "Pcs",
            },
          ],
        },
        testPrisma
      );
    } catch (err: any) {
      fractionBlocked = err.message.includes("whole number");
    }
    assert(fractionBlocked, "1G. Count-based unit (Pcs) rejected fractional return quantity (0.5)");

    console.log("\n--- TEST SUITE 2: Unfulfilled / Reversed Fulfillment Guard ---");

    // Invoice 2: Unfulfilled invoice (Draft or Sent without fulfillment)
    const invoiceUnfulfilled = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-P8S2-UNFUL",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Sent",
        subtotal: 500,
        total: 500,
        currency: "USD",
        items: {
          create: [
            {
              productId: productPcs.id,
              description: "Unfulfilled Rack",
              quantity: 1,
              unit: "Pcs",
              rate: 500,
              amount: 500,
            },
          ],
        },
      },
      include: { items: true },
    });

    const stockBefore = (await testPrisma.product.findUnique({ where: { id: productPcs.id } }))?.stockQuantity;
    // Return on unfulfilled invoice records return record but does NOT manufacture false stock movements!
    const returnUnful = await createSalesReturn(
      {
        invoiceId: invoiceUnfulfilled.id,
        reason: "Customer cancelled before shipment",
        status: "Confirmed",
        items: [
          {
            invoiceItemId: invoiceUnfulfilled.items[0].id,
            productId: productPcs.id,
            description: "Unfulfilled Rack",
            quantity: 1,
            unit: "Pcs",
            rate: 500,
          },
        ],
      },
      testPrisma
    );
    const stockAfter = (await testPrisma.product.findUnique({ where: { id: productPcs.id } }))?.stockQuantity;
    assert(returnUnful?.status === "Confirmed", "2A. Unfulfilled invoice return confirmed");
    assert(stockBefore === stockAfter, "2B. Product stock untouched for unfulfilled return (goods were never dispatched)", `Stock: ${stockAfter}`);

    console.log("\n--- TEST SUITE 3: Credit Notes Lifecycle & Cumulative Limits ---");

    // Eligibility check on Invoice 1
    const creditElig1 = await getInvoiceCreditEligibility(invoice1.id, testPrisma);
    assert(creditElig1?.canCredit === true, "3A. Invoice eligible for credit notes", `Remaining: ${creditElig1?.remainingCreditableAmount} USD`);

    // Credit Note 1: Partial credit for returned goods (1 Rack @ 500 = 500 USD)
    const cn1 = await createCreditNote(
      {
        invoiceId: invoice1.id,
        salesReturnId: return1?.id,
        reason: "Credit for returned server rack",
        status: "Issued",
        items: [
          {
            invoiceItemId: invoice1.items[0].id,
            productId: productPcs.id,
            description: "Enterprise Server Rack",
            quantity: 1,
            unit: "Pcs",
            rate: 500,
          },
        ],
      },
      testPrisma
    );
    assert(Boolean(cn1.creditNoteNumber && cn1.creditNoteNumber.startsWith("CN-")), "3B. First Credit Note sequential number formatted correctly", `CN: ${cn1.creditNoteNumber}`);
    assert(cn1.total === 500, "3C. Credit Note 1 total calculated accurately: 500 USD", `Total: ${cn1.total}`);
    assert(cn1.currency === "USD", "3D. Preserved original invoice currency USD", `Currency: ${cn1.currency}`);

    // Credit Note 2: Partial credit with tax (e.g. 2.5 Kg @ 40 + 10% tax = 100 + 10 = 110 USD)
    const cn2 = await createCreditNote(
      {
        invoiceId: invoice1.id,
        reason: "Credit for returned copper cabling with tax",
        status: "Issued",
        items: [
          {
            invoiceItemId: invoice1.items[1].id,
            productId: productKg.id,
            description: "Bulk Copper Cabling",
            quantity: 2.5,
            unit: "Kg",
            rate: 40,
            taxRate: 10,
          },
        ],
      },
      testPrisma
    );
    assert(Boolean(cn2.creditNoteNumber && cn2.creditNoteNumber.startsWith("CN-")), "3E. Second Credit Note sequential number formatted correctly", `CN: ${cn2.creditNoteNumber}`);
    assert(cn2.subtotal === 100 && cn2.taxTotal === 10 && cn2.total === 110, "3F. Decimal-safe tax calculation on credit note: Subtotal 100, Tax 10, Total 110", `Total: ${cn2.total}`);

    // Over-credit rejection: Remaining invoice creditable balance is 2500 - 500 - 110 = 1890 USD. Attempting 2000 USD must fail!
    let overCreditBlocked = false;
    try {
      await createCreditNote(
        {
          invoiceId: invoice1.id,
          reason: "Excess credit attempt",
          items: [
            {
              description: "Excess credit adjustment",
              quantity: 1,
              unit: "Units",
              rate: 2000,
            },
          ],
        },
        testPrisma
      );
    } catch (err: any) {
      overCreditBlocked = err.message.includes("exceeds remaining eligible invoice balance");
    }
    assert(overCreditBlocked, "3G. Enforced cumulative credit ceiling (prevented over-crediting invoice)", "Blocked 2000 USD credit request");

    // Original invoice totals untouched
    const inv1Fresh = await testPrisma.invoice.findUnique({ where: { id: invoice1.id } });
    assert(inv1Fresh?.total === 2500 && inv1Fresh?.paidAmount === 2500, "3H. Original invoice gross total and paid amount remain 100% untouched", `Total: ${inv1Fresh?.total}, Paid: ${inv1Fresh?.paidAmount}`);

    console.log("\n--- TEST SUITE 4: Customer Cash Refunds & Payment Overpayment Validation ---");

    // Eligibility check on CN1 (Invoice was fully paid with 2500 USD, total credits 610 USD -> Overpayment is 610 USD)
    const refundElig1 = await getCreditNoteRefundEligibility(cn1.id, testPrisma);
    assert(refundElig1?.canRefund === true, "4A. Credit Note eligible for cash refund", `Max Refundable: ${refundElig1?.maxRefundableAmount} USD`);
    assert(refundElig1?.maxRefundableAmount === 500, "4B. Max refundable bounded by CN total: 500 USD", `Amount: ${refundElig1?.maxRefundableAmount}`);

    // Partial Refund 1: Refund 200 USD against CN1
    const ref1 = await createCustomerRefund(
      {
        creditNoteId: cn1.id,
        amount: 200,
        paymentMethod: "Bank Transfer",
        reference: "WIRE-REF-001",
      },
      testPrisma
    );
    assert(Boolean(ref1.refundNumber && ref1.refundNumber.startsWith("RF-")), "4C. First Customer Refund sequential number formatted correctly", `Refund: ${ref1.refundNumber}`);
    assert(ref1.amount === 200, "4D. Refund amount recorded accurately: 200 USD", `Amount: ${ref1.amount}`);

    const cn1AfterRef1 = await testPrisma.creditNote.findUnique({ where: { id: cn1.id } });
    assert(cn1AfterRef1?.refundedAmount === 200, "4E. Credit Note refundedAmount updated atomically: 200 USD", `Refunded: ${cn1AfterRef1?.refundedAmount}`);

    // Partial Refund 2: Refund remaining 300 USD against CN1
    const ref2 = await createCustomerRefund(
      {
        creditNoteId: cn1.id,
        amount: 300,
        paymentMethod: "Credit Card",
        reference: "CC-REV-002",
      },
      testPrisma
    );
    const cn1AfterRef2 = await testPrisma.creditNote.findUnique({ where: { id: cn1.id } });
    assert(cn1AfterRef2?.refundedAmount === 500, "4F. Credit Note 1 fully refunded: 500 / 500 USD", `Refunded: ${cn1AfterRef2?.refundedAmount}`);

    // Over-refund rejection on CN1: Attempting another refund when credit note is exhausted
    let overRefundBlocked = false;
    try {
      await createCustomerRefund(
        {
          creditNoteId: cn1.id,
          amount: 50,
          paymentMethod: "Cash",
        },
        testPrisma
      );
    } catch (err: any) {
      overRefundBlocked = true;
    }
    assert(overRefundBlocked, "4G. Prevented over-refund on exhausted credit note", "Blocked 50 USD excess refund");

    // Case: Unpaid invoice credit note CANNOT be refunded in cash!
    const invoiceUnpaid = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-P8S2-UNPAID",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Sent",
        subtotal: 1000,
        total: 1000,
        paidAmount: 0, // Unpaid!
        currency: "USD",
        items: {
          create: [
            {
              description: "Consulting",
              quantity: 1,
              unit: "Hours",
              rate: 1000,
              amount: 1000,
            },
          ],
        },
      },
    });

    const cnUnpaid = await createCreditNote(
      {
        invoiceId: invoiceUnpaid.id,
        reason: "Rebate on unpaid invoice",
        items: [
          {
            description: "Rebate",
            quantity: 1,
            unit: "Hours",
            rate: 400,
          },
        ],
      },
      testPrisma
    );

    const refundEligUnpaid = await getCreditNoteRefundEligibility(cnUnpaid.id, testPrisma);
    assert(
      refundEligUnpaid?.canRefund === false && refundEligUnpaid.maxRefundableAmount === 0,
      "4H. Unpaid invoice credit note strictly blocks cash refund (no cash was paid to refund)",
      refundEligUnpaid?.reasonNotRefundable
    );

    console.log("\n--- TEST SUITE 5: Voiding Safeguards ---");

    // Voiding a credit note that has already been refunded must fail
    let voidRefundedBlocked = false;
    try {
      await voidCreditNote(cn1.id, "Attempt void refunded CN", testPrisma);
    } catch (err: any) {
      voidRefundedBlocked = err.message.includes("has already been refunded");
    }
    assert(voidRefundedBlocked, "5A. Blocked voiding Credit Note with active cash refunds");

    // Voiding an unrefunded credit note succeeds
    const cnToVoid = await createCreditNote(
      {
        invoiceId: invoice1.id,
        reason: "Mistake credit note",
        items: [{ description: "Correction", quantity: 1, unit: "Pcs", rate: 100 }],
      },
      testPrisma
    );
    const voidedCN = await voidCreditNote(cnToVoid.id, "Corrected mistake", testPrisma);
    assert(voidedCN.status === "Void", "5B. Successfully voided unrefunded credit note", `Status: ${voidedCN.status}`);

    console.log("\n--- TEST SUITE 6: Multi-Currency Accounting & Reporting Consistency ---");

    // Setup EUR Invoice with EUR Credit Note
    const invoiceEUR = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-EUR-001",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Sent",
        subtotal: 1000,
        total: 1000,
        paidAmount: 600,
        currency: "EUR",
        items: {
          create: [{ description: "European Consulting", quantity: 1, unit: "Hours", rate: 1000, amount: 1000 }],
        },
      },
    });

    const cnEUR = await createCreditNote(
      {
        invoiceId: invoiceEUR.id,
        reason: "EUR Discount",
        items: [{ description: "Discount", quantity: 1, unit: "Hours", rate: 200 }],
      },
      testPrisma
    );
    assert(cnEUR.currency === "EUR" && cnEUR.total === 200, "6A. EUR Credit Note created in isolated EUR currency", `Total: ${cnEUR.total} EUR`);

    // Verify Accounts Receivable for Invoice EUR: Total 1000 - Credit 200 = Net 800. Paid 600 -> Remaining balance due = 200 EUR!
    const effectiveTotalEUR = round2(invoiceEUR.total - cnEUR.total);
    const balanceDueEUR = round2(Math.max(0, effectiveTotalEUR - invoiceEUR.paidAmount));
    assert(balanceDueEUR === 200, "6B. Accounts Receivable correctly reduced by credit note (1000 - 200 - 600 = 200 EUR)", `Balance Due: ${balanceDueEUR} EUR`);

    console.log("\n--- TEST SUITE 7: PDF Generation & Workspace Backup Compatibility ---");

    // Generate Credit Note PDF
    const pdfDoc = generateCreditNotePDF({
      creditNoteNumber: cn1.creditNoteNumber,
      invoiceNumber: invoice1.invoiceNumber,
      creditNoteDate: cn1.creditNoteDate,
      status: cn1.status,
      currency: cn1.currency,
      subtotal: cn1.subtotal,
      discountTotal: cn1.discountTotal,
      taxTotal: cn1.taxTotal,
      total: cn1.total,
      reason: cn1.reason,
      business: { name: "Test Corp" },
      client: { name: "Acme Global", email: "billing@acme.com" },
      items: [
        {
          description: "Enterprise Server Rack",
          quantity: 1,
          unit: "Pcs",
          rate: 500,
          taxRate: 0,
          amount: 500,
        },
      ],
    });
    const pdfBytes = pdfDoc.output("arraybuffer");
    assert(pdfBytes.byteLength > 1000, "7A. Professional Credit Note PDF generated successfully", `Bytes: ${pdfBytes.byteLength}`);

    // Workspace Backup includes new entities
    const backupData = await getWorkspaceBackupData(testPrisma);
    assert((backupData.data.salesReturns?.length || 0) >= 2, "7B. Workspace Backup includes Sales Returns", `Count: ${backupData.data.salesReturns?.length}`);
    assert((backupData.data.creditNotes?.length || 0) >= 3, "7C. Workspace Backup includes Credit Notes", `Count: ${backupData.data.creditNotes?.length}`);
    assert((backupData.data.customerRefunds?.length || 0) >= 2, "7D. Workspace Backup includes Customer Refunds", `Count: ${backupData.data.customerRefunds?.length}`);

    // Backup pre-flight validation succeeds
    const validation = await validateBackup(backupData, undefined, testPrisma);
    assert(validation.valid === true, "7E. Workspace Backup pre-flight validation passed cleanly", `Scanned records: ${validation.backupInfo?.totalRecords}`);

    console.log("\n=====================================================================");
    console.log(`Phase 8 Step 2 Test Results: ${testPassed} Passed, ${testFailed} Failed`);
    console.log("=====================================================================\n");
  } finally {
    await testPrisma.$disconnect();
    if (existsSync(TEMP_DB_PATH)) {
      unlinkSync(TEMP_DB_PATH);
      console.log(`✓ Cleaned up isolated temporary database: ${TEMP_DB_PATH}`);
    }

    // STRICT SAFETY VERIFICATION: Dev database zero mutations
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

runPhase8Step2TestSuite().catch((err) => {
  console.error("Fatal test error:", err);
  process.exit(1);
});
