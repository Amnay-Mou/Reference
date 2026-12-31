import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getInvoiceCreditEligibility,
  createCreditNote,
  voidCreditNote,
} from "@/lib/credit-notes";
import { requireApiAuth } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const invoiceId = searchParams.get("invoiceId");
    const checkEligibility = searchParams.get("eligibility") === "true";
    const status = searchParams.get("status");

    // Fetch single credit note by ID for preview
    if (id) {
      const creditNote = await prisma.creditNote.findUnique({
        where: { id },
        include: {
          client: true,
          invoice: true,
          salesReturn: true,
          items: true,
          refunds: {
            orderBy: { refundDate: "desc" },
          },
        },
      });
      if (!creditNote) {
        return NextResponse.json({ success: false, error: "Credit note not found." }, { status: 404 });
      }
      return NextResponse.json({ success: true, creditNote });
    }

    if (invoiceId && checkEligibility) {
      const eligibility = await getInvoiceCreditEligibility(invoiceId);
      if (!eligibility) {
        return NextResponse.json({ success: false, error: "Invoice not found." }, { status: 404 });
      }
      return NextResponse.json({ success: true, eligibility });
    }

    const business = await prisma.business.findFirst();
    if (!business) {
      return NextResponse.json({ success: true, creditNotes: [] });
    }

    const creditNotes = await prisma.creditNote.findMany({
      where: {
        businessId: business.id,
        ...(invoiceId ? { invoiceId } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        client: true,
        invoice: true,
        salesReturn: true,
        items: true,
        refunds: {
          orderBy: { refundDate: "desc" },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return NextResponse.json({ success: true, creditNotes });
  } catch (error: any) {
    console.error("GET /api/credit-notes error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch credit notes." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { invoiceId, salesReturnId, creditNoteDate, status, reason, notes, items } = body;

    if (!invoiceId) {
      return NextResponse.json(
        { success: false, error: "Invoice ID is required." },
        { status: 400 }
      );
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { success: false, error: "At least one credit line item is required." },
        { status: 400 }
      );
    }

    const createdCreditNote = await createCreditNote({
      invoiceId,
      salesReturnId,
      creditNoteDate,
      status: status || "Issued",
      reason,
      notes,
      items,
    });

    return NextResponse.json({ success: true, creditNote: createdCreditNote }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/credit-notes error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to create credit note." },
      { status: 400 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { id, action, reason } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Credit note ID is required." },
        { status: 400 }
      );
    }

    if (action === "void") {
      const voided = await voidCreditNote(id, reason);
      return NextResponse.json({ success: true, creditNote: voided });
    }

    return NextResponse.json(
      { success: false, error: "Invalid action specified." },
      { status: 400 }
    );
  } catch (error: any) {
    console.error("PUT /api/credit-notes error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update credit note." },
      { status: 400 }
    );
  }
}
