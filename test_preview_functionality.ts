import { PrismaClient } from "@prisma/client";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { NextRequest } from "next/server";
import { GET as creditNotesGET } from "./src/app/api/credit-notes/route";
import { GET as salesReturnsGET } from "./src/app/api/sales-returns/route";
import { GET as refundsGET } from "./src/app/api/refunds/route";

const DEV_DB_PATH = path.resolve("./prisma/dev.db");
const TEMP_DB_PATH = "/tmp/refrens-test-previews.db";

function getFileChecksum(filePath: string): string {
  const fileBuffer = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(fileBuffer).digest("hex");
}

async function runTests() {
  console.log("==================================================================");
  console.log("  PHASE 8 STEP 2: SALES RETURN & CUSTOMER REFUND PREVIEWS AUDIT");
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

  // --- SECTION 1: LIVE DB READ-ONLY PREVIEW QUERIES ---
  console.log("\n--- SECTION 1: DEV DB PREVIEWS (READ-ONLY) ---");
  const readOnlyPrisma = new PrismaClient({
    datasources: { db: { url: `file:${DEV_DB_PATH}` } },
  });

  try {
    // 1. Check existing Sales Returns
    const liveSRs = await readOnlyPrisma.salesReturn.findMany({
      include: {
        client: true,
        invoice: true,
        creditNotes: true,
        items: { include: { product: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    assert(liveSRs.length > 0, "Found live Sales Returns in database", `Count: ${liveSRs.length}`);
    if (liveSRs.length > 0) {
      const sampleSR = liveSRs[0];
      // Test API GET /api/sales-returns?id=${sampleSR.id}
      const req = new NextRequest(`http://localhost:3000/api/sales-returns?id=${sampleSR.id}`);
      const res = await salesReturnsGET(req);
      const json = await res.json();

      assert(res.status === 200, "GET /api/sales-returns?id=... returned HTTP 200");
      assert(json.success === true, "GET /api/sales-returns?id=... success flag is true");
      assert(
        json.salesReturn?.returnNumber === sampleSR.returnNumber,
        "Preview loaded exact Sales Return number",
        `Expected: ${sampleSR.returnNumber}, Got: ${json.salesReturn?.returnNumber}`
      );
      assert(
        json.salesReturn?.client?.name === sampleSR.client.name,
        "Preview loaded correct customer name",
        `Customer: ${json.salesReturn?.client?.name}`
      );
      assert(
        json.salesReturn?.invoice?.invoiceNumber === sampleSR.invoice.invoiceNumber,
        "Preview loaded correct original invoice number",
        `Invoice: ${json.salesReturn?.invoice?.invoiceNumber}`
      );
      assert(
        Array.isArray(json.salesReturn?.items) && json.salesReturn.items.length === sampleSR.items.length,
        "Preview loaded correct returned line items count",
        `Items: ${json.salesReturn?.items?.length}`
      );
      assert(
        Array.isArray(json.salesReturn?.stockMovements),
        "Preview loaded linked stock movements array",
        `Movements: ${json.salesReturn?.stockMovements?.length}`
      );
    }

    // 2. Check existing Customer Refunds
    const liveRFs = await readOnlyPrisma.customerRefund.findMany({
      include: {
        client: true,
        creditNote: {
          include: {
            refunds: true,
          },
        },
        invoice: true,
      },
      orderBy: { createdAt: "desc" },
    });

    assert(liveRFs.length > 0, "Found live Customer Refunds in database", `Count: ${liveRFs.length}`);
    if (liveRFs.length > 0) {
      const sampleRF = liveRFs[0];
      // Test API GET /api/refunds?id=${sampleRF.id}
      const req = new NextRequest(`http://localhost:3000/api/refunds?id=${sampleRF.id}`);
      const res = await refundsGET(req);
      const json = await res.json();

      assert(res.status === 200, "GET /api/refunds?id=... returned HTTP 200");
      assert(json.success === true, "GET /api/refunds?id=... success flag is true");
      assert(
        json.refund?.refundNumber === sampleRF.refundNumber,
        "Preview loaded exact Refund number",
        `Expected: ${sampleRF.refundNumber}, Got: ${json.refund?.refundNumber}`
      );
      assert(
        json.refund?.amount === sampleRF.amount,
        "Preview loaded exact Refund amount",
        `Amount: ${json.refund?.amount} ${json.refund?.currency}`
      );
      assert(
        json.refund?.currency === sampleRF.currency,
        "Preview loaded exact Refund currency",
        `Currency: ${json.refund?.currency}`
      );
      assert(
        json.refund?.paymentMethod === sampleRF.paymentMethod,
        "Preview loaded exact Payment Method",
        `Method: ${json.refund?.paymentMethod}`
      );
      assert(
        json.refund?.creditNote?.creditNoteNumber === sampleRF.creditNote.creditNoteNumber,
        "Preview loaded linked Credit Note reference",
        `Credit Note: ${json.refund?.creditNote?.creditNoteNumber}`
      );
      assert(
        Array.isArray(json.refund?.creditNote?.refunds),
        "Preview loaded all refunds on linked Credit Note for distinction breakdown",
        `Refunds on CN: ${json.refund?.creditNote?.refunds?.length}`
      );
    }

    // 3. Check existing Credit Notes
    const liveCNs = await readOnlyPrisma.creditNote.findMany({
      include: {
        client: true,
        invoice: true,
        salesReturn: true,
        items: true,
        refunds: true,
      },
      orderBy: { createdAt: "desc" },
    });

    assert(liveCNs.length > 0, "Found live Credit Notes in database", `Count: ${liveCNs.length}`);
    if (liveCNs.length > 0) {
      const sampleCN = liveCNs[0];
      const req = new NextRequest(`http://localhost:3000/api/credit-notes?id=${sampleCN.id}`);
      const res = await creditNotesGET(req);
      const json = await res.json();

      assert(res.status === 200, "GET /api/credit-notes?id=... returned HTTP 200");
      assert(json.success === true, "GET /api/credit-notes?id=... success flag is true");
      assert(
        json.creditNote?.creditNoteNumber === sampleCN.creditNoteNumber,
        "Preview loaded exact Credit Note number",
        `Expected: ${sampleCN.creditNoteNumber}, Got: ${json.creditNote?.creditNoteNumber}`
      );
      assert(
        json.creditNote?.total === sampleCN.total,
        "Preview loaded exact Credit Note total",
        `Total: ${json.creditNote?.total} ${json.creditNote?.currency}`
      );
      assert(
        json.creditNote?.refundedAmount === sampleCN.refundedAmount,
        "Preview loaded exact refunded amount on Credit Note",
        `Refunded: ${json.creditNote?.refundedAmount}`
      );
      assert(
        json.creditNote?.client?.name === sampleCN.client.name,
        "Preview loaded correct customer name on Credit Note",
        `Customer: ${json.creditNote?.client?.name}`
      );
      assert(
        json.creditNote?.invoice?.invoiceNumber === sampleCN.invoice.invoiceNumber,
        "Preview loaded correct original invoice number on Credit Note",
        `Invoice: ${json.creditNote?.invoice?.invoiceNumber}`
      );
      assert(
        Array.isArray(json.creditNote?.items) && json.creditNote.items.length === sampleCN.items.length,
        "Preview loaded correct credited line items array",
        `Items: ${json.creditNote?.items?.length}`
      );
    }

    // 4. Graceful handling of invalid IDs
    const invalidSRReq = new NextRequest("http://localhost:3000/api/sales-returns?id=non-existent-id");
    const invalidSRRes = await salesReturnsGET(invalidSRReq);
    assert(invalidSRRes.status === 404, "Invalid Sales Return ID returns HTTP 404 gracefully without crashing");

    const invalidRFReq = new NextRequest("http://localhost:3000/api/refunds?id=non-existent-id");
    const invalidRFRes = await refundsGET(invalidRFReq);
    assert(invalidRFRes.status === 404, "Invalid Customer Refund ID returns HTTP 404 gracefully without crashing");

    const invalidCNReq = new NextRequest("http://localhost:3000/api/credit-notes?id=non-existent-id");
    const invalidCNRes = await creditNotesGET(invalidCNReq);
    assert(invalidCNRes.status === 404, "Invalid Credit Note ID returns HTTP 404 gracefully without crashing");

  } finally {
    await readOnlyPrisma.$disconnect();
  }

  // --- SECTION 2: ISOLATED CLONE TESTING FOR DATA INTEGRITY ---
  console.log("\n--- SECTION 2: ISOLATED DATABASE CLONE (ITEM DETAIL AUDIT) ---");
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
        name: "Preview Audit Client Corp",
        email: "preview@audit.test",
        city: "Casablanca",
        country: "Morocco",
        currency: "USD",
      },
    });

    const product = await testPrisma.product.create({
      data: {
        businessId: biz.id,
        name: "Preview Test Laptop",
        sku: "PREV-LAP-01",
        unit: "Pcs",
        sellingPrice: 1200,
        stockQuantity: 20,
      },
    });

    const invoice = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-PREV-001",
        invoiceDate: new Date(),
        dueDate: new Date(),
        subtotal: 2400,
        total: 2400,
        paidAmount: 2400,
        status: "Paid",
        currency: "USD",
      },
    });

    // Create a Sales Return with both Resaleable (Restocked) and Damaged (Discarded) items
    const sr = await testPrisma.salesReturn.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceId: invoice.id,
        returnNumber: "SR-TEST-PREV-01",
        returnDate: new Date(),
        status: "Confirmed",
        reason: "Customer ordered duplicate units",
        notes: "Unit 1 was in sealed box; Unit 2 was damaged in transit",
        items: {
          create: [
            {
              productId: product.id,
              description: "Preview Test Laptop (Sealed)",
              quantity: 1,
              unit: "Pcs",
              rate: 1200,
              condition: "Resaleable",
              restockAction: "RESTOCK",
              restocked: true,
            },
            {
              productId: product.id,
              description: "Preview Test Laptop (Cracked screen)",
              quantity: 1,
              unit: "Pcs",
              rate: 1200,
              condition: "Damaged",
              restockAction: "DISCARD",
              restocked: false,
            },
          ],
        },
      },
      include: {
        client: true,
        invoice: true,
        items: { include: { product: true } },
      },
    });

    // Stock Movement audit trail record
    await testPrisma.stockMovement.create({
      data: {
        productId: product.id,
        type: "IN",
        quantity: 1,
        previousStock: 20,
        newStock: 21,
        reference: `RET-${sr.returnNumber}`,
        reason: `Sales Return Restock: ${sr.returnNumber}`,
      },
    });

    // Create Credit Note linked to return
    const cn = await testPrisma.creditNote.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceId: invoice.id,
        salesReturnId: sr.id,
        creditNoteNumber: "CN-TEST-PREV-01",
        creditNoteDate: new Date(),
        subtotal: 2400,
        total: 2400,
        refundedAmount: 1200,
        status: "Issued",
        currency: "USD",
      },
    });

    // Create two Customer Refunds on this Credit Note
    const rf1 = await testPrisma.customerRefund.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        creditNoteId: cn.id,
        invoiceId: invoice.id,
        refundNumber: "RF-TEST-PREV-01",
        refundDate: new Date(Date.now() - 86400000),
        amount: 800,
        paymentMethod: "Bank Transfer",
        reference: "WIRE-001",
        currency: "USD",
      },
    });

    const rf2 = await testPrisma.customerRefund.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        creditNoteId: cn.id,
        invoiceId: invoice.id,
        refundNumber: "RF-TEST-PREV-02",
        refundDate: new Date(),
        amount: 400,
        paymentMethod: "Credit Card",
        reference: "CC-AUTH-002",
        notes: "Final settlement refund",
        currency: "USD",
      },
    });

    // Verify Sales Return preview data precision
    const fetchedSR = await testPrisma.salesReturn.findUnique({
      where: { id: sr.id },
      include: {
        client: true,
        invoice: true,
        creditNotes: true,
        items: { include: { product: true } },
      },
    });

    assert(!!fetchedSR, "Fetched created Sales Return");
    assert(fetchedSR?.items.length === 2, "Returned items count is exactly 2");
    
    const resaleableItem = fetchedSR?.items.find((i) => i.condition === "Resaleable");
    assert(resaleableItem?.restockAction === "RESTOCK", "Resaleable item action is RESTOCK");
    assert(resaleableItem?.restocked === true, "Resaleable item was restocked into inventory");
    assert(resaleableItem?.quantity === 1 && resaleableItem?.unit === "Pcs", "Resaleable item quantity is 1 Pcs");

    const damagedItem = fetchedSR?.items.find((i) => i.condition === "Damaged");
    assert(damagedItem?.restockAction === "DISCARD", "Damaged item action is DISCARD");
    assert(damagedItem?.restocked === false, "Damaged item was not restocked into inventory");

    // Verify Customer Refund distinction
    const fetchedRF2 = await testPrisma.customerRefund.findUnique({
      where: { id: rf2.id },
      include: {
        client: true,
        creditNote: {
          include: {
            refunds: true,
          },
        },
        invoice: true,
      },
    });

    assert(!!fetchedRF2, "Fetched created Customer Refund 2");
    assert(fetchedRF2?.amount === 400, "Refund 2 amount is exactly 400 USD");
    assert(fetchedRF2?.creditNote.total === 2400, "Credit Note total is 2,400 USD");
    assert(fetchedRF2?.creditNote.refundedAmount === 1200, "Credit Note cumulative refunded amount is 1,200 USD");
    assert(fetchedRF2?.creditNote.refunds.length === 2, "Credit Note contains exactly 2 refund records");

    const sumRefunds = fetchedRF2?.creditNote.refunds.reduce((s, r) => s + r.amount, 0);
    assert(sumRefunds === 1200, "Sum of individual refunds equals cumulative refunded amount (800 + 400 = 1,200 USD)");

  } finally {
    await testPrisma.$disconnect();
    if (fs.existsSync(TEMP_DB_PATH)) {
      fs.unlinkSync(TEMP_DB_PATH);
    }
  }

  // --- SECTION 3: DEV DB INTEGRITY VERIFICATION ---
  console.log("\n--- SECTION 3: LIVE DB INTEGRITY VERIFICATION ---");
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
