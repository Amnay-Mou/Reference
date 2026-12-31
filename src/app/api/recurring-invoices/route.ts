import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  createRecurringInvoice,
  updateRecurringInvoice,
  setRecurringInvoiceStatus,
  listRecurringInvoices,
  getRecurringInvoiceDetail,
  previewUpcomingOccurrences,
  generateNowWithOptionalEmail,
  processDueRecurringInvoices,
  type RecurrenceFrequency,
} from "@/lib/recurring-invoices";
import { requireApiAuth } from "@/lib/api-auth";

async function getBusinessId(): Promise<string | null> {
  const business = await prisma.business.findFirst();
  return business ? business.id : null;
}

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const businessId = await getBusinessId();
    if (!businessId) {
      return NextResponse.json(
        { success: false, error: "Business profile not found." },
        { status: 404 }
      );
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const action = searchParams.get("action");
    const status = searchParams.get("status") || undefined;
    const search = searchParams.get("q") || undefined;
    const clientId = searchParams.get("clientId") || undefined;

    // 1. Preview upcoming schedule dates
    if (action === "preview") {
      const startDate = searchParams.get("startDate") || new Date().toISOString();
      const frequency = (searchParams.get("frequency") || "MONTHLY") as RecurrenceFrequency;
      const interval = parseInt(searchParams.get("interval") || "1", 10);
      const count = parseInt(searchParams.get("count") || "5", 10);
      const endDate = searchParams.get("endDate") || undefined;
      const maxOccurrences = searchParams.get("maxOccurrences")
        ? parseInt(searchParams.get("maxOccurrences")!, 10)
        : undefined;

      const previews = previewUpcomingOccurrences({
        startDate,
        frequency,
        interval,
        count,
        endDate,
        maxOccurrences,
      });

      return NextResponse.json({ success: true, previews });
    }

    // 2. Fetch single recurring profile detail
    if (id) {
      const detail = await getRecurringInvoiceDetail(id);
      if (!detail) {
        return NextResponse.json(
          { success: false, error: "Recurring invoice profile not found." },
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true, data: detail });
    }

    // 3. List recurring profiles
    const profiles = await listRecurringInvoices(businessId, {
      status,
      search,
      clientId,
    });

    return NextResponse.json({ success: true, data: profiles });
  } catch (error: any) {
    console.error("GET /api/recurring-invoices error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load recurring invoices." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const businessId = await getBusinessId();
    if (!businessId) {
      return NextResponse.json(
        { success: false, error: "Business profile not found." },
        { status: 404 }
      );
    }

    const body = await req.json();
    const profile = await createRecurringInvoice({
      ...body,
      businessId,
    });

    return NextResponse.json({
      success: true,
      message: `Recurring profile "${profile.profileName}" created successfully.`,
      data: profile,
    });
  } catch (error: any) {
    console.error("POST /api/recurring-invoices error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to create recurring invoice profile." },
      { status: 400 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const businessId = await getBusinessId();
    if (!businessId) {
      return NextResponse.json(
        { success: false, error: "Business profile not found." },
        { status: 404 }
      );
    }

    const body = await req.json();
    const { id, action, ...updateData } = body;

    // Batch manual processing from UI (authenticated single-tenant workspace)
    if (action === "process-due") {
      const summary = await processDueRecurringInvoices({
        businessId,
        now: new Date(),
      });
      return NextResponse.json({
        success: true,
        message: `Processed ${summary.processed} profile(s): ${summary.succeeded} invoice(s) generated, ${summary.emailsSent} email(s) accepted, ${summary.emailsFailed} email(s) failed.`,
        data: summary,
      });
    }

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Profile ID is required." },
        { status: 400 }
      );
    }

    // Lifecycle actions: Pause, Resume, Cancel, Generate-Now

    if (action === "pause") {
      const updated = await setRecurringInvoiceStatus(id, "Paused");
      return NextResponse.json({
        success: true,
        message: `Recurring invoice "${updated.profileName}" paused.`,
        data: updated,
      });
    }

    if (action === "resume") {
      const updated = await setRecurringInvoiceStatus(id, "Active");
      return NextResponse.json({
        success: true,
        message: `Recurring invoice "${updated.profileName}" resumed.`,
        data: updated,
      });
    }

    if (action === "cancel") {
      const updated = await setRecurringInvoiceStatus(id, "Cancelled");
      return NextResponse.json({
        success: true,
        message: `Recurring invoice "${updated.profileName}" cancelled.`,
        data: updated,
      });
    }

    if (action === "generate-now") {
      const profile = await prisma.recurringInvoice.findUnique({ where: { id } });
      if (!profile) {
        return NextResponse.json(
          { success: false, error: "Recurring invoice profile not found." },
          { status: 404 }
        );
      }
      const schedDate = new Date();
      const result = await generateNowWithOptionalEmail(id, schedDate);

      let message = "Generation completed.";
      if (result.invoice) {
        if (result.skipped) {
          message = `Occurrence already generated (${result.invoice.invoiceNumber}).`;
        } else if (!result.emailAttempted) {
          message = `Invoice ${result.invoice.invoiceNumber} generated (auto-email disabled).`;
        } else if (result.emailSent) {
          const modeLabel = result.emailStatus === "MOCK_SENT" ? "simulated via mock" : `accepted by ${result.emailProvider || "SMTP"}`;
          message = `Invoice ${result.invoice.invoiceNumber} generated and email ${modeLabel}.`;
        } else {
          message = `Invoice ${result.invoice.invoiceNumber} generated, but email delivery failed: ${result.emailError || "Unknown error"}`;
        }
      }

      return NextResponse.json({
        success: result.success,
        message,
        data: result,
      });
    }

    // Standard profile update
    const updated = await updateRecurringInvoice(id, updateData);
    return NextResponse.json({
      success: true,
      message: `Recurring invoice "${updated.profileName}" updated successfully.`,
      data: updated,
    });
  } catch (error: any) {
    console.error("PUT /api/recurring-invoices error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update recurring invoice profile." },
      { status: 400 }
    );
  }
}
