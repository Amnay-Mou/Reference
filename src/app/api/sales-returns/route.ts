import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getInvoiceReturnEligibility,
  getEligibleInvoicesForReturn,
  createSalesReturn,
  confirmSalesReturn,
} from "@/lib/returns";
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
    const getEligibleInvoices =
      searchParams.get("eligibleInvoices") === "true" ||
      searchParams.get("action") === "eligible-invoices";
    const status = searchParams.get("status");

    // Fetch single sales return by ID for preview
    if (id) {
      const salesReturn = await prisma.salesReturn.findUnique({
        where: { id },
        include: {
          client: true,
          invoice: true,
          creditNotes: true,
          warehouse: true,
          items: {
            include: {
              product: true,
            },
          },
        },
      });
      if (!salesReturn) {
        return NextResponse.json({ success: false, error: "Sales return not found." }, { status: 404 });
      }
      const movements = await prisma.stockMovement.findMany({
        where: { reference: `RET-${salesReturn.returnNumber}` },
        include: { warehouse: true },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({
        success: true,
        salesReturn: {
          ...salesReturn,
          stockMovements: movements,
        },
      });
    }

    // Return list of all eligible invoices for return
    if (getEligibleInvoices) {
      const eligibleInvoices = await getEligibleInvoicesForReturn();
      return NextResponse.json({ success: true, eligibleInvoices });
    }

    if (invoiceId && checkEligibility) {
      const eligibility = await getInvoiceReturnEligibility(invoiceId);
      if (!eligibility) {
        return NextResponse.json({ success: false, error: "Invoice not found." }, { status: 404 });
      }
      return NextResponse.json({ success: true, eligibility });
    }

    const business = await prisma.business.findFirst();
    if (!business) {
      return NextResponse.json({ success: true, salesReturns: [] });
    }

    const salesReturns = await prisma.salesReturn.findMany({
      where: {
        businessId: business.id,
        ...(invoiceId ? { invoiceId } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        client: true,
        invoice: true,
        creditNotes: true,
        warehouse: true,
        items: {
          include: {
            product: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return NextResponse.json({ success: true, salesReturns });
  } catch (error: any) {
    console.error("GET /api/sales-returns error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch sales returns." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { invoiceId, warehouseId, returnDate, status, reason, notes, items } = body;

    if (!invoiceId) {
      return NextResponse.json(
        { success: false, error: "Invoice ID is required." },
        { status: 400 }
      );
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { success: false, error: "At least one return line item is required." },
        { status: 400 }
      );
    }

    const createdReturn = await createSalesReturn({
      invoiceId,
      warehouseId,
      returnDate,
      status: status || "Draft",
      reason,
      notes,
      items,
    });

    return NextResponse.json({ success: true, salesReturn: createdReturn }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/sales-returns error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to create sales return." },
      { status: 400 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { id, action } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Sales return ID is required." },
        { status: 400 }
      );
    }

    if (action === "confirm") {
      const confirmed = await confirmSalesReturn(id);
      return NextResponse.json({ success: true, salesReturn: confirmed });
    }

    if (action === "cancel") {
      const sr = await prisma.salesReturn.findUnique({
        where: { id },
        include: { items: true },
      });

      if (!sr) {
        return NextResponse.json({ success: false, error: "Sales return not found." }, { status: 404 });
      }

      if (sr.status === "Confirmed") {
        return NextResponse.json(
          { success: false, error: "Cannot cancel a confirmed sales return." },
          { status: 400 }
        );
      }

      const cancelled = await prisma.salesReturn.update({
        where: { id },
        data: { status: "Cancelled" },
      });

      return NextResponse.json({ success: true, salesReturn: cancelled });
    }

    return NextResponse.json(
      { success: false, error: "Invalid action specified." },
      { status: 400 }
    );
  } catch (error: any) {
    console.error("PUT /api/sales-returns error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update sales return." },
      { status: 400 }
    );
  }
}
