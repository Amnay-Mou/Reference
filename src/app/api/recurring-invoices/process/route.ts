import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { processDueRecurringInvoices } from "@/lib/recurring-invoices";
import { verifyCronAuthorization } from "@/lib/cron-auth";

async function getBusinessId(): Promise<string | null> {
  const business = await prisma.business.findFirst();
  return business ? business.id : null;
}

export async function GET() {
  return NextResponse.json(
    {
      success: false,
      error: "Method not allowed. Use POST with Authorization: Bearer <CRON_SECRET>.",
    },
    { status: 405 }
  );
}

export async function POST(req: NextRequest) {
  try {
    const authResult = verifyCronAuthorization(req.headers.get("authorization"));
    if (!authResult.authorized) {
      return NextResponse.json(
        { success: false, error: authResult.error },
        { status: authResult.status }
      );
    }

    const { searchParams } = new URL(req.url);
    const dryRun = searchParams.get("dryRun") === "true";
    const forceProfileId = searchParams.get("profileId") || undefined;
    const nowParam = searchParams.get("now");

    const businessId = await getBusinessId();

    const summary = await processDueRecurringInvoices({
      businessId: businessId || undefined,
      now: nowParam ? new Date(nowParam) : new Date(),
      dryRun,
      forceProfileId,
    });

    // Return sanitized summary (no personal emails, no stack traces, no credentials)
    const sanitizedResults = summary.results.map((r) => ({
      profileId: r.profileId,
      profileName: r.profileName,
      success: r.success,
      invoiceNumber: r.invoiceNumber,
      occurrenceNumber: r.occurrenceNumber,
      skipped: r.skipped,
      emailAttempted: r.emailAttempted,
      emailSent: r.emailSent,
      emailStatus: r.emailStatus,
      emailProvider: r.emailProvider,
      error: r.error || r.emailError,
    }));

    return NextResponse.json({
      success: true,
      message: `Processed ${summary.processed} profile(s): ${summary.succeeded} succeeded, ${summary.failed} failed, ${summary.emailsSent} email(s) sent, ${summary.emailsFailed} email(s) failed.`,
      data: {
        totalChecked: summary.totalChecked,
        processed: summary.processed,
        succeeded: summary.succeeded,
        failed: summary.failed,
        emailsSent: summary.emailsSent,
        emailsFailed: summary.emailsFailed,
        results: sanitizedResults,
      },
    });
  } catch (error: any) {
    console.error("Error in POST /api/recurring-invoices/process:", error?.message || "Unknown error");
    return NextResponse.json(
      { success: false, error: "Failed processing recurring invoices." },
      { status: 500 }
    );
  }
}
