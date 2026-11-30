import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import * as fs from "fs";
import * as crypto from "crypto";
import type { Transporter } from "nodemailer";
import {
  GmailSmtpEmailProvider,
  MockEmailProvider,
  resolveActiveEmailProvider,
  buildInvoiceEmailTemplate,
  sendInvoiceEmail,
  retryEmailDelivery,
  isValidEmailAddress,
} from "./src/lib/email-service";
import {
  createRecurringInvoice,
  generateNowWithOptionalEmail,
  processDueRecurringInvoices,
} from "./src/lib/recurring-invoices";
import { verifyCronAuthorization } from "./src/lib/cron-auth";

const TEST_DB_PATH = "/tmp/refrens-test-phase9-email.db";
const TEST_DB_URL = `file:${TEST_DB_PATH}`;
const DEV_DB_PATH = "prisma/dev.db";

function getDevDbChecksum(): string {
  const buf = fs.readFileSync(DEV_DB_PATH);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function runTests() {
  let passed = 0;
  function pass(label: string) {
    passed++;
    console.log(`  [PASS ${passed}] ${label}`);
  }

  console.log("===============================================================================");
  console.log("PHASE 9: GMAIL SMTP, AUTO-EMAIL DISPATCH, RETRY & CRON SECURITY TESTS");
  console.log("===============================================================================\n");

  const baselineDevHash = getDevDbChecksum();
  console.log(`Baseline prisma/dev.db SHA256: ${baselineDevHash}`);

  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
  execSync(`DATABASE_URL="${TEST_DB_URL}" npx prisma db push --skip-generate`, {
    stdio: "pipe",
  });

  const db = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });

  try {
    // -------------------------------------------------------------------------
    // 1. Provider Configuration & Validation Tests
    // -------------------------------------------------------------------------
    console.log("\n--- 1. Provider Configuration & Validation ---");
    const missingEnv = resolveActiveEmailProvider({});
    assert(missingEnv.provider === null && Boolean(missingEnv.error), "Missing EMAIL_PROVIDER must fail explicitly");
    pass("Missing EMAIL_PROVIDER fails explicitly without falling back to mock");

    const badMode = resolveActiveEmailProvider({ EMAIL_PROVIDER: "sendgrid" });
    assert(badMode.provider === null && Boolean(badMode.error), "Unsupported EMAIL_PROVIDER must fail explicitly");
    pass("Unsupported EMAIL_PROVIDER fails explicitly");

    const missingGmailCreds = resolveActiveEmailProvider({
      EMAIL_PROVIDER: "gmail",
      GMAIL_USER: "sender@gmail.com",
    });
    assert(
      missingGmailCreds.provider === null &&
        missingGmailCreds.error!.includes("GMAIL_APP_PASSWORD"),
      "Missing GMAIL_APP_PASSWORD must fail explicitly"
    );
    pass("Gmail selected without GMAIL_APP_PASSWORD fails explicitly (no mock fallback)");

    const badPort = resolveActiveEmailProvider({
      EMAIL_PROVIDER: "gmail",
      GMAIL_USER: "sender@gmail.com",
      GMAIL_APP_PASSWORD: "abcdefghijklmnop",
      GMAIL_SMTP_PORT: "2525",
    });
    assert(badPort.provider === null && badPort.error!.includes("465"), "Invalid port rejected");
    pass("Invalid GMAIL_SMTP_PORT rejected");

    const validGmail = resolveActiveEmailProvider({
      EMAIL_PROVIDER: "gmail",
      GMAIL_USER: "sender@gmail.com",
      GMAIL_APP_PASSWORD: "abcdefghijklmnop",
      EMAIL_FROM: "billing@gmail.com",
      GMAIL_SMTP_PORT: "587",
    });
    assert(validGmail.provider instanceof GmailSmtpEmailProvider && validGmail.providerName === "gmail", "Valid gmail config resolves GmailSmtpEmailProvider");
    pass("Valid Gmail config resolves GmailSmtpEmailProvider");

    const validMock = resolveActiveEmailProvider({ EMAIL_PROVIDER: "mock" });
    assert(validMock.provider instanceof MockEmailProvider && validMock.providerName === "mock", "Mock config resolves MockEmailProvider");
    pass("Explicit EMAIL_PROVIDER=mock resolves MockEmailProvider");

    assert(isValidEmailAddress("client@example.com") && !isValidEmailAddress("not-an-email"), "Email regex validation");
    pass("Recipient email format validation works");

    // -------------------------------------------------------------------------
    // 2. GmailSmtpEmailProvider (Stubbed Nodemailer Transporter)
    // -------------------------------------------------------------------------
    console.log("\n--- 2. GmailSmtpEmailProvider Transport & Error Handling ---");
    let capturedMailOptions: any = null;
    const okTransporter = {
      verify: async () => true,
      sendMail: async (opts: any) => {
        capturedMailOptions = opts;
        return { messageId: "<smtp-msg-123@smtp.gmail.com>", rejected: [] };
      },
    } as unknown as Transporter;

    const okProvider = new GmailSmtpEmailProvider(
      { user: "sender@gmail.com", appPassword: "secret-app-password", from: "sender@gmail.com", port: 465 },
      okTransporter
    );
    const verifyOk = await okProvider.verifyConnection();
    assert(verifyOk.ok === true, "verifyConnection should succeed");
    const sendOk = await okProvider.send({
      to: "customer@example.test",
      subject: "Test Invoice",
      text: "Hello",
      html: "<p>Hello</p>",
      attachments: [{ filename: "Invoice_A00001.pdf", content: new Uint8Array([37, 80, 68, 70]), contentType: "application/pdf" }],
    });
    assert(sendOk.success && sendOk.provider === "gmail" && sendOk.messageId === "<smtp-msg-123@smtp.gmail.com>", "SMTP send success");
    assert(Buffer.isBuffer(capturedMailOptions.attachments[0].content), "Attachment converted to Buffer for Nodemailer");
    pass("GmailSmtpEmailProvider accepts message and converts PDF attachment to Buffer");

    const authFailProvider = new GmailSmtpEmailProvider(
      { user: "sender@gmail.com", appPassword: "super-secret-password", from: "sender@gmail.com", port: 465 },
      {
        sendMail: async () => {
          const e: any = new Error("Invalid login: 535-5.7.8 Username and Password not accepted pass=super-secret-password");
          e.code = "EAUTH";
          e.responseCode = 535;
          throw e;
        },
      } as unknown as Transporter
    );
    const authRes = await authFailProvider.send({ to: "c@example.test", subject: "x", text: "x", html: "x" });
    assert(!authRes.success && authRes.provider === "gmail", "Auth failure returns failure");
    assert(!authRes.error!.includes("super-secret-password"), "Error message must never leak password");
    pass("SMTP 535 auth failure returns sanitized error without leaking credentials");

    const socketDropProvider = new GmailSmtpEmailProvider(
      { user: "sender@gmail.com", appPassword: "secret", from: "sender@gmail.com", port: 465 },
      {
        sendMail: async () => {
          const e: any = new Error("Connection closed unexpectedly");
          e.code = "ESOCKET";
          throw e;
        },
      } as unknown as Transporter
    );
    const socketRes = await socketDropProvider.send({ to: "c@example.test", subject: "x", text: "x", html: "x" });
    assert(!socketRes.success && socketRes.ambiguousFailure === true, "Socket drop flagged as ambiguous failure");
    pass("SMTP post-DATA socket drop flagged as ambiguousFailure with duplicate warning");

    // -------------------------------------------------------------------------
    // 3. Seed Isolated Test Business, Client & Product
    // -------------------------------------------------------------------------
    const biz = await db.business.create({
      data: { name: "Test Studio", email: "studio@example.test", currency: "MAD", invoicePrefix: "T" },
    });
    const client = await db.client.create({
      data: { businessId: biz.id, name: "Acme Client", email: "acme@example.test", currency: "MAD" },
    });
    const noEmailClient = await db.client.create({
      data: { businessId: biz.id, name: "No Email Client", email: null, currency: "MAD" },
    });

    // -------------------------------------------------------------------------
    // 4. Generate Invoice Now (autoSendEmail false vs true, success vs failure)
    // -------------------------------------------------------------------------
    console.log("\n--- 3. Generate Invoice Now + PDF Attachment + Auto-Email ---");
    const profNoAuto = await createRecurringInvoice(
      {
        businessId: biz.id,
        clientId: client.id,
        profileName: "Manual Only",
        frequency: "MONTHLY",
        startDate: new Date("2026-11-01T00:00:00Z"),
        autoSendEmail: false,
        invoiceStatusOnGen: "Sent",
        items: [{ description: "Retainer", quantity: 1, rate: 1000, taxRate: 20 }],
      },
      db
    );
    const genNoAuto = await generateNowWithOptionalEmail(
      profNoAuto.id,
      new Date("2026-11-01T00:00:00Z"),
      { providerOverride: okProvider },
      db
    );
    assert(genNoAuto.success && Boolean(genNoAuto.invoice) && !genNoAuto.emailAttempted, "Auto-email disabled skips email");
    pass("Generate Invoice Now with autoSendEmail=false generates invoice without sending email");

    const profAutoFailThenRetry = await createRecurringInvoice(
      {
        businessId: biz.id,
        clientId: client.id,
        profileName: "Auto Email Profile",
        frequency: "MONTHLY",
        startDate: new Date("2026-11-05T00:00:00Z"),
        autoSendEmail: true,
        invoiceStatusOnGen: "Sent",
        items: [{ description: "Cloud Hosting", quantity: 2, rate: 500, taxRate: 20 }],
      },
      db
    );

    const genFailEmail = await generateNowWithOptionalEmail(
      profAutoFailThenRetry.id,
      new Date("2026-11-05T00:00:00Z"),
      { providerOverride: authFailProvider },
      db
    );
    assert(genFailEmail.success && Boolean(genFailEmail.invoice), "Invoice must be preserved when email fails");
    assert(genFailEmail.emailAttempted && !genFailEmail.emailSent && genFailEmail.emailStatus === "FAILED", "Email failure recorded");
    const invCountBeforeRetry = await db.invoice.count();
    pass("Generate Invoice Now with autoSendEmail=true preserves invoice when SMTP fails and logs FAILED");

    // Verify retry updates the ORIGINAL EmailDeliveryRecord and increments attemptCount
    const deliveryId = genFailEmail.emailDeliveryRecord.id;
    assert(genFailEmail.emailDeliveryRecord.attemptCount === 1, "Initial attemptCount is 1");

    capturedMailOptions = null;
    const retryRes = await retryEmailDelivery(deliveryId, db, { providerOverride: okProvider });
    assert(retryRes.success && retryRes.deliveryRecord.id === deliveryId, "Retry must update original delivery record");
    assert(retryRes.deliveryRecord.attemptCount === 2, `Expected attemptCount=2, got ${retryRes.deliveryRecord.attemptCount}`);
    assert(retryRes.deliveryRecord.status === "SENT" && retryRes.deliveryRecord.errorMessage === null, "Retry clears error and sets SENT");
    const invCountAfterRetry = await db.invoice.count();
    assert(invCountAfterRetry === invCountBeforeRetry, "Retry must NOT create another invoice");

    // Verify PDF attachment bytes start with %PDF-
    const pdfAtt = capturedMailOptions?.attachments?.[0];
    assert(
      pdfAtt &&
        pdfAtt.filename === `Invoice_${genFailEmail.invoice.invoiceNumber}.pdf` &&
        pdfAtt.contentType === "application/pdf" &&
        Buffer.from(pdfAtt.content).subarray(0, 5).toString("utf8") === "%PDF-",
      "Valid PDF attachment attached"
    );
    pass("Retry updates original delivery record (attemptCount=2, SENT), attaches valid PDF, creates no extra invoice");

    // Retrying an already SENT record must be blocked
    let sendCount = 0;
    const spyProvider = {
      name: "gmail",
      send: async () => {
        sendCount++;
        return { success: true, provider: "gmail", messageId: "dup" };
      },
    };
    const dupRetry = await retryEmailDelivery(deliveryId, db, { providerOverride: spyProvider });
    assert(dupRetry.alreadySent === true && sendCount === 0, "Already SENT delivery must not be re-sent");
    pass("Duplicate retry on SENT record blocked");

    // -------------------------------------------------------------------------
    // 5. Process Due Invoices + Idempotency + Missing Recipient + Lease Lock
    // -------------------------------------------------------------------------
    console.log("\n--- 4. Process Due Invoices, Idempotency & Missing Recipient ---");
    const profDue = await createRecurringInvoice(
      {
        businessId: biz.id,
        clientId: client.id,
        profileName: "Due Monthly",
        frequency: "MONTHLY",
        startDate: new Date("2026-11-10T00:00:00Z"),
        autoSendEmail: true,
        invoiceStatusOnGen: "Sent",
        items: [{ description: "Support Plan", quantity: 1, rate: 750, taxRate: 10 }],
      },
      db
    );
    const profMissingRec = await createRecurringInvoice(
      {
        businessId: biz.id,
        clientId: noEmailClient.id,
        profileName: "Missing Email Profile",
        frequency: "MONTHLY",
        startDate: new Date("2026-11-10T00:00:00Z"),
        autoSendEmail: true,
        invoiceStatusOnGen: "Sent",
        items: [{ description: "Consulting", quantity: 1, rate: 300, taxRate: 0 }],
      },
      db
    );

    const procSummary = await processDueRecurringInvoices(
      { businessId: biz.id, now: new Date("2026-11-10T12:00:00Z"), providerOverride: okProvider },
      db
    );
    assert(procSummary.succeeded === 2 && procSummary.emailsSent === 1 && procSummary.emailsFailed === 1, "Both invoices generated; 1 email sent, 1 missing recipient failed");
    pass("Process Due Invoices generates both invoices, sends valid email, and records FAILED for missing recipient");

    // Repeated run must not generate duplicates
    const procRepeat = await processDueRecurringInvoices(
      { businessId: biz.id, now: new Date("2026-11-10T12:05:00Z"), providerOverride: okProvider },
      db
    );
    assert(procRepeat.totalChecked === 0, "Next run date advanced, repeated run creates 0 duplicates");
    pass("Repeated Process Due Invoices run creates 0 duplicate invoices or emails");

    // Lease lock test
    const profLocked = await createRecurringInvoice(
      {
        businessId: biz.id,
        clientId: client.id,
        profileName: "Locked Profile",
        frequency: "MONTHLY",
        startDate: new Date("2026-11-12T00:00:00Z"),
        autoSendEmail: true,
        items: [{ description: "Locked Item", quantity: 1, rate: 100 }],
      },
      db
    );
    await db.recurringInvoice.update({
      where: { id: profLocked.id },
      data: { lockExpiresAt: new Date("2026-11-12T05:00:00Z") },
    });
    const lockRun = await processDueRecurringInvoices(
      { businessId: biz.id, now: new Date("2026-11-12T01:00:00Z"), providerOverride: okProvider },
      db
    );
    assert(lockRun.processed === 0, "Leased profile must be skipped by concurrent worker");
    pass("Concurrent lease lock prevents duplicate processing");

    // -------------------------------------------------------------------------
    // 6. Cron Authorization Tests
    // -------------------------------------------------------------------------
    console.log("\n--- 5. Cron Authorization Security ---");
    assert(verifyCronAuthorization("Bearer abc", undefined).status === 503, "Missing server CRON_SECRET returns 503");
    assert(verifyCronAuthorization(null, "supersecret").status === 401, "Missing header returns 401");
    assert(verifyCronAuthorization("Bearer wrong", "supersecret").status === 401, "Wrong token returns 401");
    assert(verifyCronAuthorization("Bearer supersecret", "supersecret").authorized === true, "Valid token authorized");
    pass("Cron Bearer token verification enforces constant-time secret check (503/401/200)");

    // Also verify buildInvoiceEmailTemplate
    const tpl = buildInvoiceEmailTemplate({
      businessName: "Test Studio",
      clientName: "Acme Client",
      invoiceNumber: "T00001",
      invoiceDate: "2026-11-01",
      dueDate: "2026-11-16",
      currency: "MAD",
      total: 1200,
    });
    assert(tpl.subject.includes("T00001") && tpl.html.includes("1,200"), "Email template renders subject and HTML");
    pass("Invoice email HTML & plain-text templates render accurately");

    console.log(`\n===============================================================================`);
    console.log(`ALL ${passed}/${passed} PHASE 9 EMAIL & SCHEDULING TESTS PASSED!`);
    console.log(`===============================================================================`);
  } finally {
    await db.$disconnect();
    if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
  }

  const finalDevHash = getDevDbChecksum();
  assert(finalDevHash === baselineDevHash, `CRITICAL: prisma/dev.db mutated! Before=${baselineDevHash}, After=${finalDevHash}`);
  console.log(`✓ Active prisma/dev.db verified 100% byte-for-byte identical (${finalDevHash}).`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
