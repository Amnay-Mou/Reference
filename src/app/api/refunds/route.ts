import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getCreditNoteRefundEligibility,
  createCustomerRefund,
} from "@/lib/refunds";
import { requireApiAuth } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const creditNoteId = searchParams.get("creditNoteId");
    const checkEligibility = searchParams.get("eligibility") === "true";
    const invoiceId = searchParams.get("invoiceId");

    // Fetch single refund by ID for preview
    if (id) {
      const refund = await prisma.customerRefund.findUnique({
        where: { id },
        include: {
          client: true,
          creditNote: {
            include: {
              refunds: {
                select: { id: true, refundNumber: true, amount: true, refundDate: true, paymentMethod: true, reference: true },
                orderBy: { refundDate: "desc" },
              },
            },
          },
          invoice: true,
        },
      });
      if (!refund) {
        return NextResponse.json({ success: false, error: "Customer refund not found." }, { status: 404 });
      }
      return NextResponse.json({ success: true, refund });
    }

    if (creditNoteId && checkEligibility) {
      const eligibility = await getCreditNoteRefundEligibility(creditNoteId);
      if (!eligibility) {
        return NextResponse.json({ success: false, error: "Credit Note not found." }, { status: 404 });
      }
      return NextResponse.json({ success: true, eligibility });
    }

    const business = await prisma.business.findFirst();
    if (!business) {
      return NextResponse.json({ success: true, refunds: [] });
    }

    const refunds = await prisma.customerRefund.findMany({
      where: {
        businessId: business.id,
        ...(creditNoteId ? { creditNoteId } : {}),
        ...(invoiceId ? { invoiceId } : {}),
      },
      include: {
        client: true,
        creditNote: {
          include: {
            refunds: {
              select: { id: true, refundNumber: true, amount: true, refundDate: true },
              orderBy: { refundDate: "desc" },
            },
          },
        },
        invoice: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return NextResponse.json({ success: true, refunds });
  } catch (error: any) {
    console.error("GET /api/refunds error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch customer refunds." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { creditNoteId, amount, refundDate, paymentMethod, reference, notes } = body;

    if (!creditNoteId) {
      return NextResponse.json(
        { success: false, error: "Credit note ID is required." },
        { status: 400 }
      );
    }

    if (!amount || Number(amount) <= 0) {
      return NextResponse.json(
        { success: false, error: "Valid refund amount greater than 0 is required." },
        { status: 400 }
      );
    }

    const createdRefund = await createCustomerRefund({
      creditNoteId,
      amount: Number(amount),
      refundDate,
      paymentMethod,
      reference,
      notes,
    });

    return NextResponse.json({ success: true, refund: createdRefund }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/refunds error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to record customer refund." },
      { status: 400 }
    );
  }
}
