import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generatePurchaseOrderPDF } from "@/lib/pdf-generator";
import { readFile } from "fs/promises";
import path from "path";
import { requireApiAuth } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Purchase Order ID is required." },
        { status: 400 }
      );
    }

    const purchaseOrder = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        vendor: true,
        items: true,
        business: true,
      },
    });

    if (!purchaseOrder) {
      return NextResponse.json(
        { success: false, error: "Purchase Order not found." },
        { status: 404 }
      );
    }

    // Determine business logo
    let logoBase64: string | null = null;
    let logoUrl = purchaseOrder.business.logoUrl;
    if (!logoUrl) {
      const activeBiz = await prisma.business.findFirst({
        where: { logoUrl: { not: null } },
      });
      if (activeBiz?.logoUrl) logoUrl = activeBiz.logoUrl;
    }

    if (logoUrl) {
      try {
        const fullLogoPath = path.join(
          process.cwd(),
          "public",
          logoUrl.replace(/^\//, "")
        );
        const logoBuffer = await readFile(fullLogoPath);
        const ext = path.extname(fullLogoPath).toLowerCase();
        const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
        logoBase64 = `data:${mime};base64,${logoBuffer.toString("base64")}`;
      } catch (err) {
        console.warn("Could not load business logo for purchase order PDF:", err);
      }
    }

    const doc = generatePurchaseOrderPDF({
      orderNumber: purchaseOrder.orderNumber,
      orderDate: purchaseOrder.orderDate,
      expectedDeliveryDate: purchaseOrder.expectedDeliveryDate,
      supplierReference: purchaseOrder.supplierReference,
      status: purchaseOrder.status,
      currency: purchaseOrder.currency,
      subtotal: Number(purchaseOrder.subtotal),
      discountTotal: Number(purchaseOrder.discountTotal),
      taxTotal: Number(purchaseOrder.taxTotal),
      total: Number(purchaseOrder.total),
      notes: purchaseOrder.notes,
      terms: purchaseOrder.terms,
      deliveryAddress: purchaseOrder.deliveryAddress,
      business: {
        name: purchaseOrder.business.name,
        email: purchaseOrder.business.email,
        phone: purchaseOrder.business.phone,
        address: purchaseOrder.business.address,
        city: purchaseOrder.business.city,
        country: purchaseOrder.business.country,
        taxId: purchaseOrder.business.taxId,
        logoBase64,
        bankDetails: purchaseOrder.business.bankDetails,
        taxLabel: purchaseOrder.business.taxLabel,
      },
      vendor: {
        name: purchaseOrder.vendor.name,
        contactPerson: purchaseOrder.vendor.contactPerson,
        email: purchaseOrder.vendor.email,
        phone: purchaseOrder.vendor.phone,
        address: purchaseOrder.vendor.address,
        city: purchaseOrder.vendor.city,
        country: purchaseOrder.vendor.country,
        taxId: purchaseOrder.vendor.taxId,
      },
      items: purchaseOrder.items.map((it) => ({
        description: it.description,
        quantity: Number(it.quantity),
        unit: it.unit,
        rate: Number(it.unitPrice),
        taxRate: Number(it.taxRate),
        discount: Number(it.discount),
        amount: Number(it.amount),
      })),
    });

    const pdfBuffer = Buffer.from(doc.output("arraybuffer"));

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="PO_${purchaseOrder.orderNumber}.pdf"`,
      },
    });
  } catch (error: any) {
    console.error("GET /api/purchase-orders/pdf error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to generate Purchase Order PDF." },
      { status: 500 }
    );
  }
}
