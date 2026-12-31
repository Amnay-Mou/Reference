import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { BACKUP_VERSION, BACKUP_APP } from "@/lib/backup-service";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const business = await prisma.business.findFirst();

    const counts = {
      business: business ? 1 : 0,
      clients: await prisma.client.count(),
      vendors: await prisma.vendor.count(),
      products: await prisma.product.count(),
      stockMovements: await prisma.stockMovement.count(),
      invoices: await prisma.invoice.count(),
      invoiceItems: await prisma.invoiceItem.count(),
      quotations: await prisma.quotation.count(),
      quotationItems: await prisma.quotationItem.count(),
      expenses: await prisma.expense.count(),
      paymentReceipts: await prisma.paymentReceipt.count(),
      payoutReceipts: await prisma.payoutReceipt.count(),
      warehouses: (prisma as any).warehouse ? await (prisma as any).warehouse.count().catch(() => 0) : 0,
      warehouseStocks: (prisma as any).warehouseStock ? await (prisma as any).warehouseStock.count().catch(() => 0) : 0,
    };

    const totalRecords = Object.values(counts).reduce((acc, val) => acc + val, 0);

    return NextResponse.json({
      success: true,
      data: {
        businessName: business?.name || "Amnay all",
        currency: business?.currency || "MAD",
        backupVersion: BACKUP_VERSION,
        application: BACKUP_APP,
        counts,
        totalRecords,
        lastUpdated: business?.updatedAt || new Date(),
      },
    });
  } catch (error: any) {
    console.error("GET /api/backup/summary error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to retrieve workspace backup summary." },
      { status: 500 }
    );
  }
}
