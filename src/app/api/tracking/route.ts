import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  setProductTrackingMode,
  allocateOpeningTracking,
  validateProductTrackingConsistency,
  getAvailableBatches,
  getAvailableSerials,
  searchTraceability,
  getBatchTraceability,
  getSerialTraceability,
} from "@/lib/tracking";
import { requireApiAuth } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const action = searchParams.get("action");
    const productId = searchParams.get("productId");
    const warehouseId = searchParams.get("warehouseId");
    const batchId = searchParams.get("batchId");
    const serialId = searchParams.get("serialId");
    const search = searchParams.get("search");

    const business = await prisma.business.findFirst();
    if (!business) {
      return NextResponse.json({ success: false, error: "Business not found." }, { status: 404 });
    }

    if (action === "batches") {
      if (!productId || !warehouseId) {
        return NextResponse.json(
          { success: false, error: "Product ID and Warehouse ID are required." },
          { status: 400 }
        );
      }
      const batches = await getAvailableBatches(productId, warehouseId);
      return NextResponse.json({ success: true, batches });
    }

    if (action === "serials") {
      if (!productId || !warehouseId) {
        return NextResponse.json(
          { success: false, error: "Product ID and Warehouse ID are required." },
          { status: 400 }
        );
      }
      const serials = await getAvailableSerials(productId, warehouseId);
      return NextResponse.json({ success: true, serials });
    }

    if (action === "consistency") {
      if (!productId) {
        return NextResponse.json(
          { success: false, error: "Product ID is required." },
          { status: 400 }
        );
      }
      const result = await validateProductTrackingConsistency(productId, business.id);
      return NextResponse.json({ success: true, ...result });
    }

    if (action === "batch-traceability" && batchId) {
      const trace = await getBatchTraceability(batchId);
      return NextResponse.json({ success: true, batch: trace });
    }

    if (action === "serial-traceability" && serialId) {
      const trace = await getSerialTraceability(serialId);
      return NextResponse.json({ success: true, serial: trace });
    }

    if (action === "search") {
      const events = await searchTraceability({
        businessId: business.id,
        search: search || undefined,
        productId: productId || undefined,
        warehouseId: warehouseId || undefined,
      });
      return NextResponse.json({ success: true, events });
    }

    // Default overview
    const [batches, serials] = await Promise.all([
      prisma.inventoryBatch.findMany({
        where: { businessId: business.id },
        include: {
          product: true,
          warehouseStocks: { include: { warehouse: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.inventorySerial.findMany({
        where: { businessId: business.id },
        include: {
          product: true,
          warehouse: true,
          batch: true,
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
    ]);

    return NextResponse.json({ success: true, batches, serials });
  } catch (error: any) {
    console.error("GET /api/tracking error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { action, productId, trackingMode, warehouseAllocations } = body;

    const business = await prisma.business.findFirst();
    if (!business) {
      return NextResponse.json({ success: false, error: "Business not found." }, { status: 404 });
    }

    if (action === "set-mode") {
      if (!productId || !trackingMode) {
        return NextResponse.json(
          { success: false, error: "Product ID and Tracking Mode are required." },
          { status: 400 }
        );
      }
      const result = await setProductTrackingMode(productId, business.id, trackingMode);
      return NextResponse.json({ ...result, success: true });
    }

    if (action === "allocate-opening") {
      if (!productId || !trackingMode || !warehouseAllocations) {
        return NextResponse.json(
          { success: false, error: "Product ID, Tracking Mode, and Allocations are required." },
          { status: 400 }
        );
      }
      const result = await allocateOpeningTracking({
        productId,
        businessId: business.id,
        trackingMode,
        warehouseAllocations,
      });
      return NextResponse.json({ success: true, ...result });
    }

    return NextResponse.json(
      { success: false, error: `Invalid action '${action}'.` },
      { status: 400 }
    );
  } catch (error: any) {
    console.error("POST /api/tracking error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
