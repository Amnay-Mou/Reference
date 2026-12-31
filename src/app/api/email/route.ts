import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  sendInvoiceEmail,
  retryEmailDelivery,
  listEmailDeliveries,
} from "@/lib/email-service";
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
    const status = searchParams.get("status") || undefined;
    const invoiceId = searchParams.get("invoiceId") || undefined;
    const recurringInvoiceId = searchParams.get("recurringInvoiceId") || undefined;

    const deliveries = await listEmailDeliveries(businessId, {
      status,
      invoiceId,
      recurringInvoiceId,
    });

    return NextResponse.json({ success: true, data: deliveries });
  } catch (error: any) {
    console.error("GET /api/email error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load email history." },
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
    const { action, invoiceId, deliveryId, recipientEmail, subject, body: customBody } = body;

    if (action === "retry") {
      if (!deliveryId) {
        return NextResponse.json(
          { success: false, error: "deliveryId is required to retry email." },
          { status: 400 }
        );
      }
      const result = await retryEmailDelivery(deliveryId);
      const statusLabel = result.deliveryRecord?.status;
      const msg = result.success
        ? statusLabel === "MOCK_SENT"
          ? "Email retry simulated (mock provider)."
          : "Email retry accepted by SMTP."
        : result.error || "Email retry failed.";
      return NextResponse.json({
        success: result.success,
        message: msg,
        error: result.success ? undefined : result.error,
        data: result,
      });
    }

    // Default: Send invoice email
    if (!invoiceId) {
      return NextResponse.json(
        { success: false, error: "invoiceId is required to send invoice email." },
        { status: 400 }
      );
    }

    const result = await sendInvoiceEmail(invoiceId, {
      recipientEmail,
      subject,
      body: customBody,
    });

    const statusLabel = result.deliveryRecord?.status;
    const msg = result.success
      ? statusLabel === "MOCK_SENT"
        ? `Invoice email simulated (${result.deliveryRecord.provider}).`
        : `Invoice email accepted by SMTP (${result.deliveryRecord.provider}).`
      : result.error || "Failed to deliver invoice email.";

    return NextResponse.json({
      success: result.success,
      message: msg,
      error: result.success ? undefined : result.error,
      data: result,
    });
  } catch (error: any) {
    console.error("POST /api/email error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Email operation failed." },
      { status: 400 }
    );
  }
}
