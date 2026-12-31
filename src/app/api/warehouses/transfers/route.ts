import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  listWarehouseTransfers,
  getWarehouseTransfer,
  createWarehouseTransfer,
  updateWarehouseTransferTracking,
  confirmWarehouseTransfer,
  reverseWarehouseTransfer,
  cancelWarehouseTransfer,
  deleteWarehouseTransfer,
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
    const search = searchParams.get("search") || searchParams.get("q") || undefined;

    if (id) {
      const transfer = await getWarehouseTransfer(id);
      if (!transfer) {
        return NextResponse.json(
          { success: false, error: "Warehouse transfer not found." },
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true, data: transfer });
    }

    const transfers = await listWarehouseTransfers(businessId, {
      status,
      warehouseId,
      search,
    });

    return NextResponse.json({
      success: true,
      data: transfers,
      count: transfers.length,
    });
  } catch (error: any) {
    console.error("GET /api/warehouses/transfers error:", error);
    if (error?.code === "P2021" || error?.message?.includes("no such table")) {
      return NextResponse.json({
        success: true,
        unmigrated: true,
        data: [],
        count: 0,
        message: "Warehouse transfer table pending schema migration.",
      });
    }
    return NextResponse.json(
      { success: false, error: error.message || "Failed to retrieve transfers." },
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
        return NextResponse.json({ success: false, error: "Transfer ID is required for confirmation." }, { status: 400 });
      }
      const confirmed = await confirmWarehouseTransfer(body.id, { itemTracking: body.itemTracking });
      return NextResponse.json({
        success: true,
        message: `Warehouse transfer "${confirmed.transferNumber}" confirmed successfully.`,
        data: confirmed,
      });
    }

    if (body.action === "update-tracking" || body.action === "update") {
      if (!body.id) {
        return NextResponse.json({ success: false, error: "Transfer ID is required." }, { status: 400 });
      }
      const updated = await updateWarehouseTransferTracking(body.id, body.itemTracking || {});
      return NextResponse.json({
        success: true,
        message: "Transfer tracking allocations saved.",
        data: updated,
      });
    }

    if (body.action === "reverse") {
      if (!body.id) {
        return NextResponse.json({ success: false, error: "Transfer ID is required for reversal." }, { status: 400 });
      }
      const reversed = await reverseWarehouseTransfer(body.id, body.reason);
      return NextResponse.json({
        success: true,
        message: `Warehouse transfer "${reversed.transferNumber}" reversed successfully.`,
        data: reversed,
      });
    }

    if (body.action === "cancel") {
      if (!body.id) {
        return NextResponse.json({ success: false, error: "Transfer ID is required for cancellation." }, { status: 400 });
      }
      const cancelled = await cancelWarehouseTransfer(body.id);
      return NextResponse.json({
        success: true,
        message: `Warehouse transfer "${cancelled.transferNumber}" cancelled.`,
        data: cancelled,
      });
    }

    // Standard draft creation
    const transfer = await createWarehouseTransfer({
      businessId,
      sourceWarehouseId: body.sourceWarehouseId,
      destinationWarehouseId: body.destinationWarehouseId,
      transferDate: body.transferDate,
      reference: body.reference,
      notes: body.notes,
      items: body.items,
      itemTracking: body.itemTracking,
    });

    if (body.confirmImmediately) {
      const confirmed = await confirmWarehouseTransfer(transfer.id, {
        itemTracking: body.itemTracking,
      });
      return NextResponse.json(
        {
          success: true,
          message: `Warehouse transfer "${confirmed.transferNumber}" created and confirmed successfully.`,
          data: confirmed,
        },
        { status: 201 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: `Warehouse transfer "${transfer.transferNumber}" created as Draft.`,
        data: transfer,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/warehouses/transfers error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to process transfer request." },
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
        { success: false, error: "Transfer ID is required for deletion." },
        { status: 400 }
      );
    }

    const result = await deleteWarehouseTransfer(id);
    return NextResponse.json(result);
  } catch (error: any) {
    console.error("DELETE /api/warehouses/transfers error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to delete warehouse transfer." },
      { status: 400 }
    );
  }
}
