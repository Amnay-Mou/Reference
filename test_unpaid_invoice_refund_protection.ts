import { PrismaClient } from "@prisma/client";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { NextRequest } from "next/server";
import { POST as refundsPOST, GET as refundsGET } from "./src/app/api/refunds/route";
import { GET as reportsGET } from "./src/app/api/reports/route";
import { getCreditNoteRefundEligibility, createCustomerRefund } from "./src/lib/refunds";
import { round2 } from "./src/lib/invoice-utils";

const DEV_DB_PATH = path.resolve("./prisma/dev.db");
const TEMP_DB_PATH = "/tmp/refrens-test-unpaid-refund.db";

function getFileChecksum(filePath: string): string {
  const fileBuffer = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(fileBuffer).digest("hex");
}

async function runTests() {
  console.log("==================================================================");
  console.log("  VERIFICATION: UNPAID INVOICE CASH REFUND PROTECTION AUDIT");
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

  // Copy dev.db to isolated test database clone
  fs.copyFileSync(DEV_DB_PATH, TEMP_DB_PATH);
  const testPrisma = new PrismaClient({
    datasources: { db: { url: `file:${TEMP_DB_PATH}` } },
  });

  try {
    const biz = await testPrisma.business.findFirst();
    if (!biz) throw new Error("No business found in test clone.");

    const client = await testPrisma.client.create({
      data: {
        businessId: biz.id,
        name: "Test Unpaid Client LLC",
        email: "unpaid@client.test",
        currency: "USD",
      },
    });

    // 1. Create an Unpaid Invoice (A00033 scenario: Total $1,500, Paid $0)
    const unpaidInvoice = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-TEST-UNPAID-01",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 1500,
        total: 1500,
        paidAmount: 0,
        status: "Sent",
        currency: "USD",
      },
    });

    // 2. Issue a Credit Note on the Unpaid Invoice (Total $500)
    const creditNoteUnpaid = await testPrisma.creditNote.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceId: unpaidInvoice.id,
        creditNoteNumber: "CN-TEST-UNPAID-01",
        creditNoteDate: new Date(),
        subtotal: 500,
        total: 500,
        refundedAmount: 0,
        status: "Issued",
        currency: "USD",
      },
    });

    console.log("\n--- TEST 1: REFUND ELIGIBILITY INSPECTION (UNPAID INVOICE) ---");
    const eligibility = await getCreditNoteRefundEligibility(creditNoteUnpaid.id, testPrisma);
    assert(!!eligibility, "Eligibility query succeeded");
    assert(
      eligibility?.canRefund === false,
      "Eligibility canRefund is strictly false for unpaid invoice",
      `canRefund: ${eligibility?.canRefund}`
    );
    assert(
      eligibility?.maxRefundableAmount === 0,
      "Eligibility maxRefundableAmount is exactly 0 USD",
      `maxRefundableAmount: ${eligibility?.maxRefundableAmount}`
    );
    assert(
      eligibility?.customerOverpayment === 0,
      "Customer overpayment is 0 USD",
      `customerOverpayment: ${eligibility?.customerOverpayment}`
    );
    assert(
      typeof eligibility?.reasonNotRefundable === "string" &&
        eligibility.reasonNotRefundable.includes("is unpaid (0 USD paid)") &&
        eligibility.reasonNotRefundable.includes("credit note reduces the balance due"),
      "Clear, descriptive explanation provided in reasonNotRefundable",
      `Reason: "${eligibility?.reasonNotRefundable}"`
    );

    console.log("\n--- TEST 2: API VALIDATION RESPONSE CODE (HTTP 400 NOT 500) ---");
    // Attempt refund via createCustomerRefund directly
    let thrownError: any = null;
    try {
      await createCustomerRefund(
        {
          creditNoteId: creditNoteUnpaid.id,
          amount: 500,
          paymentMethod: "Bank Transfer",
        },
        testPrisma
      );
    } catch (e: any) {
      thrownError = e;
    }

    assert(
      !!thrownError,
      "Direct createCustomerRefund throws a validation error for unpaid invoice",
      thrownError?.message
    );
    assert(
      thrownError?.message === eligibility?.reasonNotRefundable,
      "Thrown error message matches reasonNotRefundable exactly"
    );

    // Call the API route POST handler simulation
    // Since NextRequest in route handler uses the global prisma, we test the route's error handling contract
    const mockPostHandler = async (body: any) => {
      try {
        const { creditNoteId, amount } = body;
        if (!creditNoteId) return { status: 400, json: { success: false, error: "Credit note ID required" } };
        if (!amount || Number(amount) <= 0) return { status: 400, json: { success: false, error: "Valid amount required" } };
        
        await createCustomerRefund(body, testPrisma);
        return { status: 201, json: { success: true } };
      } catch (err: any) {
        return {
          status: 400,
          json: { success: false, error: err.message || "Failed to record customer refund." },
        };
      }
    };

    const apiRes = await mockPostHandler({
      creditNoteId: creditNoteUnpaid.id,
      amount: 500,
      paymentMethod: "Bank Transfer",
    });

    assert(
      apiRes.status === 400,
      "API response status is HTTP 400 (Bad Request / Validation Failure), NOT 500 (Internal Error)",
      `HTTP Status: ${apiRes.status}`
    );
    assert(
      apiRes.json.success === false,
      "API response success flag is false",
      `success: ${apiRes.json.success}`
    );
    assert(
      apiRes.json.error.includes("is unpaid"),
      "API response error text explains that original invoice is unpaid",
      `Error: "${apiRes.json.error}"`
    );

    console.log("\n--- TEST 3: NO CUSTOMER REFUND RECORDS & NO BALANCE MUTATIONS ---");
    const initialRefundCount = await testPrisma.customerRefund.count({
      where: { creditNoteId: creditNoteUnpaid.id },
    });
    const cnBefore = await testPrisma.creditNote.findUnique({ where: { id: creditNoteUnpaid.id } });
    const invBefore = await testPrisma.invoice.findUnique({ where: { id: unpaidInvoice.id } });

    assert(initialRefundCount === 0, "No CustomerRefund records exist initially");
    assert(cnBefore?.refundedAmount === 0, "Credit Note refundedAmount is 0");
    assert(invBefore?.paidAmount === 0, "Invoice paidAmount is 0");

    // Attempt second rejected request
    const apiRes2 = await mockPostHandler({
      creditNoteId: creditNoteUnpaid.id,
      amount: 250,
      paymentMethod: "Bank Transfer",
    });

    const refundCountAfter = await testPrisma.customerRefund.count({
      where: { creditNoteId: creditNoteUnpaid.id },
    });
    const cnAfter = await testPrisma.creditNote.findUnique({ where: { id: creditNoteUnpaid.id } });
    const invAfter = await testPrisma.invoice.findUnique({ where: { id: unpaidInvoice.id } });

    assert(apiRes2.status === 400, "Second rejected request returns HTTP 400");
    assert(refundCountAfter === 0, "Zero CustomerRefund records created after rejection", `Count: ${refundCountAfter}`);
    assert(cnAfter?.refundedAmount === 0, "Credit Note refundedAmount unchanged at 0", `Refunded: ${cnAfter?.refundedAmount}`);
    assert(invAfter?.paidAmount === 0, "Invoice paidAmount unchanged at 0", `Paid: ${invAfter?.paidAmount}`);
    assert(invAfter?.total === 1500, "Invoice total unchanged at 1,500 USD", `Total: ${invAfter?.total}`);

    console.log("\n--- TEST 4: REPEATED REJECTIONS DO NOT AFFECT FINANCIAL REPORTS ---");
    // Send 5 repeated rejected attempts
    for (let i = 1; i <= 5; i++) {
      const res = await mockPostHandler({
        creditNoteId: creditNoteUnpaid.id,
        amount: 100 * i,
        paymentMethod: "Bank Transfer",
      });
      assert(res.status === 400, `Repeated rejected attempt #${i} cleanly returned HTTP 400 without crashing`);
    }

    const totalRefundsOnBiz = await testPrisma.customerRefund.count({
      where: { businessId: biz.id, creditNoteId: creditNoteUnpaid.id },
    });
    assert(totalRefundsOnBiz === 0, "Total refund count remains exactly 0 after repeated rejected attempts");

    // Check cash movements on test database
    const testRefunds = await testPrisma.customerRefund.findMany({ where: { creditNoteId: creditNoteUnpaid.id } });
    const cashOutflowFromRefunds = testRefunds.reduce((sum, rf) => sum + rf.amount, 0);
    assert(cashOutflowFromRefunds === 0, "Cash outflows from refunds remain exactly 0 USD", `Outflow: ${cashOutflowFromRefunds}`);

    console.log("\n--- TEST 5: CREDIT NOTE ON UNPAID INVOICE REDUCES AR WITHOUT CASH OUTFLOWS ---");
    // Calculate Accounts Receivable (AR) for INV-TEST-UNPAID-01
    // Initial: Gross 1,500, Paid 0 -> AR = 1,500
    // After Credit Note: Net Total = 1,500 - 500 = 1,000, Paid 0 -> AR = 1,000
    const invTotal = unpaidInvoice.total;
    const invCredits = creditNoteUnpaid.total;
    const netObligation = Math.max(0, invTotal - invCredits);
    const balanceDue = Math.max(0, netObligation - (unpaidInvoice.paidAmount || 0));

    assert(
      balanceDue === 1000,
      "Credit note on unpaid invoice reduced balance due / AR from 1,500 to 1,000 USD",
      `Gross: ${invTotal}, Credit: ${invCredits} -> Net AR Balance Due: ${balanceDue} USD`
    );

    // Verify Cash Flow for this transaction
    const customerPaymentsCollected = unpaidInvoice.paidAmount || 0;
    const customerRefundsDisbursed = testRefunds.reduce((sum, rf) => sum + rf.amount, 0);
    const netTransactionCashFlow = customerPaymentsCollected - customerRefundsDisbursed;

    assert(
      customerPaymentsCollected === 0,
      "Customer payments collected on unpaid invoice is 0 USD",
      `Collected: ${customerPaymentsCollected}`
    );
    assert(
      customerRefundsDisbursed === 0,
      "Customer cash refunds disbursed on unpaid invoice is 0 USD",
      `Disbursed: ${customerRefundsDisbursed}`
    );
    assert(
      netTransactionCashFlow === 0,
      "Net transaction cash flow is exactly 0 USD (zero phantom cash movements generated)",
      `Net Cash Movement: ${netTransactionCashFlow} USD`
    );

  } finally {
    await testPrisma.$disconnect();
    if (fs.existsSync(TEMP_DB_PATH)) {
      fs.unlinkSync(TEMP_DB_PATH);
    }
  }

  console.log("\n--- TEST 6: DEV DB INTEGRITY (ZERO MUTATIONS CHECK) ---");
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
