import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { prisma } from "@/lib/prisma";
import type { PrismaClient } from "@prisma/client";
import { generateInvoicePDF, type InvoicePDFData } from "@/lib/pdf-generator";

export interface EmailAttachment {
  filename: string;
  content: Uint8Array | Buffer | string;
  contentType?: string;
}

export interface EmailMessage {
  to: string;
  from?: string;
  subject: string;
  text: string;
  html: string;
  attachments?: EmailAttachment[];
}

export interface EmailSendResult {
  success: boolean;
  provider: string;
  messageId?: string;
  error?: string;
  ambiguousFailure?: boolean;
}

export interface EmailProvider {
  name: string;
  send(message: EmailMessage): Promise<EmailSendResult>;
  verifyConnection?(): Promise<{ ok: boolean; error?: string }>;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmailAddress(email?: string | null): boolean {
  if (!email || typeof email !== "string") return false;
  return EMAIL_REGEX.test(email.trim());
}

/**
 * Strips any potential sensitive credential tokens from SMTP error messages.
 */
function sanitizeSmtpError(err: any): { message: string; ambiguous: boolean } {
  const raw = typeof err?.message === "string" ? err.message : String(err || "Unknown SMTP error");
  const code = err?.code || "";
  const responseCode = err?.responseCode;

  if (code === "EAUTH" || responseCode === 535 || /username and password not accepted|invalid login/i.test(raw)) {
    return {
      message: "Gmail SMTP authentication failed. Verify GMAIL_USER and your Google App Password.",
      ambiguous: false,
    };
  }
  if (code === "ETIMEDOUT" || code === "ECONNREFUSED" || code === "ENOTFOUND") {
    return {
      message: `Gmail SMTP connection error (${code || "network timeout"}). Check network access to smtp.gmail.com.`,
      ambiguous: false,
    };
  }
  if (code === "ESOCKET" || code === "ECONNRESET" || /connection closed|socket hang up/i.test(raw)) {
    return {
      message:
        "SMTP connection dropped during transmission. Delivery status is uncertain; verify sent folder before retrying to avoid duplicate delivery.",
      ambiguous: true,
    };
  }
  if (responseCode === 550 || responseCode === 553 || /recipient address rejected|no such user/i.test(raw)) {
    return {
      message: `Recipient address rejected by SMTP server (${responseCode || "550"}).`,
      ambiguous: false,
    };
  }
  if (responseCode === 421 || responseCode === 450 || responseCode === 451 || /rate limit|too many/i.test(raw)) {
    return {
      message: `Temporary SMTP rate limit or deferral (${responseCode || "4xx"}). Safe to retry later.`,
      ambiguous: false,
    };
  }

  // Strip anything resembling auth credentials or base64 blobs
  const cleaned = raw
    .replace(/(auth|pass|password|token|secret)\s*[:=]\s*\S+/gi, "$1=[REDACTED]")
    .slice(0, 300);

  return { message: cleaned || "SMTP delivery failed.", ambiguous: false };
}

/**
 * Mock Email Provider for explicit testing and local simulation without SMTP credentials.
 * Records all dispatched messages in memory for validation.
 */
export class MockEmailProvider implements EmailProvider {
  name = "mock";
  private static sentHistory: Array<EmailMessage & { sentAt: Date; messageId: string }> = [];

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const messageId = `mock_msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    MockEmailProvider.sentHistory.push({
      ...message,
      sentAt: new Date(),
      messageId,
    });

    return {
      success: true,
      provider: "mock",
      messageId,
    };
  }

  async verifyConnection() {
    return { ok: true };
  }

  static getHistory() {
    return [...MockEmailProvider.sentHistory];
  }

  static clearHistory() {
    MockEmailProvider.sentHistory = [];
  }
}

export interface GmailSmtpConfig {
  user: string;
  appPassword: string;
  from: string;
  port: 465 | 587;
}

/**
 * Real Gmail SMTP Provider backed by Nodemailer.
 * Uses smtp.gmail.com with TLS (port 465) or STARTTLS (port 587) and Google App Passwords.
 */
export class GmailSmtpEmailProvider implements EmailProvider {
  name = "gmail";
  private transporter: Transporter;
  private defaultFrom: string;

  constructor(config: GmailSmtpConfig, customTransporter?: Transporter) {
    this.defaultFrom = config.from;
    this.transporter =
      customTransporter ||
      nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: config.port,
        secure: config.port === 465,
        requireTLS: config.port === 587,
        auth: {
          user: config.user,
          pass: config.appPassword,
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });
  }

  async verifyConnection(): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.transporter.verify();
      return { ok: true };
    } catch (err: any) {
      const sanitized = sanitizeSmtpError(err);
      return { ok: false, error: sanitized.message };
    }
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    try {
      const fromAddress = this.defaultFrom;
      const attachments = (message.attachments || []).map((att) => ({
        filename: att.filename,
        content: Buffer.isBuffer(att.content)
          ? att.content
          : typeof att.content === "string"
            ? att.content
            : Buffer.from(att.content),
        contentType: att.contentType || "application/pdf",
      }));

      const info = await this.transporter.sendMail({
        from: fromAddress,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        attachments,
      });

      if (Array.isArray(info.rejected) && info.rejected.length > 0) {
        return {
          success: false,
          provider: "gmail",
          error: `SMTP server rejected recipient(s): ${info.rejected.join(", ")}`,
        };
      }

      return {
        success: true,
        provider: "gmail",
        messageId: info.messageId || undefined,
      };
    } catch (err: any) {
      const sanitized = sanitizeSmtpError(err);
      return {
        success: false,
        provider: "gmail",
        error: sanitized.message,
        ambiguousFailure: sanitized.ambiguous,
      };
    }
  }
}

/**
 * Validates environment configuration and resolves the active EmailProvider.
 * Never silently falls back to mock when gmail is selected or misconfigured.
 */
export function resolveActiveEmailProvider(env: Record<string, string | undefined> = process.env): {
  provider: EmailProvider | null;
  providerName: string;
  error?: string;
} {
  const mode = (env.EMAIL_PROVIDER || "").trim().toLowerCase();

  if (!mode) {
    return {
      provider: null,
      providerName: "unconfigured",
      error: "Email provider is not configured. Set EMAIL_PROVIDER=gmail (for real delivery) or EMAIL_PROVIDER=mock (for local simulation).",
    };
  }

  if (mode === "mock") {
    return {
      provider: new MockEmailProvider(),
      providerName: "mock",
    };
  }

  if (mode === "gmail") {
    const user = (env.GMAIL_USER || "").trim();
    const appPassword = (env.GMAIL_APP_PASSWORD || "").trim();
    const from = (env.EMAIL_FROM || user).trim();
    const rawPort = (env.GMAIL_SMTP_PORT || "465").trim();

    const missing: string[] = [];
    if (!user) missing.push("GMAIL_USER");
    if (!appPassword) missing.push("GMAIL_APP_PASSWORD");

    if (missing.length > 0) {
      return {
        provider: null,
        providerName: "gmail",
        error: `Gmail SMTP configuration incomplete. Missing required environment variable(s): ${missing.join(", ")}.`,
      };
    }

    if (!isValidEmailAddress(user)) {
      return {
        provider: null,
        providerName: "gmail",
        error: "Gmail SMTP configuration invalid: GMAIL_USER is not a valid email address.",
      };
    }

    if (!isValidEmailAddress(from)) {
      return {
        provider: null,
        providerName: "gmail",
        error: "Gmail SMTP configuration invalid: EMAIL_FROM is not a valid email address.",
      };
    }

    const parsedPort = Number(rawPort);
    if (parsedPort !== 465 && parsedPort !== 587) {
      return {
        provider: null,
        providerName: "gmail",
        error: "Gmail SMTP configuration invalid: GMAIL_SMTP_PORT must be 465 (TLS) or 587 (STARTTLS).",
      };
    }

    return {
      provider: new GmailSmtpEmailProvider({
        user,
        appPassword,
        from,
        port: parsedPort,
      }),
      providerName: "gmail",
    };
  }

  return {
    provider: null,
    providerName: mode,
    error: `Unsupported EMAIL_PROVIDER "${mode}". Supported values are "gmail" and "mock".`,
  };
}

export function getActiveEmailProvider(): EmailProvider {
  const resolved = resolveActiveEmailProvider();
  if (!resolved.provider) {
    throw new Error(resolved.error || "Email provider is not configured.");
  }
  return resolved.provider;
}

function getDb(client?: PrismaClient | any) {
  return client || prisma;
}

/**
 * Generates email content for an invoice.
 */
export function buildInvoiceEmailTemplate(data: {
  businessName: string;
  clientName: string;
  invoiceNumber: string;
  invoiceDate: Date | string;
  dueDate: Date | string;
  currency: string;
  total: number;
  customBody?: string | null;
}) {
  const formattedDate = new Date(data.invoiceDate).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  const formattedDueDate = new Date(data.dueDate).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  const subject = `Invoice ${data.invoiceNumber} from ${data.businessName}`;

  const plainText = `
Hello ${data.clientName},

Please find attached Invoice ${data.invoiceNumber} from ${data.businessName}.

Invoice Details:
- Invoice Number: ${data.invoiceNumber}
- Invoice Date: ${formattedDate}
- Due Date: ${formattedDueDate}
- Amount Due: ${data.currency} ${data.total.toLocaleString()}

${data.customBody ? `${data.customBody}\n\n` : ""}
Thank you for your business!

Sincerely,
${data.businessName}
`.trim();

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #1e293b; background-color: #f8fafc; padding: 24px; margin: 0; }
    .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; }
    .header { background: #4f46e5; color: #ffffff; padding: 24px; text-align: center; }
    .content { padding: 24px; }
    .invoice-box { background: #f1f5f9; border-radius: 6px; padding: 16px; margin: 20px 0; border-left: 4px solid #4f46e5; }
    .invoice-row { display: flex; justify-content: space-between; padding: 4px 0; font-size: 14px; }
    .invoice-total { font-weight: bold; font-size: 16px; border-top: 1px solid #cbd5e1; margin-top: 8px; padding-top: 8px; color: #0f172a; }
    .footer { padding: 16px 24px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h2 style="margin:0;">Invoice ${data.invoiceNumber}</h2>
      <p style="margin:4px 0 0 0; opacity: 0.9;">From ${data.businessName}</p>
    </div>
    <div class="content">
      <p>Hello <strong>${data.clientName}</strong>,</p>
      <p>We appreciate your business. Please find attached invoice <strong>${data.invoiceNumber}</strong> ready for review and payment.</p>
      
      <div class="invoice-box">
        <div class="invoice-row"><span>Invoice Number:</span> <strong>${data.invoiceNumber}</strong></div>
        <div class="invoice-row"><span>Invoice Date:</span> <span>${formattedDate}</span></div>
        <div class="invoice-row"><span>Payment Due Date:</span> <span>${formattedDueDate}</span></div>
        <div class="invoice-row invoice-total"><span>Total Due:</span> <span>${data.currency} ${data.total.toLocaleString()}</span></div>
      </div>

      ${data.customBody ? `<p style="white-space: pre-line; background: #faf5ff; border: 1px solid #e9d5ff; padding: 12px; border-radius: 6px; color: #581c87;">${data.customBody}</p>` : ""}

      <p>The complete PDF document is attached to this email for your accounting records.</p>
    </div>
    <div class="footer">
      <p style="margin:0;">Sent automatically by ${data.businessName} • Refrens Invoicing Engine</p>
    </div>
  </div>
</body>
</html>
`.trim();

  return { subject, plainText, html };
}

/**
 * Delivers an invoice via email:
 * 1. Resolves invoice, client, and recipient details.
 * 2. Enforces idempotency so duplicate sends for the same occurrence/invoice are prevented.
 * 3. Generates attachment PDF via jsPDF engine.
 * 4. Creates or updates EmailDeliveryRecord audit row.
 * 5. Dispatches message via active EmailProvider (Gmail SMTP or explicit Mock).
 */
export async function sendInvoiceEmail(
  invoiceId: string,
  options?: {
    recurringInvoiceId?: string;
    occurrenceId?: string;
    idempotencyKey?: string;
    deliveryRecordId?: string;
    recipientEmail?: string;
    subject?: string;
    body?: string;
    providerOverride?: EmailProvider;
  },
  clientArg?: PrismaClient | any
): Promise<{
  success: boolean;
  deliveryRecord: any;
  messageId?: string;
  skipped?: boolean;
  error?: string;
}> {
  const db = getDb(clientArg);

  // 1. Fetch invoice with relations
  const invoice = await db.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      client: true,
      business: true,
      items: true,
    },
  });

  if (!invoice) {
    throw new Error(`Invoice ${invoiceId} not found.`);
  }

  const recipient = (
    options?.recipientEmail !== undefined
      ? options.recipientEmail
      : invoice.client?.email || ""
  ).trim();

  // 2. Prepare email subject & templates
  const templates = buildInvoiceEmailTemplate({
    businessName: invoice.business?.name || "Our Business",
    clientName: invoice.client.name,
    invoiceNumber: invoice.invoiceNumber,
    invoiceDate: invoice.invoiceDate,
    dueDate: invoice.dueDate,
    currency: invoice.currency,
    total: invoice.total,
    customBody: options?.body,
  });

  const subject = options?.subject?.trim() || templates.subject;

  // 3. Resolve provider (or override for testing)
  const resolved = options?.providerOverride
    ? { provider: options.providerOverride, providerName: options.providerOverride.name }
    : resolveActiveEmailProvider();

  // 4. Determine stable idempotency key
  const idempotencyKey =
    options?.idempotencyKey ||
    (options?.occurrenceId
      ? `email_occ_${options.occurrenceId}`
      : options?.recurringInvoiceId
        ? `email_rec_${options.recurringInvoiceId}_inv_${invoice.id}`
        : `email_inv_${invoice.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);

  // 5. Upsert or locate EmailDeliveryRecord (preserves attempt history on retry)
  let deliveryRecord: any = null;

  if (options?.deliveryRecordId) {
    deliveryRecord = await db.emailDeliveryRecord.findUnique({
      where: { id: options.deliveryRecordId },
    });
    if (!deliveryRecord) {
      throw new Error(`Email delivery record ${options.deliveryRecordId} not found.`);
    }
    deliveryRecord = await db.emailDeliveryRecord.update({
      where: { id: deliveryRecord.id },
      data: {
        recipient: recipient || deliveryRecord.recipient,
        subject,
        status: "PENDING",
        provider: resolved.providerName,
        attemptCount: deliveryRecord.attemptCount + 1,
        lastAttemptAt: new Date(),
      },
    });
  } else {
    const existingByKey = await db.emailDeliveryRecord.findUnique({
      where: { idempotencyKey },
    });

    if (existingByKey) {
      const alreadyAcceptedReal = existingByKey.status === "SENT";
      const alreadyAcceptedMock =
        existingByKey.status === "MOCK_SENT" && resolved.providerName === "mock";

      if (alreadyAcceptedReal || alreadyAcceptedMock) {
        return {
          success: true,
          skipped: true,
          deliveryRecord: existingByKey,
          messageId: existingByKey.providerMessageId || undefined,
        };
      }

      deliveryRecord = await db.emailDeliveryRecord.update({
        where: { id: existingByKey.id },
        data: {
          recipient: recipient || existingByKey.recipient,
          subject,
          status: "PENDING",
          provider: resolved.providerName,
          attemptCount: existingByKey.attemptCount + 1,
          lastAttemptAt: new Date(),
        },
      });
    } else {
      deliveryRecord = await db.emailDeliveryRecord.create({
        data: {
          businessId: invoice.businessId,
          invoiceId: invoice.id,
          recurringInvoiceId: options?.recurringInvoiceId || invoice.recurringInvoiceId || null,
          recipient: recipient || "(missing)",
          subject,
          status: "PENDING",
          provider: resolved.providerName,
          attemptCount: 1,
          lastAttemptAt: new Date(),
          idempotencyKey,
        },
      });
    }
  }

  // 6. Validate recipient address
  if (!isValidEmailAddress(recipient)) {
    const errMsg = !recipient
      ? `Cannot send invoice ${invoice.invoiceNumber}: No recipient email address available.`
      : `Cannot send invoice ${invoice.invoiceNumber}: Invalid recipient email address "${recipient}".`;

    const failedRecord = await db.emailDeliveryRecord.update({
      where: { id: deliveryRecord.id },
      data: {
        status: "FAILED",
        errorMessage: errMsg,
      },
    });

    return {
      success: false,
      deliveryRecord: failedRecord,
      error: errMsg,
    };
  }

  // 7. Ensure provider is configured
  if (!resolved.provider) {
    const errMsg = resolved.error || "Email provider is not configured.";
    const failedRecord = await db.emailDeliveryRecord.update({
      where: { id: deliveryRecord.id },
      data: {
        status: "FAILED",
        errorMessage: errMsg,
      },
    });

    return {
      success: false,
      deliveryRecord: failedRecord,
      error: errMsg,
    };
  }

  // 8. Generate PDF document as Uint8Array
  let pdfBuffer: ArrayBuffer;
  try {
    const pdfInput: InvoicePDFData = {
      invoiceNumber: invoice.invoiceNumber,
      poNumber: invoice.poNumber,
      invoiceDate: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      status: invoice.status,
      currency: invoice.currency,
      subtotal: invoice.subtotal,
      discountTotal: invoice.discountTotal,
      taxTotal: invoice.taxTotal,
      total: invoice.total,
      notes: invoice.notes,
      terms: invoice.terms,
      business: {
        name: invoice.business?.name || "Business",
        email: invoice.business?.email,
        phone: invoice.business?.phone,
        address: invoice.business?.address,
        city: invoice.business?.city,
        country: invoice.business?.country,
        taxId: invoice.business?.taxId,
        logoUrl: invoice.business?.logoUrl,
        bankDetails: invoice.business?.bankDetails,
        taxLabel: invoice.business?.taxLabel,
      },
      client: {
        name: invoice.client.name,
        contactPerson: invoice.client.contactPerson,
        email: invoice.client.email,
        phone: invoice.client.phone,
        address: invoice.client.address,
        city: invoice.client.city,
        country: invoice.client.country,
        taxId: invoice.client.taxId,
      },
      items: invoice.items.map((it: any) => ({
        description: it.description,
        quantity: it.quantity,
        unit: it.unit,
        rate: it.rate,
        taxRate: it.taxRate,
        discount: it.discount,
        amount: it.amount,
      })),
    };

    const doc = generateInvoicePDF(pdfInput);
    pdfBuffer = doc.output("arraybuffer");
  } catch (pdfErr: any) {
    const errMsg = `Failed to generate PDF attachment for invoice ${invoice.invoiceNumber}: ${pdfErr?.message || "Unknown PDF error"}`;
    const failedRecord = await db.emailDeliveryRecord.update({
      where: { id: deliveryRecord.id },
      data: {
        status: "FAILED",
        errorMessage: errMsg,
      },
    });
    return {
      success: false,
      deliveryRecord: failedRecord,
      error: errMsg,
    };
  }

  // 9. Send message via active provider
  const sendResult = await resolved.provider.send({
    to: recipient,
    from: invoice.business?.email || undefined,
    subject,
    text: templates.plainText,
    html: templates.html,
    attachments: [
      {
        filename: `Invoice_${invoice.invoiceNumber}.pdf`,
        content: new Uint8Array(pdfBuffer),
        contentType: "application/pdf",
      },
    ],
  });

  // 10. Update delivery record with accurate status
  const finalStatus = sendResult.success
    ? sendResult.provider === "mock"
      ? "MOCK_SENT"
      : "SENT"
    : "FAILED";

  const updatedRecord = await db.emailDeliveryRecord.update({
    where: { id: deliveryRecord.id },
    data: {
      status: finalStatus,
      provider: sendResult.provider || resolved.providerName,
      providerMessageId: sendResult.messageId || null,
      sentAt: sendResult.success ? new Date() : null,
      errorMessage: sendResult.success ? null : sendResult.error || "Email delivery failed.",
    },
  });

  // Transition invoice status to Sent only when delivery succeeded (or mock succeeded)
  if (sendResult.success && invoice.status === "Draft") {
    await db.invoice.update({
      where: { id: invoice.id },
      data: { status: "Sent" },
    });
  }

  return {
    success: sendResult.success,
    deliveryRecord: updatedRecord,
    messageId: sendResult.messageId,
    error: sendResult.error,
  };
}

/**
 * Retries an eligible failed/pending email delivery by updating the original record in-place.
 */
export async function retryEmailDelivery(
  emailDeliveryRecordId: string,
  clientArg?: PrismaClient | any,
  options?: {
    providerOverride?: EmailProvider;
    recipientEmail?: string;
  }
): Promise<{
  success: boolean;
  deliveryRecord: any;
  alreadySent?: boolean;
  message?: string;
  messageId?: string;
  skipped?: boolean;
  error?: string;
}> {
  const db = getDb(clientArg);

  const record = await db.emailDeliveryRecord.findUnique({
    where: { id: emailDeliveryRecordId },
  });

  if (!record) {
    throw new Error(`Email delivery record ${emailDeliveryRecordId} not found.`);
  }

  const activeMode = options?.providerOverride
    ? options.providerOverride.name
    : (process.env.EMAIL_PROVIDER || "").trim().toLowerCase();

  if (record.status === "SENT") {
    return {
      success: true,
      alreadySent: true,
      message: "Email has already been accepted by SMTP.",
      deliveryRecord: record,
    };
  }

  if (record.status === "MOCK_SENT" && activeMode === "mock") {
    return {
      success: true,
      alreadySent: true,
      message: "Mock email has already been simulated.",
      deliveryRecord: record,
    };
  }

  if (!record.invoiceId) {
    throw new Error("No linked invoice found on this delivery record.");
  }

  const targetRecipient =
    options?.recipientEmail !== undefined
      ? options.recipientEmail
      : record.recipient === "(missing)"
        ? undefined
        : record.recipient;

  return await sendInvoiceEmail(
    record.invoiceId,
    {
      deliveryRecordId: record.id,
      recurringInvoiceId: record.recurringInvoiceId || undefined,
      recipientEmail: targetRecipient,
      subject: record.subject,
      providerOverride: options?.providerOverride,
    },
    db
  );
}

/**
 * Lists email delivery history.
 */
export async function listEmailDeliveries(
  businessId: string,
  filters?: {
    status?: string;
    invoiceId?: string;
    recurringInvoiceId?: string;
  },
  clientArg?: PrismaClient | any
) {
  const db = getDb(clientArg);
  const whereClause: any = { businessId };

  if (filters?.status && filters.status !== "ALL") {
    whereClause.status = filters.status;
  }
  if (filters?.invoiceId) {
    whereClause.invoiceId = filters.invoiceId;
  }
  if (filters?.recurringInvoiceId) {
    whereClause.recurringInvoiceId = filters.recurringInvoiceId;
  }

  return await db.emailDeliveryRecord.findMany({
    where: whereClause,
    include: {
      invoice: { select: { invoiceNumber: true, total: true, currency: true } },
      recurringInvoice: { select: { profileName: true, frequency: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
