import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import * as fs from "fs";
import * as crypto from "crypto";
import {
  calculateNextOccurrenceDate,
  previewUpcomingOccurrences,
  formatOccurrenceDateKey,
  createRecurringInvoice,
  updateRecurringInvoice,
  setRecurringInvoiceStatus,
  generateInvoiceForOccurrence,
  processDueRecurringInvoices,
  listRecurringInvoices,
  getRecurringInvoiceDetail,
} from "./src/lib/recurring-invoices";
import {
  MockEmailProvider,
  buildInvoiceEmailTemplate,
  sendInvoiceEmail,
  retryEmailDelivery,
  listEmailDeliveries,
} from "./src/lib/email-service";

const TEST_DB_PATH = "/tmp/refrens-test-phase9.db";
const TEST_DB_URL = `file:${TEST_DB_PATH}`;
const DEV_DB_PATH = "prisma/dev.db";
const EXPECTED_DEV_DB_HASH = "1d04cb4f2fdf3ecc50503dbeecd98e3164b282915eb6c8417d3dde7f2a306140";

function getDevDbChecksum(): string {
  if (!fs.existsSync(DEV_DB_PATH)) return "";
  const buf = fs.readFileSync(DEV_DB_PATH);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function runPhase9Tests() {
  console.log("================================================================================");
  console.log("PHASE 9: RECURRING INVOICE AUTOMATION & SCHEDULED EMAIL DELIVERY TEST SUITE");
  console.log("================================================================================");

  // 1. Verify Active Database Safety Baseline
  const initialDevDbHash = getDevDbChecksum();
  console.log("1. Baseline dev.db SHA256:", initialDevDbHash);
  assert(initialDevDbHash === EXPECTED_DEV_DB_HASH, `dev.db checksum mismatch! Expected ${EXPECTED_DEV_DB_HASH}, got ${initialDevDbHash}`);

  // 2. Prepare isolated SQLite DB
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }
  console.log("2. Provisioning isolated test DB at:", TEST_DB_PATH);
  execSync(`DATABASE_URL="${TEST_DB_URL}" npx prisma db push --skip-generate`, {
    stdio: "inherit",
  });

  const testPrisma = new PrismaClient({
    datasources: {
      db: { url: TEST_DB_URL },
    },
  });

  try {
    // -------------------------------------------------------------------------
    // TEST GROUP 1: CALENDAR ARITHMETIC & MONTH-END / LEAP-YEAR CLAMPING
    // -------------------------------------------------------------------------
    console.log("\n--- TEST GROUP 1: Calendar Arithmetic & Month-End / Leap-Year Clamping ---");

    // 1.1 Daily & Weekly
    const baseDay = new Date("2026-01-01T00:00:00Z");
    const nextDaily = calculateNextOccurrenceDate(baseDay, "DAILY", 3);
    assert(nextDaily.toISOString().slice(0, 10) === "2026-01-04", `Daily +3 days failed: got ${nextDaily.toISOString().slice(0, 10)}`);

    const nextWeekly = calculateNextOccurrenceDate(baseDay, "WEEKLY", 2);
    assert(nextWeekly.toISOString().slice(0, 10) === "2026-01-15", `Weekly +2 weeks failed: got ${nextWeekly.toISOString().slice(0, 10)}`);

    const nextBiweekly = calculateNextOccurrenceDate(baseDay, "BIWEEKLY", 1);
    assert(nextBiweekly.toISOString().slice(0, 10) === "2026-01-15", `Biweekly +1 failed: got ${nextBiweekly.toISOString().slice(0, 10)}`);

    // 1.2 Month-End Clamping: Jan 31 -> Feb 28 (non-leap 2026) -> Mar 31 (preserves anchor day 31)
    const jan31 = new Date("2026-01-31T00:00:00Z");
    const febNext = calculateNextOccurrenceDate(jan31, "MONTHLY", 1, 31);
    assert(febNext.toISOString().slice(0, 10) === "2026-02-28", `Jan 31 + 1 month should clamp to Feb 28: got ${febNext.toISOString().slice(0, 10)}`);

    const marNext = calculateNextOccurrenceDate(febNext, "MONTHLY", 1, 31);
    assert(marNext.toISOString().slice(0, 10) === "2026-03-31", `Feb 28 + 1 month with anchor 31 should restore to Mar 31: got ${marNext.toISOString().slice(0, 10)}`);

    const aprNext = calculateNextOccurrenceDate(marNext, "MONTHLY", 1, 31);
    assert(aprNext.toISOString().slice(0, 10) === "2026-04-30", `Mar 31 + 1 month with anchor 31 should clamp to Apr 30: got ${aprNext.toISOString().slice(0, 10)}`);

    // 1.3 Leap Year Clamping: Feb 29, 2024 -> Annual recurrence in 2025 (non-leap) -> 2028 (leap)
    const leapFeb29 = new Date("2024-02-29T00:00:00Z");
    const year2025 = calculateNextOccurrenceDate(leapFeb29, "ANNUAL", 1, 29);
    assert(year2025.toISOString().slice(0, 10) === "2025-02-28", `Feb 29, 2024 + 1 year should clamp to Feb 28, 2025: got ${year2025.toISOString().slice(0, 10)}`);

    const year2028 = calculateNextOccurrenceDate(leapFeb29, "ANNUAL", 4, 29);
    assert(year2028.toISOString().slice(0, 10) === "2028-02-29", `Feb 29, 2024 + 4 years should be Feb 29, 2028: got ${year2028.toISOString().slice(0, 10)}`);

    // 1.4 Preview Occurrences
    const previews = previewUpcomingOccurrences({
      startDate: "2026-01-31",
      frequency: "MONTHLY",
      interval: 1,
      count: 5,
    });
    assert(previews.length === 5, `Expected 5 preview occurrences, got ${previews.length}`);
    const previewDates = previews.map((d) => d.toISOString().slice(0, 10));
    assert(previewDates[0] === "2026-01-31", `Preview 0 should be 2026-01-31, got ${previewDates[0]}`);
    assert(previewDates[1] === "2026-02-28", `Preview 1 should be 2026-02-28, got ${previewDates[1]}`);
    assert(previewDates[2] === "2026-03-31", `Preview 2 should be 2026-03-31, got ${previewDates[2]}`);
    assert(previewDates[3] === "2026-04-30", `Preview 3 should be 2026-04-30, got ${previewDates[3]}`);
    assert(previewDates[4] === "2026-05-31", `Preview 4 should be 2026-05-31, got ${previewDates[4]}`);
    console.log("✓ Calendar arithmetic, leap year safety, and month-end clamping verified.");

    // -------------------------------------------------------------------------
    // TEST GROUP 2: RECURRING PROFILE CREATION & FINANCIAL TOTALS REUSE
    // -------------------------------------------------------------------------
    console.log("\n--- TEST GROUP 2: Profile Creation & Financial Totals Reuse ---");

    // Seed Business and Client
    const business = await testPrisma.business.create({
      data: {
        id: "biz_test_recurring",
        name: "Acme Cloud Services Ltd",
        email: "billing@acmecloud.com",
        phone: "+212 522 000000",
        address: "123 Tech Boulevard",
        city: "Casablanca",
        country: "Morocco",
        taxId: "ICE-123456789012345",
        currency: "MAD",
        invoicePrefix: "REC",
        paymentDueDays: 14,
      },
    });

    const client = await testPrisma.client.create({
      data: {
        id: "client_recurring_1",
        businessId: business.id,
        name: "Global Logistics Maroc",
        contactPerson: "Karim Bennani",
        email: "karim@globallogistics.ma",
        phone: "+212 600 112233",
        address: "45 Port Zone",
        city: "Casablanca",
        country: "Morocco",
        taxId: "ICE-987654321098765",
        currency: "MAD",
      },
    });

    const product = await testPrisma.product.create({
      data: {
        id: "prod_server_hosting",
        businessId: business.id,
        name: "Dedicated Cloud Server XL",
        sku: "SRV-XL-01",
        category: "Cloud Hosting",
        unit: "Units",
        sellingPrice: 2500,
        purchaseCost: 1200,
        taxRate: 20,
        stockQuantity: 100,
      },
    });

    // Create recurring invoice profile with 2 items, 10% flat discount, and autoSendEmail
    const recurringProfile = await createRecurringInvoice(
      {
        businessId: business.id,
        clientId: client.id,
        profileName: "Monthly Cloud Infrastructure & SLA Retainer",
        frequency: "MONTHLY",
        interval: 1,
        startDate: "2026-02-01T00:00:00Z",
        maxOccurrences: 12,
        currency: "MAD",
        discountType: "PERCENT",
        discountValue: 10,
        paymentDueDays: 15,
        notes: "Monthly recurring retainer invoice.",
        terms: "Payment due within 15 days of invoice date.",
        autoSendEmail: true,
        emailSubject: "Your Monthly Cloud Infrastructure Invoice",
        emailBody: "Thank you for partnering with Acme Cloud Services.",
        recipientEmail: "karim@globallogistics.ma",
        items: [
          {
            productId: product.id,
            description: "Dedicated Cloud Server XL - Monthly",
            quantity: 2,
            unit: "Units",
            rate: 2500,
            taxRate: 20,
            discount: 0,
          },
          {
            description: "24/7 Enterprise SLA Support Retainer",
            quantity: 1,
            unit: "Hours",
            rate: 1000,
            taxRate: 20,
            discount: 0,
          },
        ],
      },
      testPrisma
    );

    // Verify Financial Calculations:
    // Item 1: 2 * 2500 = 5000, Tax 20% = 1000
    // Item 2: 1 * 1000 = 1000, Tax 20% = 200
    // Subtotal: 6000
    // Discount 10%: 600
    // Item-level tax total: 1200
    // Grand Total: 6000 - 600 + 1200 = 6600
    assert(recurringProfile.subtotal === 6000, `Expected subtotal 6000, got ${recurringProfile.subtotal}`);
    assert(recurringProfile.discountTotal === 600, `Expected discount 600, got ${recurringProfile.discountTotal}`);
    assert(recurringProfile.taxTotal === 1200, `Expected taxTotal 1200, got ${recurringProfile.taxTotal}`);
    assert(recurringProfile.total === 6600, `Expected total 6600, got ${recurringProfile.total}`);
    assert(recurringProfile.occurrencesCount === 0, `Initial occurrencesCount should be 0`);
    assert(recurringProfile.status === "Active", `Initial status should be Active`);
    assert(recurringProfile.items.length === 2, `Expected 2 recurring items`);
    console.log("✓ Profile created with accurate financial calculation reuse (Subtotal: 6000, Tax: 1200, Total: 6600 MAD).");

    // -------------------------------------------------------------------------
    // TEST GROUP 3: OCCURRENCE GENERATION & TRANSACTIONAL IDEMPOTENCY
    // -------------------------------------------------------------------------
    console.log("\n--- TEST GROUP 3: Occurrence Generation & Transactional Idempotency ---");

    const occurrenceDate = new Date("2026-02-01T00:00:00Z");
    const genResult = await generateInvoiceForOccurrence(recurringProfile.id, occurrenceDate, testPrisma);

    assert(genResult.success === true, "Generation for occurrence 1 should succeed");
    assert(Boolean(genResult.invoice), "Invoice must be created");
    assert(genResult.occurrence.status === "SUCCESS", "Occurrence status must be SUCCESS");
    assert(genResult.occurrence.occurrenceNumber === 1, "Occurrence number must be 1");

    const createdInvoice = genResult.invoice;
    assert(createdInvoice.recurringInvoiceId === recurringProfile.id, "Invoice must be linked to recurring profile");
    assert(createdInvoice.total === 6600, `Invoice total should be 6600, got ${createdInvoice.total}`);
    assert(createdInvoice.items.length === 2, `Invoice should have 2 items, got ${createdInvoice.items.length}`);
    console.log(`✓ Generated Invoice #${createdInvoice.invoiceNumber} for Occurrence 1.`);

    // Check profile advanced
    const updatedProfile = await testPrisma.recurringInvoice.findUnique({
      where: { id: recurringProfile.id },
    });
    assert(updatedProfile?.occurrencesCount === 1, `occurrencesCount should now be 1, got ${updatedProfile?.occurrencesCount}`);
    assert(
      updatedProfile?.nextRunDate.toISOString().slice(0, 10) === "2026-03-01",
      `nextRunDate should advance to 2026-03-01, got ${updatedProfile?.nextRunDate.toISOString().slice(0, 10)}`
    );

    // TEST IDEMPOTENCY: Re-running the EXACT same occurrence date must NOT create duplicate invoice
    console.log("Testing strict idempotency for same occurrence date...");
    const invoiceCountBefore = await testPrisma.invoice.count();
    const idempResult = await generateInvoiceForOccurrence(recurringProfile.id, occurrenceDate, testPrisma);

    assert(idempResult.success === true, "Idempotent re-run should report success");
    assert(idempResult.skipped === true, "Idempotent re-run must be marked skipped");
    assert(idempResult.invoice.id === createdInvoice.id, "Must return existing invoice ID");

    const invoiceCountAfter = await testPrisma.invoice.count();
    assert(invoiceCountBefore === invoiceCountAfter, `Invoice count must NOT change! Before: ${invoiceCountBefore}, After: ${invoiceCountAfter}`);
    console.log("✓ Strict idempotency confirmed: Re-executing occurrence returned existing invoice without duplicate creation.");

    // -------------------------------------------------------------------------
    // TEST GROUP 4: OCCURRENCE LIMITS & AUTO-COMPLETION
    // -------------------------------------------------------------------------
    console.log("\n--- TEST GROUP 4: Occurrence Limits & Lifecycle Completion ---");

    // Create a 2-occurrence limited profile
    const limitedProfile = await createRecurringInvoice(
      {
        businessId: business.id,
        clientId: client.id,
        profileName: "Bi-Weekly Limited Audit Retainer",
        frequency: "BIWEEKLY",
        startDate: "2026-03-01T00:00:00Z",
        maxOccurrences: 2,
        items: [
          {
            description: "Security Audit Sprint",
            quantity: 1,
            unit: "Units",
            rate: 5000,
          },
        ],
      },
      testPrisma
    );

    // Occurrence 1
    const occ1 = await generateInvoiceForOccurrence(limitedProfile.id, "2026-03-01T00:00:00Z", testPrisma);
    assert(occ1.success, "Occurrence 1 must succeed");
    const profAfterOcc1 = await testPrisma.recurringInvoice.findUnique({ where: { id: limitedProfile.id } });
    assert(profAfterOcc1?.status === "Active", "Profile should still be Active after 1 of 2 occurrences");

    // Occurrence 2
    const occ2 = await generateInvoiceForOccurrence(limitedProfile.id, "2026-03-15T00:00:00Z", testPrisma);
    assert(occ2.success, "Occurrence 2 must succeed");
    const profAfterOcc2 = await testPrisma.recurringInvoice.findUnique({ where: { id: limitedProfile.id } });
    assert(profAfterOcc2?.status === "Completed", `Profile should now be Completed after reaching maxOccurrences (2), got: ${profAfterOcc2?.status}`);

    // Occurrence 3 attempt on completed profile
    const occ3 = await generateInvoiceForOccurrence(limitedProfile.id, "2026-03-29T00:00:00Z", testPrisma);
    assert(occ3.success === false, "Occurrence 3 should not generate invoice on completed profile");
    assert(occ3.skipped === true, "Occurrence 3 should be skipped");
    console.log("✓ Occurrence limits successfully auto-transition profile to Completed.");

    // -------------------------------------------------------------------------
    // TEST GROUP 5: MULTI-WORKER LEASE LOCKING & BATCH PROCESSOR
    // -------------------------------------------------------------------------
    console.log("\n--- TEST GROUP 5: Multi-Worker Lease Locking & Batch Processing ---");

    // Create profile due now
    const pastDate = new Date("2026-01-10T00:00:00Z");
    const batchProfile = await createRecurringInvoice(
      {
        businessId: business.id,
        clientId: client.id,
        profileName: "Scheduled Automated Cloud Maintenance",
        frequency: "MONTHLY",
        startDate: pastDate,
        items: [
          {
            description: "Managed Maintenance Package",
            quantity: 1,
            unit: "Units",
            rate: 1500,
            taxRate: 20,
          },
        ],
      },
      testPrisma
    );

    // Simulate dry-run
    const dryRunResult = await processDueRecurringInvoices(
      {
        now: "2026-01-15T00:00:00Z",
        businessId: business.id,
        dryRun: true,
      },
      testPrisma
    );
    assert(dryRunResult.processed >= 1, `Dry run should find at least 1 due profile, found: ${dryRunResult.processed}`);
    assert(dryRunResult.results.some((r) => r.profileId === batchProfile.id), "Dry run results must contain batchProfile");

    // Simulate active lock by another worker
    await testPrisma.recurringInvoice.update({
      where: { id: batchProfile.id },
      data: {
        lockExpiresAt: new Date(Date.now() + 10 * 60 * 1000), // Locked for next 10 mins
      },
    });

    // Worker 2 attempts processing while lock is active
    const lockedRunResult = await processDueRecurringInvoices(
      {
        now: "2026-01-15T00:00:00Z",
        businessId: business.id,
      },
      testPrisma
    );
    // Profile should have been skipped due to active lease lock
    assert(
      !lockedRunResult.results.some((r) => r.profileId === batchProfile.id && r.success),
      "Locked profile must NOT be processed while lease is active"
    );
    console.log("✓ Multi-worker lease locking successfully prevents concurrent execution.");

    // Clear lease lock to simulate expiration, then process
    await testPrisma.recurringInvoice.update({
      where: { id: batchProfile.id },
      data: { lockExpiresAt: null },
    });

    const activeBatchResult = await processDueRecurringInvoices(
      {
        now: "2026-01-15T00:00:00Z",
        businessId: business.id,
      },
      testPrisma
    );
    assert(
      activeBatchResult.results.some((r) => r.profileId === batchProfile.id && r.success),
      "Profile should be processed once lock is cleared"
    );
    console.log("✓ Batch processor successfully acquired lease and processed due recurring invoice.");

    // -------------------------------------------------------------------------
    // TEST GROUP 6: EMAIL DELIVERY INTEGRATION & AUDIT RECORDS
    // -------------------------------------------------------------------------
    console.log("\n--- TEST GROUP 6: Email Delivery Integration & Audit Records ---");

    MockEmailProvider.clearHistory();

    // 6.1 Test buildInvoiceEmailTemplate
    const templates = buildInvoiceEmailTemplate({
      businessName: business.name,
      clientName: client.name,
      invoiceNumber: createdInvoice.invoiceNumber,
      invoiceDate: createdInvoice.invoiceDate,
      dueDate: createdInvoice.dueDate,
      currency: "MAD",
      total: 6600,
      customBody: "Special instructions for bank transfer.",
    });
    assert(templates.subject.includes(createdInvoice.invoiceNumber), "Subject must include invoice number");
    assert(templates.plainText.includes("MAD 6,600"), "Plain text must contain amount");
    assert(templates.html.includes("Special instructions for bank transfer"), "HTML must contain custom body");

    // 6.2 Test sendInvoiceEmail with MockEmailProvider & PDF attachment
    const emailResult = await sendInvoiceEmail(
      createdInvoice.id,
      {
        recurringInvoiceId: recurringProfile.id,
        recipientEmail: "karim@globallogistics.ma",
        subject: "Invoice Notification",
        body: "Attached is your official invoice.",
      },
      testPrisma
    );

    assert(emailResult.success === true, "sendInvoiceEmail must succeed");
    assert(emailResult.deliveryRecord.status === "MOCK_SENT", `Delivery record status should be MOCK_SENT, got ${emailResult.deliveryRecord.status}`);
    assert(emailResult.deliveryRecord.recipient === "karim@globallogistics.ma", "Recipient must match");

    // Verify in-memory history of MockEmailProvider
    const sentHistory = MockEmailProvider.getHistory();
    assert(sentHistory.length === 1, `MockEmailProvider history should have 1 item, got ${sentHistory.length}`);
    assert(sentHistory[0].to === "karim@globallogistics.ma", "Sent email recipient must match");
    assert(Boolean(sentHistory[0].attachments && sentHistory[0].attachments.length === 1), "Email must have 1 PDF attachment");
    assert(Boolean(sentHistory[0].attachments?.[0]?.filename.endsWith(".pdf")), "Attachment must be a PDF file");
    console.log("✓ Email dispatched via MockEmailProvider with generated jsPDF attachment.");

    // 6.3 Test retryEmailDelivery
    const retryRes = await retryEmailDelivery(emailResult.deliveryRecord.id, testPrisma);
    assert(retryRes.success === true, "retryEmailDelivery on already sent record should report success safely");

    // 6.4 Test listEmailDeliveries
    const deliveries = await listEmailDeliveries(business.id, {}, testPrisma);
    assert(deliveries.length >= 1, `Must list at least 1 email delivery record, got ${deliveries.length}`);
    console.log("✓ Email audit logs and retry functionality verified.");

    // -------------------------------------------------------------------------
    // TEST GROUP 7: PROFILE UPDATE & QUERY METHODS
    // -------------------------------------------------------------------------
    console.log("\n--- TEST GROUP 7: Profile Update, Status Transitions, and Queries ---");

    // Pause profile
    const paused = await setRecurringInvoiceStatus(recurringProfile.id, "Paused", testPrisma);
    assert(paused.status === "Paused", "Status should be Paused");

    // Resume profile
    const resumed = await setRecurringInvoiceStatus(recurringProfile.id, "Active", testPrisma);
    assert(resumed.status === "Active", "Status should be Active");

    // Update profile line items & terms
    const updated = await updateRecurringInvoice(
      recurringProfile.id,
      {
        profileName: "Updated Monthly Retainer (Phase 9)",
        notes: "Updated billing notes.",
        discountValue: 15, // Change discount from 10% to 15%
        items: [
          {
            description: "Dedicated Cloud Server XL - Updated",
            quantity: 3,
            unit: "Units",
            rate: 2500,
            taxRate: 20,
          },
        ],
      },
      testPrisma
    );

    // 3 * 2500 = 7500. Discount 15% = 1125. Subtotal: 7500, DiscountTotal: 1125, Tax 20%: 1500, Total: 7500 - 1125 + 1500 = 7875
    assert(updated.subtotal === 7500, `Expected updated subtotal 7500, got ${updated.subtotal}`);
    assert(updated.discountTotal === 1125, `Expected updated discount 1125, got ${updated.discountTotal}`);
    assert(updated.taxTotal === 1500, `Expected updated tax 1500, got ${updated.taxTotal}`);
    assert(updated.total === 7875, `Expected updated total 7875, got ${updated.total}`);

    // Query detail
    const detail = await getRecurringInvoiceDetail(recurringProfile.id, testPrisma);
    assert(detail !== null, "Detail must not be null");
    assert(detail.occurrences.length >= 1, "Detail should include occurrences");

    // Query list
    const listRes = await listRecurringInvoices(business.id, { search: "Updated Monthly" }, testPrisma);
    assert(listRes.length === 1, `List search should find 1 profile, found ${listRes.length}`);
    console.log("✓ Profile updates, status transitions, recalculations, and detail queries verified.");

    // -------------------------------------------------------------------------
    // TEST GROUP 8: ACTIVE DATABASE SAFETY VERIFICATION
    // -------------------------------------------------------------------------
    console.log("\n--- TEST GROUP 8: Active Database Baseline Safety Verification ---");
    const finalDevDbHash = getDevDbChecksum();
    console.log("Final dev.db SHA256:", finalDevDbHash);
    assert(finalDevDbHash === EXPECTED_DEV_DB_HASH, `CRITICAL SAFETY VIOLATION: dev.db was altered during tests! Expected ${EXPECTED_DEV_DB_HASH}, got ${finalDevDbHash}`);
    console.log("✓ Active dev.db SHA-256 is 100% untouched and matches baseline perfectly.");

    console.log("\n================================================================================");
    console.log("✅ ALL PHASE 9 TEST SUITES PASSED SUCCESSFULLY (8/8 TEST GROUPS)");
    console.log("================================================================================");
  } finally {
    await testPrisma.$disconnect();
    if (fs.existsSync(TEST_DB_PATH)) {
      fs.unlinkSync(TEST_DB_PATH);
    }
  }
}

runPhase9Tests().catch((err) => {
  console.error("❌ TEST SUITE FAILED:", err);
  process.exit(1);
});
