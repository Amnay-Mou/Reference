import { NextRequest, NextResponse } from "next/server";
import {
  getInvoiceFulfillmentInfo,
  fulfillInvoice,
  reverseFulfillment,
} from "@/lib/fulfillment";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const invoiceId = searchParams.get("invoiceId");
    const warehouseId = searchParams.get("warehouseId") || undefined;

    if (!invoiceId) {
      return NextResponse.json(
        { success: false, error: "Invoice ID is required." },
        { status: 400 }
      );
    }

    const info = await getInvoiceFulfillmentInfo(invoiceId, { warehouseId });

    if (!info) {
      return NextResponse.json(
        { success: false, error: "Invoice not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data: info });
  } catch (error: any) {
    console.error("GET /api/invoices/fulfillment error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load fulfillment info." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { invoiceId, action, reason, warehouseId, lineItemTracking, allowExpired } = body;

    if (!invoiceId) {
      return NextResponse.json(
        { success: false, error: "Invoice ID is required." },
        { status: 400 }
      );
    }

    const cleanAction = String(action || "").toUpperCase();

    if (cleanAction === "FULFILL") {
      const result = await fulfillInvoice(invoiceId, {
        warehouseId,
        reason,
        lineItemTracking,
        allowExpired,
      });
      return NextResponse.json({
        success: true,
        message: `Invoice ${result.invoiceNumber} successfully fulfilled and stock deducted from ${result.warehouseName}.`,
        data: result,
      });
    } else if (cleanAction === "REVERSE") {
      const result = await reverseFulfillment(invoiceId, reason);
      return NextResponse.json({
        success: true,
        message: `Fulfillment for Invoice ${result.invoiceNumber} reversed and stock restored.`,
        data: result,
      });
    } else {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid action. Must be 'FULFILL' or 'REVERSE'.",
        },
        { status: 400 }
      );
    }
  } catch (error: any) {
    console.error("POST /api/invoices/fulfillment error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Fulfillment operation failed." },
      { status: 400 }
    );
  }
}
