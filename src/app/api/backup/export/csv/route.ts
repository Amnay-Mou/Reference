import { NextRequest, NextResponse } from "next/server";
import { generateModuleCSV } from "@/lib/backup-service";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const moduleName = searchParams.get("module");

    if (!moduleName) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Missing 'module' parameter. Supported modules: clients, vendors, products, invoices, invoice-items, quotations, expenses, payment-receipts, payout-receipts, purchase-orders, goods-receiving, warehouses, warehouse-transfers, stock-adjustments.",
        },
        { status: 400 }
      );
    }

    const { csv, filename } = await generateModuleCSV(moduleName);

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error: any) {
    console.error("GET /api/backup/export/csv error:", error);
    return NextResponse.json(
      { success: false, error: `Failed to export module CSV: ${error.message}` },
      { status: 500 }
    );
  }
}
