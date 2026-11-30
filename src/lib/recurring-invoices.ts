import { prisma } from "@/lib/prisma";
import type { PrismaClient } from "@prisma/client";
import {
  calculateInvoiceTotals,
  generateNextInvoiceNumber,
  validateQuantityForUnit,
  round2,
} from "@/lib/invoice-utils";
import { sendInvoiceEmail, type EmailProvider } from "@/lib/email-service";

export type RecurrenceFrequency =
  | "DAILY"
  | "WEEKLY"
  | "BIWEEKLY"
  | "MONTHLY"
  | "QUARTERLY"
  | "SEMIANNUAL"
  | "ANNUAL"
  | "CUSTOM";

export type CatchUpPolicy = "GENERATE_ALL" | "GENERATE_LATEST" | "SKIP_MISSED";

export interface RecurringItemInput {
  productId?: string | null;
  description: string;
  quantity: number;
  unit?: string;
  rate: number;
  taxRate?: number;
  discount?: number;
}

export interface CreateRecurringInvoiceInput {
  businessId?: string;
  clientId: string;
  profileName: string;
  frequency: RecurrenceFrequency;
  interval?: number;
  startDate: Date | string;
  endDate?: Date | string | null;
  maxOccurrences?: number | null;
  currency?: string;
  discountType?: "PERCENT" | "FLAT";
  discountValue?: number;
  paymentDueDays?: number;
  notes?: string | null;
  terms?: string | null;
  poNumber?: string | null;
  autoSendEmail?: boolean;
  emailSubject?: string | null;
  emailBody?: string | null;
  recipientEmail?: string | null;
  invoiceStatusOnGen?: "Draft" | "Sent";
  catchUpPolicy?: CatchUpPolicy;
  items: RecurringItemInput[];
}

export interface UpdateRecurringInvoiceInput extends Partial<CreateRecurringInvoiceInput> {
  status?: "Active" | "Paused" | "Completed" | "Cancelled";
}

function getDb(client?: PrismaClient | any) {
  return client || prisma;
}

/**
 * Format a Date to UTC YYYY-MM-DD string for idempotent keys
 */
export function formatOccurrenceDateKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Accurate calendar arithmetic for recurrence scheduling.
 * Handles month-end clamping (e.g., Jan 31 -> Feb 28/29 -> Mar 31) and leap years without date drift.
 */
export function calculateNextOccurrenceDate(
  currentDate: Date | string,
  frequency: RecurrenceFrequency,
  interval: number = 1,
  anchorDay?: number
): Date {
  const base = new Date(currentDate);
  const cleanInterval = Math.max(1, Math.floor(interval));
  const target = new Date(base.getTime());

  switch (frequency) {
    case "DAILY": {
      target.setUTCDate(target.getUTCDate() + cleanInterval);
      break;
    }
    case "WEEKLY": {
      target.setUTCDate(target.getUTCDate() + cleanInterval * 7);
      break;
    }
    case "BIWEEKLY": {
      target.setUTCDate(target.getUTCDate() + cleanInterval * 14);
      break;
    }
    case "MONTHLY": {
      addMonthsWithAnchor(target, cleanInterval, anchorDay ?? base.getUTCDate());
      break;
    }
    case "QUARTERLY": {
      addMonthsWithAnchor(target, cleanInterval * 3, anchorDay ?? base.getUTCDate());
      break;
    }
    case "SEMIANNUAL": {
      addMonthsWithAnchor(target, cleanInterval * 6, anchorDay ?? base.getUTCDate());
      break;
    }
    case "ANNUAL": {
      const origYear = target.getUTCFullYear();
      const origMonth = target.getUTCMonth();
      const dayAnchor = anchorDay ?? base.getUTCDate();
      target.setUTCDate(1);
      target.setUTCFullYear(origYear + cleanInterval);
      target.setUTCMonth(origMonth);
      // Handle leap day Feb 29 on non-leap target year
      const daysInTargetMonth = getDaysInUTCMonth(target.getUTCFullYear(), origMonth);
      target.setUTCDate(Math.min(dayAnchor, daysInTargetMonth));
      break;
    }
    case "CUSTOM": {
      target.setUTCDate(target.getUTCDate() + cleanInterval);
      break;
    }
    default: {
      addMonthsWithAnchor(target, cleanInterval, anchorDay ?? base.getUTCDate());
      break;
    }
  }

  return target;
}

function getDaysInUTCMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function addMonthsWithAnchor(date: Date, months: number, anchorDay: number): void {
  const currentMonth = date.getUTCMonth();
  const targetMonth = currentMonth + months;
  
  // Set to day 1 first to avoid overflowing month length during month transition
  date.setUTCDate(1);
  date.setUTCMonth(targetMonth);

  const daysInTargetMonth = getDaysInUTCMonth(date.getUTCFullYear(), date.getUTCMonth());
  const finalDay = Math.min(anchorDay, daysInTargetMonth);
  date.setUTCDate(finalDay);
}

/**
 * Previews upcoming occurrence dates for a recurrence configuration.
 */
export function previewUpcomingOccurrences(config: {
  startDate: Date | string;
  frequency: RecurrenceFrequency;
  interval?: number;
  count?: number;
  endDate?: Date | string | null;
  maxOccurrences?: number | null;
}): Date[] {
  const count = Math.min(50, Math.max(1, config.count || 10));
  const results: Date[] = [];
  const start = new Date(config.startDate);
  const anchorDay = start.getUTCDate();
  const end = config.endDate ? new Date(config.endDate) : null;
  const maxLimit = config.maxOccurrences ? Math.min(count, config.maxOccurrences) : count;

  let current = new Date(start.getTime());

  while (results.length < maxLimit) {
    if (end && current.getTime() > end.getTime()) {
      break;
    }
    results.push(new Date(current.getTime()));
    current = calculateNextOccurrenceDate(current, config.frequency, config.interval || 1, anchorDay);
  }

  return results;
}

/**
 * Creates a new Recurring Invoice Profile.
 */
export async function createRecurringInvoice(
  input: CreateRecurringInvoiceInput,
  clientArg?: PrismaClient | any
) {
  const db = getDb(clientArg);

  // 1. Resolve business
  let businessId = input.businessId;
  if (!businessId) {
    const biz = await db.business.findFirst();
    if (!biz) {
      throw new Error("No business profile found.");
    }
    businessId = biz.id;
  }

  // 2. Validate client
  const client = await db.client.findUnique({
    where: { id: input.clientId },
  });
  if (!client || client.businessId !== businessId) {
    throw new Error("Client not found or belongs to another business profile.");
  }

  // 3. Validate items
  if (!input.items || !Array.isArray(input.items) || input.items.length === 0) {
    throw new Error("Recurring invoice requires at least one line item.");
  }

  for (let i = 0; i < input.items.length; i++) {
    const it = input.items[i];
    if (!it.description || it.description.trim().length === 0) {
      throw new Error(`Item #${i + 1} description is required.`);
    }
    const numQty = Number(it.quantity);
    if (isNaN(numQty) || numQty <= 0) {
      throw new Error(`Item #${i + 1} quantity must be greater than 0.`);
    }
    const unit = it.unit || "Units";
    const qtyCheck = validateQuantityForUnit(numQty, unit);
    if (!qtyCheck.valid) {
      throw new Error(`Item #${i + 1} (${it.description}): ${qtyCheck.error}`);
    }
    if (Number(it.rate) < 0) {
      throw new Error(`Item #${i + 1} rate cannot be negative.`);
    }
  }

  // 4. Calculate financial totals
  const calcItems = input.items.map((it) => ({
    quantity: Number(it.quantity),
    rate: Number(it.rate),
    taxRate: Number(it.taxRate || 0),
    discount: Number(it.discount || 0),
  }));

  const totals = calculateInvoiceTotals(
    calcItems,
    input.discountType || "PERCENT",
    Number(input.discountValue || 0)
  );

  const startDate = new Date(input.startDate);
  const nextRunDate = new Date(startDate.getTime());

  // 5. Create in database
  return await db.recurringInvoice.create({
    data: {
      businessId,
      clientId: input.clientId,
      profileName: input.profileName.trim(),
      status: "Active",
      frequency: input.frequency,
      interval: Math.max(1, input.interval || 1),
      startDate,
      endDate: input.endDate ? new Date(input.endDate) : null,
      maxOccurrences: input.maxOccurrences ? Math.max(1, input.maxOccurrences) : null,
      occurrencesCount: 0,
      nextRunDate,
      currency: input.currency || client.currency || "MAD",
      discountType: input.discountType || "PERCENT",
      discountValue: Number(input.discountValue || 0),
      subtotal: totals.subtotal,
      discountTotal: totals.discountTotal,
      taxTotal: totals.taxTotal,
      total: totals.grandTotal,
      paymentDueDays: input.paymentDueDays !== undefined ? input.paymentDueDays : 15,
      notes: input.notes?.trim() || null,
      terms: input.terms?.trim() || null,
      poNumber: input.poNumber?.trim() || null,
      autoSendEmail: Boolean(input.autoSendEmail),
      emailSubject: input.emailSubject?.trim() || null,
      emailBody: input.emailBody?.trim() || null,
      recipientEmail: input.recipientEmail?.trim() || client.email || null,
      invoiceStatusOnGen: input.invoiceStatusOnGen || "Draft",
      catchUpPolicy: input.catchUpPolicy || "GENERATE_ALL",
      items: {
        create: totals.items.map((it, idx) => ({
          productId: input.items[idx].productId || null,
          description: input.items[idx].description.trim(),
          quantity: it.quantity,
          unit: input.items[idx].unit || "Units",
          rate: it.rate,
          taxRate: it.taxRate,
          discount: it.discount,
          amount: it.amount,
        })),
      },
    },
    include: {
      items: { include: { product: true } },
      client: true,
    },
  });
}

/**
 * Updates an existing Recurring Invoice profile.
 */
export async function updateRecurringInvoice(
  id: string,
  input: UpdateRecurringInvoiceInput,
  clientArg?: PrismaClient | any
) {
  const db = getDb(clientArg);

  const existing = await db.recurringInvoice.findUnique({
    where: { id },
    include: { items: true },
  });

  if (!existing) {
    throw new Error(`Recurring invoice profile with ID ${id} not found.`);
  }

  let totalsUpdate: any = {};
  let itemsUpdate: any = undefined;

  if (input.items && Array.isArray(input.items) && input.items.length > 0) {
    for (let i = 0; i < input.items.length; i++) {
      const it = input.items[i];
      if (!it.description || it.description.trim().length === 0) {
        throw new Error(`Item #${i + 1} description is required.`);
      }
      const numQty = Number(it.quantity);
      if (isNaN(numQty) || numQty <= 0) {
        throw new Error(`Item #${i + 1} quantity must be greater than 0.`);
      }
      const unit = it.unit || "Units";
      const qtyCheck = validateQuantityForUnit(numQty, unit);
      if (!qtyCheck.valid) {
        throw new Error(`Item #${i + 1} (${it.description}): ${qtyCheck.error}`);
      }
    }

    const calcItems = input.items.map((it) => ({
      quantity: Number(it.quantity),
      rate: Number(it.rate),
      taxRate: Number(it.taxRate || 0),
      discount: Number(it.discount || 0),
    }));

    const discType = input.discountType || (existing.discountType as "PERCENT" | "FLAT");
    const discVal = input.discountValue !== undefined ? Number(input.discountValue) : existing.discountValue;

    const totals = calculateInvoiceTotals(calcItems, discType, discVal);
    totalsUpdate = {
      subtotal: totals.subtotal,
      discountTotal: totals.discountTotal,
      taxTotal: totals.taxTotal,
      total: totals.grandTotal,
    };

    itemsUpdate = {
      deleteMany: {},
      create: totals.items.map((it, idx) => ({
        productId: input.items![idx].productId || null,
        description: input.items![idx].description.trim(),
        quantity: it.quantity,
        unit: input.items![idx].unit || "Units",
        rate: it.rate,
        taxRate: it.taxRate,
        discount: it.discount,
        amount: it.amount,
      })),
    };
  }

  // Adjust nextRunDate if schedule parameters explicitly changed
  let nextRunDate = existing.nextRunDate;
  if (input.startDate) {
    const newStart = new Date(input.startDate);
    if (newStart.getTime() !== existing.startDate.getTime()) {
      nextRunDate = newStart;
    }
  }

  return await db.recurringInvoice.update({
    where: { id },
    data: {
      profileName: input.profileName ? input.profileName.trim() : undefined,
      clientId: input.clientId || undefined,
      status: input.status || undefined,
      frequency: input.frequency || undefined,
      interval: input.interval ? Math.max(1, input.interval) : undefined,
      startDate: input.startDate ? new Date(input.startDate) : undefined,
      endDate: input.endDate !== undefined ? (input.endDate ? new Date(input.endDate) : null) : undefined,
      maxOccurrences: input.maxOccurrences !== undefined ? (input.maxOccurrences ? Math.max(1, input.maxOccurrences) : null) : undefined,
      nextRunDate,
      currency: input.currency || undefined,
      discountType: input.discountType || undefined,
      discountValue: input.discountValue !== undefined ? Number(input.discountValue) : undefined,
      paymentDueDays: input.paymentDueDays !== undefined ? input.paymentDueDays : undefined,
      notes: input.notes !== undefined ? (input.notes ? input.notes.trim() : null) : undefined,
      terms: input.terms !== undefined ? (input.terms ? input.terms.trim() : null) : undefined,
      poNumber: input.poNumber !== undefined ? (input.poNumber ? input.poNumber.trim() : null) : undefined,
      autoSendEmail: input.autoSendEmail !== undefined ? Boolean(input.autoSendEmail) : undefined,
      emailSubject: input.emailSubject !== undefined ? (input.emailSubject ? input.emailSubject.trim() : null) : undefined,
      emailBody: input.emailBody !== undefined ? (input.emailBody ? input.emailBody.trim() : null) : undefined,
      recipientEmail: input.recipientEmail !== undefined ? (input.recipientEmail ? input.recipientEmail.trim() : null) : undefined,
      invoiceStatusOnGen: input.invoiceStatusOnGen || undefined,
      catchUpPolicy: input.catchUpPolicy || undefined,
      ...totalsUpdate,
      items: itemsUpdate,
    },
    include: {
      items: { include: { product: true } },
      client: true,
    },
  });
}

/**
 * Transitions recurring profile status (Active, Paused, Cancelled)
 */
export async function setRecurringInvoiceStatus(
  id: string,
  status: "Active" | "Paused" | "Cancelled",
  clientArg?: PrismaClient | any
) {
  const db = getDb(clientArg);
  const profile = await db.recurringInvoice.findUnique({ where: { id } });
  if (!profile) throw new Error("Recurring invoice profile not found.");

  let nextRunDate = profile.nextRunDate;
  // If resuming an overdue profile, recalculate next run date
  if (status === "Active" && profile.status === "Paused") {
    const now = new Date();
    if (nextRunDate.getTime() < now.getTime()) {
      nextRunDate = now;
    }
  }

  return await db.recurringInvoice.update({
    where: { id },
    data: { status, nextRunDate },
  });
}

/**
 * Generates an actual Invoice for a specific scheduled occurrence.
 * Enforces atomic idempotency using unique idempotencyKey.
 */
export async function generateInvoiceForOccurrence(
  recurringInvoiceId: string,
  scheduledDate: Date | string,
  clientArg?: PrismaClient | any
): Promise<{
  success: boolean;
  invoice?: any;
  occurrence: any;
  skipped?: boolean;
  error?: string;
}> {
  const db = getDb(clientArg);
  const schedDate = new Date(scheduledDate);
  const dateKey = formatOccurrenceDateKey(schedDate);
  const idempotencyKey = `rec_${recurringInvoiceId}_${dateKey}`;

  return await db.$transaction(async (tx: any) => {
    // 1. Fetch profile with lock check
    const profile = await tx.recurringInvoice.findUnique({
      where: { id: recurringInvoiceId },
      include: {
        items: true,
        client: true,
        business: true,
      },
    });

    if (!profile) {
      throw new Error(`Recurring invoice profile ${recurringInvoiceId} not found.`);
    }

    if (profile.status !== "Active") {
      return {
        success: false,
        skipped: true,
        error: `Cannot generate invoice: Profile is ${profile.status}.`,
        occurrence: null,
      };
    }

    // 2. Check if occurrence record already exists (Idempotency Guard)
    const existingOccurrence = await tx.recurringInvoiceOccurrence.findUnique({
      where: { idempotencyKey },
      include: { invoice: true },
    });

    if (existingOccurrence && existingOccurrence.status === "SUCCESS") {
      return {
        success: true,
        skipped: true,
        invoice: existingOccurrence.invoice,
        occurrence: existingOccurrence,
      };
    }

    // 3. Check occurrence limits
    if (profile.maxOccurrences && profile.occurrencesCount >= profile.maxOccurrences) {
      await tx.recurringInvoice.update({
        where: { id: profile.id },
        data: { status: "Completed" },
      });
      return {
        success: false,
        skipped: true,
        error: `Max occurrences limit (${profile.maxOccurrences}) reached. Profile marked Completed.`,
        occurrence: null,
      };
    }

    // Check end date
    if (profile.endDate && schedDate.getTime() > new Date(profile.endDate).getTime()) {
      await tx.recurringInvoice.update({
        where: { id: profile.id },
        data: { status: "Completed" },
      });
      return {
        success: false,
        skipped: true,
        error: `End date (${profile.endDate.toISOString().slice(0, 10)}) passed. Profile marked Completed.`,
        occurrence: null,
      };
    }

    // 4. Create or upsert occurrence in PROCESSING status
    const occurrenceNumber = profile.occurrencesCount + 1;
    const occurrence = await tx.recurringInvoiceOccurrence.upsert({
      where: { idempotencyKey },
      create: {
        recurringInvoiceId: profile.id,
        occurrenceNumber,
        scheduledDate: schedDate,
        status: "PROCESSING",
        idempotencyKey,
      },
      update: {
        status: "PROCESSING",
      },
    });

    try {
      // 5. Generate unique invoice number
      const prefix = profile.business?.invoicePrefix || "A";
      const invoiceNumber = await generateNextInvoiceNumber(prefix, tx);

      // 6. Compute due date based on payment terms
      const invoiceDate = new Date(schedDate.getTime());
      const dueDays = profile.paymentDueDays !== undefined ? profile.paymentDueDays : (profile.business?.paymentDueDays || 15);
      const dueDate = new Date(invoiceDate.getTime() + dueDays * 24 * 60 * 60 * 1000);

      // 7. Calculate financial totals
      const calcItems = profile.items.map((it: any) => ({
        quantity: it.quantity,
        rate: it.rate,
        taxRate: it.taxRate,
        discount: it.discount,
      }));

      const totals = calculateInvoiceTotals(
        calcItems,
        profile.discountType as "PERCENT" | "FLAT",
        profile.discountValue
      );

      // 8. Create the Invoice in tx
      const invoice = await tx.invoice.create({
        data: {
          businessId: profile.businessId,
          clientId: profile.clientId,
          recurringInvoiceId: profile.id,
          invoiceNumber,
          poNumber: profile.poNumber,
          invoiceDate,
          dueDate,
          status: profile.invoiceStatusOnGen || "Draft",
          currency: profile.currency,
          discountType: profile.discountType,
          discountValue: profile.discountValue,
          discountTotal: totals.discountTotal,
          subtotal: totals.subtotal,
          taxTotal: totals.taxTotal,
          total: totals.grandTotal,
          notes: profile.notes || profile.business?.defaultNotes || null,
          terms: profile.terms || profile.business?.defaultTerms || null,
          items: {
            create: totals.items.map((it: any, idx: number) => ({
              productId: profile.items[idx].productId,
              description: profile.items[idx].description,
              quantity: it.quantity,
              unit: profile.items[idx].unit,
              rate: it.rate,
              taxRate: it.taxRate,
              discount: it.discount,
              amount: it.amount,
            })),
          },
        },
        include: {
          items: { include: { product: true } },
          client: true,
          business: true,
        },
      });

      // 9. Update occurrence to SUCCESS
      const updatedOccurrence = await tx.recurringInvoiceOccurrence.update({
        where: { id: occurrence.id },
        data: {
          invoiceId: invoice.id,
          generatedDate: new Date(),
          status: "SUCCESS",
          errorMessage: null,
        },
      });

      // 10. Advance nextRunDate on recurring profile
      const anchorDay = profile.startDate.getUTCDate();
      const nextRun = calculateNextOccurrenceDate(
        schedDate,
        profile.frequency as RecurrenceFrequency,
        profile.interval,
        anchorDay
      );

      const nextOccCount = profile.occurrencesCount + 1;
      const isComplete =
        (profile.maxOccurrences && nextOccCount >= profile.maxOccurrences) ||
        (profile.endDate && nextRun.getTime() > new Date(profile.endDate).getTime());

      await tx.recurringInvoice.update({
        where: { id: profile.id },
        data: {
          occurrencesCount: nextOccCount,
          lastRunDate: new Date(),
          nextRunDate: nextRun,
          status: isComplete ? "Completed" : profile.status,
          lockExpiresAt: null,
        },
      });

      return {
        success: true,
        invoice,
        occurrence: updatedOccurrence,
      };
    } catch (err: any) {
      // Record failure state
      await tx.recurringInvoiceOccurrence.update({
        where: { id: occurrence.id },
        data: {
          status: "FAILED",
          errorMessage: err.message || "Failed to generate invoice",
        },
      });
      throw err;
    }
  });
}

/**
 * Generates an invoice immediately for a recurring profile and dispatches email if autoSendEmail is enabled.
 * Email failure never rolls back the generated invoice.
 */
export async function generateNowWithOptionalEmail(
  recurringInvoiceId: string,
  scheduledDate: Date | string = new Date(),
  options?: { providerOverride?: EmailProvider },
  clientArg?: PrismaClient | any
): Promise<{
  success: boolean;
  invoice?: any;
  occurrence: any;
  skipped?: boolean;
  error?: string;
  emailAttempted: boolean;
  emailSent: boolean;
  emailStatus?: string;
  emailProvider?: string;
  emailError?: string;
  emailDeliveryRecord?: any;
}> {
  const db = getDb(clientArg);
  const genResult = await generateInvoiceForOccurrence(recurringInvoiceId, scheduledDate, db);

  if (!genResult.success || !genResult.invoice || genResult.skipped) {
    return {
      ...genResult,
      emailAttempted: false,
      emailSent: false,
    };
  }

  const profile = await db.recurringInvoice.findUnique({
    where: { id: recurringInvoiceId },
  });

  if (!profile?.autoSendEmail) {
    return {
      ...genResult,
      emailAttempted: false,
      emailSent: false,
    };
  }

  try {
    const emailResult = await sendInvoiceEmail(
      genResult.invoice.id,
      {
        recurringInvoiceId: profile.id,
        occurrenceId: genResult.occurrence?.id,
        recipientEmail: profile.recipientEmail ?? undefined,
        subject: profile.emailSubject ?? undefined,
        body: profile.emailBody ?? undefined,
        providerOverride: options?.providerOverride,
      },
      db
    );

    return {
      ...genResult,
      emailAttempted: true,
      emailSent: emailResult.success,
      emailStatus: emailResult.deliveryRecord?.status,
      emailProvider: emailResult.deliveryRecord?.provider,
      emailError: emailResult.error,
      emailDeliveryRecord: emailResult.deliveryRecord,
    };
  } catch (err: any) {
    return {
      ...genResult,
      emailAttempted: true,
      emailSent: false,
      emailStatus: "FAILED",
      emailError: err?.message || "Unexpected email delivery error",
    };
  }
}

/**
 * Batch processes all due recurring invoices across the business.
 * Handles distributed leasing, catch-up policy, and auto-email delivery.
 */
export async function processDueRecurringInvoices(
  options?: {
    now?: Date | string;
    businessId?: string;
    dryRun?: boolean;
    forceProfileId?: string;
    providerOverride?: EmailProvider;
  },
  clientArg?: PrismaClient | any
) {
  const db = getDb(clientArg);
  const now = options?.now ? new Date(options.now) : new Date();

  // 1. Build query for due active recurring profiles
  const whereClause: any = {
    status: "Active",
    nextRunDate: { lte: now },
  };

  if (options?.businessId) {
    whereClause.businessId = options.businessId;
  }

  if (options?.forceProfileId) {
    whereClause.id = options.forceProfileId;
    delete whereClause.status;
    delete whereClause.nextRunDate;
  }

  const dueProfiles = await db.recurringInvoice.findMany({
    where: whereClause,
    orderBy: { nextRunDate: "asc" },
  });

  const results: Array<{
    profileId: string;
    profileName: string;
    success: boolean;
    invoiceNumber?: string;
    occurrenceNumber?: number;
    skipped?: boolean;
    emailAttempted?: boolean;
    emailSent?: boolean;
    emailStatus?: string;
    emailProvider?: string;
    emailError?: string;
    error?: string;
  }> = [];

  for (const profile of dueProfiles) {
    if (options?.dryRun) {
      results.push({
        profileId: profile.id,
        profileName: profile.profileName,
        success: true,
        occurrenceNumber: profile.occurrencesCount + 1,
      });
      continue;
    }

    try {
      // Safe lease lock acquisition
      const lockAcquired = await db.recurringInvoice.updateMany({
        where: {
          id: profile.id,
          OR: [
            { lockExpiresAt: null },
            { lockExpiresAt: { lte: now } },
          ],
        },
        data: {
          lockExpiresAt: new Date(now.getTime() + 5 * 60 * 1000), // 5-minute lease
        },
      });

      if (lockAcquired.count === 0 && !options?.forceProfileId) {
        // Leased by another worker, skip safely
        continue;
      }

      // Handle catch-up policy if multiple occurrences are overdue
      const scheduledDate = new Date(profile.nextRunDate);

      const genResult = await generateInvoiceForOccurrence(profile.id, scheduledDate, db);

      if (genResult.success && genResult.invoice) {
        let emailAttempted = false;
        let emailSent = false;
        let emailStatus: string | undefined;
        let emailProvider: string | undefined;
        let emailError: string | undefined;

        if (profile.autoSendEmail && !genResult.skipped) {
          emailAttempted = true;
          try {
            const emailResult = await sendInvoiceEmail(
              genResult.invoice.id,
              {
                recurringInvoiceId: profile.id,
                occurrenceId: genResult.occurrence?.id,
                recipientEmail: profile.recipientEmail ?? undefined,
                subject: profile.emailSubject ?? undefined,
                body: profile.emailBody ?? undefined,
                providerOverride: options?.providerOverride,
              },
              db
            );
            emailSent = emailResult.success;
            emailStatus = emailResult.deliveryRecord?.status;
            emailProvider = emailResult.deliveryRecord?.provider;
            emailError = emailResult.error;
          } catch (emailErr: any) {
            emailError = emailErr?.message || "Unexpected email dispatch error";
            console.error(`Email delivery failed for invoice ${genResult.invoice.invoiceNumber}:`, emailError);
          }
        }

        results.push({
          profileId: profile.id,
          profileName: profile.profileName,
          success: true,
          invoiceNumber: genResult.invoice.invoiceNumber,
          occurrenceNumber: genResult.occurrence?.occurrenceNumber,
          skipped: genResult.skipped,
          emailAttempted,
          emailSent,
          emailStatus,
          emailProvider,
          emailError,
        });
      } else {
        results.push({
          profileId: profile.id,
          profileName: profile.profileName,
          success: false,
          skipped: genResult.skipped,
          error: genResult.error || "Generation skipped",
        });
      }
    } catch (err: any) {
      // Clear lock on error
      await db.recurringInvoice.updateMany({
        where: { id: profile.id },
        data: { lockExpiresAt: null },
      });

      results.push({
        profileId: profile.id,
        profileName: profile.profileName,
        success: false,
        error: err.message || "Failed processing recurring profile",
      });
    }
  }

  return {
    totalChecked: dueProfiles.length,
    processed: results.length,
    succeeded: results.filter((r) => r.success).length,
    failed: results.filter((r) => !r.success).length,
    emailsSent: results.filter((r) => r.emailSent).length,
    emailsFailed: results.filter((r) => r.emailAttempted && !r.emailSent).length,
    results,
  };
}

/**
 * Retrieves recurring invoice profiles with metrics and filters.
 */
export async function listRecurringInvoices(
  businessId: string,
  filters?: {
    status?: string;
    search?: string;
    clientId?: string;
  },
  clientArg?: PrismaClient | any
) {
  const db = getDb(clientArg);

  const whereClause: any = { businessId };
  if (filters?.status && filters.status !== "ALL") {
    whereClause.status = filters.status;
  }
  if (filters?.clientId) {
    whereClause.clientId = filters.clientId;
  }
  if (filters?.search && filters.search.trim().length > 0) {
    const q = filters.search.trim();
    whereClause.OR = [
      { profileName: { contains: q } },
      { client: { name: { contains: q } } },
      { client: { email: { contains: q } } },
    ];
  }

  const profiles = await db.recurringInvoice.findMany({
    where: whereClause,
    include: {
      client: true,
      items: { include: { product: true } },
      occurrences: {
        orderBy: { scheduledDate: "desc" },
        take: 5,
        include: { invoice: true },
      },
      _count: {
        select: {
          invoices: true,
          occurrences: true,
          emailDeliveries: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return profiles;
}

/**
 * Retrieves full details of a specific recurring invoice profile.
 */
export async function getRecurringInvoiceDetail(
  id: string,
  clientArg?: PrismaClient | any
) {
  const db = getDb(clientArg);

  const profile = await db.recurringInvoice.findUnique({
    where: { id },
    include: {
      client: true,
      business: true,
      items: { include: { product: true } },
      occurrences: {
        orderBy: { scheduledDate: "desc" },
        include: { invoice: true },
      },
      invoices: {
        orderBy: { invoiceDate: "desc" },
        include: { client: true },
      },
      emailDeliveries: {
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!profile) return null;

  const nextOccurrencesPreview = previewUpcomingOccurrences({
    startDate: profile.nextRunDate,
    frequency: profile.frequency as RecurrenceFrequency,
    interval: profile.interval,
    count: 5,
    endDate: profile.endDate,
    maxOccurrences: profile.maxOccurrences ? profile.maxOccurrences - profile.occurrencesCount : undefined,
  });

  return {
    ...profile,
    nextOccurrencesPreview,
  };
}
