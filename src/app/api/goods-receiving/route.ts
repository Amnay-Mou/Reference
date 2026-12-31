import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  generateNextGRNNumber,
  confirmGoodsReceipt,
  cancelOrReverseGoodsReceipt,
} from "@/lib/purchasing";
import { requireApiAuth } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const action = searchParams.get("action");
    const purchaseOrderId = searchParams.get("purchaseOrderId");
    const status = searchParams.get("status");

    // Next available GRN number
    if (action === "next-number") {
      const nextNumber = await generateNextGRNNumber();
      return NextResponse.json({ success: true, nextNumber });
    }

    // Single GRN by ID
    if (id) {
      const grn = await prisma.goodsReceivingNote.findUnique({
        where: { id },
        include: {
          warehouse: true,
          purchaseOrder: {
            include: {
              items: true,
            },
          },
          vendor: true,
          items: {
            include: {
              product: true,
              purchaseOrderItem: true,
            },
          },
        },
      });

      if (!grn) {
        return NextResponse.json({ success: false, error: "Goods Receiving Note not found." }, { status: 404 });
      }

      // Also fetch related stock movements matching this GRN reference
      const stockMovements = await prisma.stockMovement.findMany({
        where: {
          reference: { in: [grn.grnNumber, `REV-${grn.grnNumber}`] },
        },
        include: { product: true, warehouse: true },
        orderBy: { createdAt: "asc" },
      });

      return NextResponse.json({ success: true, grn, stockMovements });
    }

    // List GRNs with optional filters
    const business = await prisma.business.findFirst();
    const where: any = {};
    if (business) {
      where.businessId = business.id;
    }
    if (purchaseOrderId) {
      where.purchaseOrderId = purchaseOrderId;
    }
    if (status && status !== "ALL") {
      where.status = status;
    }

    const goodsReceivingNotes = await prisma.goodsReceivingNote.findMany({
      where,
      include: {
        warehouse: true,
        vendor: true,
        purchaseOrder: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            orderDate: true,
          },
        },
        items: {
          include: {
            product: true,
          },
        },
      },
      orderBy: { receiptDate: "desc" },
    });

    return NextResponse.json({ success: true, goodsReceivingNotes });
  } catch (err: any) {
    console.error("GET /api/goods-receiving error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const {
      purchaseOrderId,
      warehouseId,
      grnNumber,
      receiptDate,
      deliveryReference,
      notes,
      items,
    } = body;

    if (!purchaseOrderId) {
      return NextResponse.json({ success: false, error: "Purchase Order ID is required." }, { status: 400 });
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { success: false, error: "At least one item must be received." },
        { status: 400 }
      );
    }

    const result = await confirmGoodsReceipt({
      purchaseOrderId,
      warehouseId: warehouseId || undefined,
      grnNumber,
      receiptDate,
      deliveryReference,
      notes,
      items,
    });

    return NextResponse.json({
      success: true,
      grn: result.grn,
      purchaseOrder: result.purchaseOrder,
      itemsReceivedCount: result.itemsReceivedCount,
      totalQuantityReceived: result.totalQuantityReceived,
      stockMovements: result.stockMovements,
    });
  } catch (err: any) {
    console.error("POST /api/goods-receiving error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { id, action, reason } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: "GRN ID is required." }, { status: 400 });
    }

    if (action === "cancel" || action === "reverse") {
      const result = await cancelOrReverseGoodsReceipt(
        id,
        reason || "User requested cancellation of goods receipt"
      );

      return NextResponse.json({
        success: true,
        grn: result.grn,
        purchaseOrder: result.purchaseOrder,
        reversalMovements: result.reversalMovements,
      });
    }

    return NextResponse.json({ success: false, error: `Unsupported action '${action}'.` }, { status: 400 });
  } catch (err: any) {
    console.error("PATCH /api/goods-receiving error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
