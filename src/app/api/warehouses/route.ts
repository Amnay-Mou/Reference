import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  listWarehouses,
  getWarehouse,
  createWarehouse,
  updateWarehouse,
  setDefaultWarehouse,
  deleteWarehouse,
  reconcileWarehouseStock,
  initializeWarehouseStockFromProducts,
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
    const action = searchParams.get("action");
    const search = searchParams.get("search") || searchParams.get("q") || undefined;
    const status = searchParams.get("status") || undefined;

    // Single Warehouse Details
    if (id) {
      const warehouse = await getWarehouse(id);
      if (!warehouse) {
        return NextResponse.json(
          { success: false, error: "Warehouse not found." },
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true, data: warehouse });
    }

    // Stock Reconciliation
    if (action === "reconcile") {
      const reconciliation = await reconcileWarehouseStock(businessId);
      return NextResponse.json({ success: true, data: reconciliation });
    }

    // List Warehouses
    const warehouses = await listWarehouses(businessId, { search, status });
    return NextResponse.json({
      success: true,
      data: warehouses,
      count: warehouses.length,
    });
  } catch (error: any) {
    console.error("GET /api/warehouses error:", error);
    // Graceful handling if table not yet migrated
    if (error?.code === "P2021" || error?.message?.includes("no such table")) {
      return NextResponse.json({
        success: true,
        unmigrated: true,
        data: [],
        count: 0,
        message: "Warehouse schema migration pending user approval.",
      });
    }
    return NextResponse.json(
      { success: false, error: error.message || "Failed to retrieve warehouses." },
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

    // Action: Initialize Default Warehouse & Stock from Products
    if (body.action === "initialize") {
      const result = await initializeWarehouseStockFromProducts(businessId);
      return NextResponse.json(result);
    }

    // Action: Set Default Warehouse
    if (body.action === "set-default") {
      if (!body.warehouseId) {
        return NextResponse.json(
          { success: false, error: "warehouseId is required." },
          { status: 400 }
        );
      }
      const updated = await setDefaultWarehouse(businessId, body.warehouseId);
      return NextResponse.json({
        success: true,
        message: `Warehouse "${updated.name}" is now the default warehouse.`,
        data: updated,
      });
    }

    // Standard Create Warehouse
    const warehouse = await createWarehouse({
      businessId,
      name: body.name,
      code: body.code,
      address: body.address,
      city: body.city,
      country: body.country,
      status: body.status,
      isDefault: body.isDefault,
      notes: body.notes,
    });

    return NextResponse.json(
      {
        success: true,
        message: `Warehouse "${warehouse.name}" created successfully.`,
        data: warehouse,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/warehouses error:", error);
    if (error?.code === "P2021" || error?.message?.includes("no such table")) {
      return NextResponse.json(
        {
          success: false,
          unmigrated: true,
          error: "Warehouse database table not found. Schema migration required.",
        },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { success: false, error: error.message || "Failed to create warehouse." },
      { status: 400 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { id, ...data } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Warehouse ID is required for update." },
        { status: 400 }
      );
    }

    const updated = await updateWarehouse(id, data);
    return NextResponse.json({
      success: true,
      message: `Warehouse "${updated.name}" updated successfully.`,
      data: updated,
    });
  } catch (error: any) {
    console.error("PUT /api/warehouses error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update warehouse." },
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
        { success: false, error: "Warehouse ID is required for deletion." },
        { status: 400 }
      );
    }

    const result = await deleteWarehouse(id);
    return NextResponse.json(result);
  } catch (error: any) {
    console.error("DELETE /api/warehouses error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to delete warehouse." },
      { status: 400 }
    );
  }
}
