import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  listWarehouseStockAdjustments,
  getWarehouseStockAdjustment,
  createWarehouseStockAdjustment,
  confirmWarehouseStockAdjustment,
  reverseWarehouseStockAdjustment,
  cancelWarehouseStockAdjustment,
  deleteWarehouseStockAdjustment,
} from "@/lib/warehouse";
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
        { success: false, error: "No business profile found." },
        { status: 404 }
      );
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const status = searchParams.get("status") || undefined;
    const warehouseId = searchParams.get("warehouseId") || undefined;
    const productId = searchParams.get("productId") || undefined;
    const type = searchParams.get("type") || undefined;
    const search = searchParams.get("search") || searchParams.get("q") || undefined;

    if (id) {
      const adjustment = await getWarehouseStockAdjustment(id);
      if (!adjustment) {
        return NextResponse.json(
          { success: false, error: "Stock adjustment not found." },
          { status: 404 }
        );
      }
      const serialized = {
        ...adjustment,
        type: (adjustment as any).adjustmentType || (adjustment as any).type,
        adjustmentType: (adjustment as any).adjustmentType || (adjustment as any).type,
      };
      return NextResponse.json({ success: true, data: serialized });
    }

    const adjustments = await listWarehouseStockAdjustments(businessId, {
      status,
      warehouseId,
      productId,
      type,
      search,
    });

    const serialized = adjustments.map((a: any) => ({
      ...a,
      type: a.adjustmentType || a.type,
      adjustmentType: a.adjustmentType || a.type,
    }));

    return NextResponse.json({
      success: true,
      data: serialized,
      count: serialized.length,
    });
  } catch (error: any) {
    console.error("GET /api/warehouses/adjustments error:", error);
    if (error?.code === "P2021" || error?.message?.includes("no such table")) {
      return NextResponse.json({
        success: true,
        unmigrated: true,
        data: [],
        count: 0,
        message: "Warehouse stock adjustment table pending schema migration.",
      });
    }
    return NextResponse.json(
      { success: false, error: error.message || "Failed to retrieve stock adjustments." },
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
        { success: false, error: "No business profile found." },
        { status: 404 }
      );
    }

    const body = await req.json();

    if (body.action === "confirm") {
      if (!body.id) {
        return NextResponse.json({ success: false, error: "Adjustment ID is required for confirmation." }, { status: 400 });
      }
      const trackingOpts = body.trackingOptions || (body.batchId || body.batch || body.serialNumbers || body.serialIds ? {
        batchId: body.batchId,
        batch: body.batch,
        serialNumbers: body.serialNumbers,
        serialIds: body.serialIds,
      } : undefined);
      const result = await confirmWarehouseStockAdjustment(body.id, trackingOpts);
      return NextResponse.json({
        success: true,
        message: `Stock adjustment "${result.adjustment.adjustmentNumber}" confirmed successfully.`,
        data: result,
      });
    }

    if (body.action === "reverse") {
      if (!body.id) {
        return NextResponse.json({ success: false, error: "Adjustment ID is required for reversal." }, { status: 400 });
      }
      const cleanReason = String(body.reason || "").trim();
      if (!cleanReason) {
        return NextResponse.json({ success: false, error: "A valid reversal reason is required." }, { status: 400 });
      }
      const result = await reverseWarehouseStockAdjustment(body.id, cleanReason);
      const serializedAdjustment = {
        ...result.adjustment,
        type: (result.adjustment as any).adjustmentType || (result.adjustment as any).type,
        adjustmentType: (result.adjustment as any).adjustmentType || (result.adjustment as any).type,
      };
      return NextResponse.json({
        success: true,
        message: `Stock adjustment "${result.adjustment.adjustmentNumber}" reversed successfully.`,
        data: {
          ...result,
          adjustment: serializedAdjustment,
        },
      });
    }

    if (body.action === "cancel") {
      if (!body.id) {
        return NextResponse.json({ success: false, error: "Adjustment ID is required for cancellation." }, { status: 400 });
      }
      const cancelled = await cancelWarehouseStockAdjustment(body.id);
      return NextResponse.json({
        success: true,
        message: `Stock adjustment "${cancelled.adjustmentNumber}" cancelled.`,
        data: cancelled,
      });
    }

    if (body.action === "update-tracking" || body.action === "update") {
      if (!body.id) {
        return NextResponse.json({ success: false, error: "Adjustment ID is required for update." }, { status: 400 });
      }
      const adj = await prisma.warehouseStockAdjustment.findUnique({ where: { id: body.id } });
      if (!adj) return NextResponse.json({ success: false, error: "Adjustment not found." }, { status: 404 });
      if (adj.status !== "Draft") return NextResponse.json({ success: false, error: "Only draft adjustments can be updated." }, { status: 400 });
      
      let existingNote = adj.notes || "";
      if (existingNote.startsWith("{")) {
        try {
          const parsed = JSON.parse(existingNote);
          if (parsed && typeof parsed === "object" && "note" in parsed) existingNote = parsed.note;
        } catch {}
      }
      const trackingOpts = body.trackingOptions || (body.batchId || body.batch || body.serialNumbers || body.serialIds ? {
        batchId: body.batchId,
        batch: body.batch,
        serialNumbers: body.serialNumbers,
        serialIds: body.serialIds,
      } : undefined);
      
      const newNotes = trackingOpts ? JSON.stringify({
        note: existingNote,
        tracking: trackingOpts,
      }) : existingNote;

      const updated = await prisma.warehouseStockAdjustment.update({
        where: { id: body.id },
        data: { notes: newNotes },
      });
      return NextResponse.json({ success: true, message: "Adjustment tracking updated successfully.", data: updated });
    }

    // Standard draft creation
    const adjustmentType = body.adjustmentType || body.type;
    const trackingOptions = body.trackingOptions || (body.batchId || body.batch || body.serialNumbers || body.serialIds ? {
      batchId: body.batchId,
      batch: body.batch,
      serialNumbers: body.serialNumbers,
      serialIds: body.serialIds,
    } : undefined);

    const adjustment = await createWarehouseStockAdjustment({
      businessId,
      warehouseId: body.warehouseId,
      productId: body.productId,
      adjustmentType,
      quantity: body.quantity,
      reason: body.reason,
      notes: body.notes,
      adjustmentDate: body.adjustmentDate,
      trackingOptions,
    });

    if (body.confirmImmediately) {
      const confirmedResult = await confirmWarehouseStockAdjustment(adjustment.id, trackingOptions);
      return NextResponse.json(
        {
          success: true,
          message: `Stock adjustment "${adjustment.adjustmentNumber}" created and confirmed successfully.`,
          data: confirmedResult.adjustment,
        },
        { status: 201 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: `Stock adjustment "${adjustment.adjustmentNumber}" created as Draft.`,
        data: adjustment,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/warehouses/adjustments error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to process stock adjustment." },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Adjustment ID is required for deletion." },
        { status: 400 }
      );
    }

    const result = await deleteWarehouseStockAdjustment(id);
    return NextResponse.json(result);
  } catch (error: any) {
    console.error("DELETE /api/warehouses/adjustments error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to delete stock adjustment." },
      { status: 400 }
    );
  }
}
