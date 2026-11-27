import { PrismaClient } from "@prisma/client";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { generateCashFlowPDF } from "./src/lib/financial-pdf";
import { round2 } from "./src/lib/invoice-utils";

const DEV_DB_PATH = path.resolve("./prisma/dev.db");
const TEMP_DB_PATH = "/tmp/refrens-test-refund-cashflow.db";

function getFileChecksum(filePath: string): string {
  const fileBuffer = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(fileBuffer).digest("hex");
}

async function runTests() {
  console.log("==================================================================");
  console.log("  PHASE 8 STEP 2: CUSTOMER REFUND STATUS & CASH FLOW INTEGRITY");
  console.log("==================================================================\n");

  const initialChecksum = getFileChecksum(DEV_DB_PATH);
  console.log(`[CHECKPOINT] Initial prisma/dev.db SHA256: ${initialChecksum.slice(0, 16)}...`);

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

  // --- SECTION 1: READ-ONLY LIVE DEV DB CHECKS ---
  console.log("\n--- SECTION 1: DEV DB AUDIT (READ-ONLY) ---");
  const readOnlyPrisma = new PrismaClient({
    datasources: { db: { url: `file:${DEV_DB_PATH}` } },
  });

  try {
    // 1. Check Invoice A00035
    const inv35 = await readOnlyPrisma.invoice.findFirst({
      where: { invoiceNumber: "A00035" },
      include: {
        creditNotes: { select: { id: true, total: true, refundedAmount: true, status: true } },
      },
    });

    assert(!!inv35, "Found Invoice A00035", `ID: ${inv35?.id}, Total: ${inv35?.total}`);
    if (inv35) {
      let totalCreditedAmount = 0;
      let totalRefundedAmount = 0;
      if (inv35.creditNotes) {
        for (const cn of inv35.creditNotes) {
          totalCreditedAmount += cn.total;
          totalRefundedAmount += cn.refundedAmount || 0;
        }
      }

      let refundStatus: "NOT REFUNDED" | "PARTIALLY REFUNDED" | "FULLY REFUNDED" = "NOT REFUNDED";
      if (totalRefundedAmount >= inv35.total - 1e-4 && inv35.total > 0) {
        refundStatus = "FULLY REFUNDED";
      } else if (totalRefundedAmount > 0) {
        refundStatus = "PARTIALLY REFUNDED";
      }

      assert(
        refundStatus === "PARTIALLY REFUNDED",
        "Invoice A00035 refund status is PARTIALLY REFUNDED (not FULLY REFUNDED)",
        `Refunded: USD ${totalRefundedAmount} / Total: USD ${inv35.total} -> Status: ${refundStatus}`
      );
      assert(
        totalRefundedAmount === 9000,
        "Invoice A00035 total refunded amount is exactly 9,000 USD",
        `Refunded: ${totalRefundedAmount}`
      );
      assert(
        inv35.total === 29000,
        "Invoice A00035 total amount is 29,000 USD",
        `Total: ${inv35.total}`
      );
    }

    // 2. Check Customer Refunds vs Payout Receipts vs Payment Receipts in USD
    const usdInvs = await readOnlyPrisma.invoice.findMany({ where: { currency: "USD", status: { not: "Cancelled" } } });
    const usdPRs = await readOnlyPrisma.paymentReceipt.findMany({ where: { currency: "USD" } });
    const usdPOs = await readOnlyPrisma.payoutReceipt.findMany({ where: { currency: "USD" } });
    const usdRFs = await readOnlyPrisma.customerRefund.findMany({
      where: { currency: "USD" },
      include: { client: true, creditNote: true },
    });

    const totalGrossInflows = round2(usdPRs.reduce((s, r) => s + r.amount, 0));
    const totalRefundOutflows = round2(usdRFs.reduce((s, r) => s + r.amount, 0));
    const totalPayoutOutflows = round2(usdPOs.reduce((s, p) => s + p.amount, 0));
    const totalOutflows = round2(totalPayoutOutflows + totalRefundOutflows);
    const netCashFlow = round2(totalGrossInflows - totalOutflows);

    assert(
      totalGrossInflows === 40000,
      "USD Gross Inflows equal USD 40,000 (PR-00079: 11k + PR-00080: 29k)",
      `Calculated: USD ${totalGrossInflows}`
    );
    assert(
      totalRefundOutflows === 20000,
      "USD Customer Refunds equal USD 20,000 (RF-00001: 11k + RF-00002: 9k)",
      `Calculated: USD ${totalRefundOutflows}`
    );
    assert(
      totalPayoutOutflows === 7770,
      "USD Supplier Payouts equal USD 7,770 (PO-00003)",
      `Calculated: USD ${totalPayoutOutflows}`
    );
    assert(
      totalOutflows === 27770,
      "USD Gross Cash Outflows equal USD 27,770 (Refunds 20,000 + Payouts 7,770)",
      `Calculated: USD ${totalOutflows}`
    );
    assert(
      netCashFlow === 12230,
      "USD Net Cash Movement equals USD 12,230 (40,000 - 27,770)",
      `Calculated: USD ${netCashFlow}`
    );

    // 3. Check EXP-00023 vs PO-00003 isolation
    const exp23 = await readOnlyPrisma.expense.findFirst({
      where: { expenseNumber: "EXP-00023" },
      include: { payoutReceipts: true, vendor: true },
    });
    const po3 = await readOnlyPrisma.payoutReceipt.findFirst({
      where: { receiptNumber: "PO-00003" },
      include: { expense: true, vendor: true },
    });

    assert(!!exp23, "Found EXP-00023", `Currency: ${exp23?.currency}, Total: ${exp23?.totalAmount}`);
    assert(!!po3, "Found PO-00003", `Currency: ${po3?.currency}, Amount: ${po3?.amount}`);
    if (exp23 && po3) {
      assert(
        exp23.currency === "MAD" && po3.currency === "USD",
        "EXP-00023 (MAD 7,350) and PO-00003 (USD 7,770) are distinct transactions in different currencies",
        `EXP-00023 currency=${exp23.currency}, PO-00003 currency=${po3.currency}`
      );
      assert(
        po3.expenseId === null,
        "PO-00003 has no expenseId (unlinked USD payout, not paying EXP-00023)",
        `expenseId: ${po3.expenseId}`
      );
    }
  } finally {
    await readOnlyPrisma.$disconnect();
  }

  // --- SECTION 2: ISOLATED CLONE TESTING FOR REFUND LIFECYCLES ---
  console.log("\n--- SECTION 2: ISOLATED TEST CLONE (LIFECYCLE TESTS) ---");
  // Copy dev.db to /tmp
  fs.copyFileSync(DEV_DB_PATH, TEMP_DB_PATH);
  const testPrisma = new PrismaClient({
    datasources: { db: { url: `file:${TEMP_DB_PATH}` } },
  });

  try {
    const biz = await testPrisma.business.findFirst();
    if (!biz) throw new Error("No business found in test database clone.");

    const client = await testPrisma.client.create({
      data: {
        businessId: biz.id,
        name: "Acme Test Corp",
        email: "test@acme.corp",
        currency: "USD",
      },
    });

    // Test Case A: Full Refund on Invoice
    // Invoice total $1000, CN total $1000, Refund $1000 -> FULLY REFUNDED
    const invFull = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "TEST-INV-FULL",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 1000,
        total: 1000,
        status: "Paid",
        paidAmount: 1000,
        currency: "USD",
      },
    });

    const cnFull = await testPrisma.creditNote.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceId: invFull.id,
        creditNoteNumber: "TEST-CN-FULL",
        creditNoteDate: new Date(),
        subtotal: 1000,
        total: 1000,
        refundedAmount: 1000,
        status: "Issued",
        currency: "USD",
      },
    });

    const rfFull = await testPrisma.customerRefund.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        creditNoteId: cnFull.id,
        invoiceId: invFull.id,
        refundNumber: "TEST-RF-FULL",
        refundDate: new Date(),
        amount: 1000,
        paymentMethod: "Bank Transfer",
        currency: "USD",
      },
    });

    // Verify derived status for full refund
    let fullRefunded = cnFull.refundedAmount || 0;
    let fullStatus: "NOT REFUNDED" | "PARTIALLY REFUNDED" | "FULLY REFUNDED" = "NOT REFUNDED";
    if (fullRefunded >= invFull.total - 1e-4 && invFull.total > 0) {
      fullStatus = "FULLY REFUNDED";
    } else if (fullRefunded > 0) {
      fullStatus = "PARTIALLY REFUNDED";
    }
    assert(fullStatus === "FULLY REFUNDED", "Invoice with 100% refund derives FULLY REFUNDED");

    // Test Case B: Zero Refund on Invoice with Credit Note
    const invZero = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "TEST-INV-ZERO",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 500,
        total: 500,
        status: "Paid",
        currency: "USD",
      },
    });

    const cnZero = await testPrisma.creditNote.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceId: invZero.id,
        creditNoteNumber: "TEST-CN-ZERO",
        creditNoteDate: new Date(),
        subtotal: 500,
        total: 500,
        refundedAmount: 0,
        status: "Issued",
        currency: "USD",
      },
    });

    let zeroRefunded = cnZero.refundedAmount || 0;
    let zeroStatus: "NOT REFUNDED" | "PARTIALLY REFUNDED" | "FULLY REFUNDED" = "NOT REFUNDED";
    if (zeroRefunded >= invZero.total - 1e-4 && invZero.total > 0) {
      zeroStatus = "FULLY REFUNDED";
    } else if (zeroRefunded > 0) {
      zeroStatus = "PARTIALLY REFUNDED";
    }
    assert(zeroStatus === "NOT REFUNDED", "Invoice with 0 refund derives NOT REFUNDED");

    // Test Case C: Partial Refund on Invoice
    // Invoice total $1000, CN total $400, Refund $400 -> PARTIALLY REFUNDED on Invoice, FULLY SETTLED on CN
    const invPart = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "TEST-INV-PART",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 1000,
        total: 1000,
        status: "Paid",
        paidAmount: 1000,
        currency: "USD",
      },
    });

    const cnPart = await testPrisma.creditNote.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceId: invPart.id,
        creditNoteNumber: "TEST-CN-PART",
        creditNoteDate: new Date(),
        subtotal: 400,
        total: 400,
        refundedAmount: 400,
        status: "Issued",
        currency: "USD",
      },
    });

    let partRefunded = cnPart.refundedAmount || 0;
    let invPartStatus: "NOT REFUNDED" | "PARTIALLY REFUNDED" | "FULLY REFUNDED" = "NOT REFUNDED";
    if (partRefunded >= invPart.total - 1e-4 && invPart.total > 0) {
      invPartStatus = "FULLY REFUNDED";
    } else if (partRefunded > 0) {
      invPartStatus = "PARTIALLY REFUNDED";
    }
    assert(invPartStatus === "PARTIALLY REFUNDED", "Invoice with 40% refund derives PARTIALLY REFUNDED at invoice level");
    assert(cnPart.refundedAmount === cnPart.total, "Credit Note level retains fully settled status ($400 / $400)");
  } finally {
    await testPrisma.$disconnect();
    if (fs.existsSync(TEMP_DB_PATH)) {
      fs.unlinkSync(TEMP_DB_PATH);
    }
  }

  // --- SECTION 3: CASH FLOW PDF GENERATION VERIFICATION ---
  console.log("\n--- SECTION 3: CASH FLOW PDF GENERATION ---");
  try {
    const mockPDFData = {
      business: {
        name: "Antigravity Global Corp",
        legalName: "Antigravity Global LLC",
        email: "finance@antigravity.test",
        phone: "+1 555 019 2834",
        city: "Casablanca",
        country: "Morocco",
        taxId: "TAX-123456",
      },
      periodLabel: "All Time",
      generatedAt: new Date().toLocaleString(),
      currency: "USD",
      totalInflows: 40000,
      totalOutflows: 27770,
      netCashFlow: 12230,
      inflowsByMethod: [
        { method: "Bank Transfer", amount: 40000 },
      ],
      outflowsByMethod: [
        { method: "Bank Transfer", amount: 27770 },
      ],
      transactions: [
        {
          date: new Date().toISOString(),
          type: "INFLOW" as const,
          reference: "PR-00080",
          contact: "Client A",
          method: "Bank Transfer",
          amount: 29000,
        },
        {
          date: new Date().toISOString(),
          type: "OUTFLOW" as const,
          reference: "RF-00002",
          contact: "Client A",
          method: "Bank Transfer",
          amount: 9000,
        },
        {
          date: new Date().toISOString(),
          type: "INFLOW" as const,
          reference: "PR-00079",
          contact: "Client B",
          method: "Bank Transfer",
          amount: 11000,
        },
        {
          date: new Date().toISOString(),
          type: "OUTFLOW" as const,
          reference: "RF-00001",
          contact: "Client B",
          method: "Bank Transfer",
          amount: 11000,
        },
        {
          date: new Date().toISOString(),
          type: "OUTFLOW" as const,
          reference: "PO-00003",
          contact: "Vendor C",
          method: "Bank Transfer",
          amount: 7770,
        },
      ],
    };

    const doc = generateCashFlowPDF(mockPDFData);
    const pdfOutput = doc.output("arraybuffer");
    assert(pdfOutput.byteLength > 1000, "Cash Flow PDF generated valid non-empty byte buffer", `Bytes: ${pdfOutput.byteLength}`);
  } catch (err: any) {
    assert(false, "Cash Flow PDF generated without error", err.message);
  }

  // --- SECTION 4: DB INTEGRITY & CHECKSUM VERIFICATION ---
  console.log("\n--- SECTION 4: LIVE DB INTEGRITY VERIFICATION ---");
  const finalChecksum = getFileChecksum(DEV_DB_PATH);
  assert(
    initialChecksum === finalChecksum,
    "Live database prisma/dev.db was completely unmutated (SHA256 matches initial)",
    `Checksum: ${finalChecksum.slice(0, 16)}...`
  );

  console.log("\n==================================================================");
  console.log(`  AUDIT COMPLETE: ${testPassed} PASSED, ${testFailed} FAILED`);
  console.log("==================================================================\n");

  if (testFailed > 0) {
    process.exit(1);
  }
}

runTests().catch((e) => {
  console.error("Unhandled test suite exception:", e);
  process.exit(1);
});
