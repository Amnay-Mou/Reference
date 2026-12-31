import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateInvoicePDF } from "@/lib/pdf-generator";
import { readFile } from "fs/promises";
import path from "path";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Invoice ID is required." },
        { status: 400 }
      );
    }

    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        client: true,
        items: true,
        business: true,
      },
    });

    if (!invoice) {
      return NextResponse.json(
        { success: false, error: "Invoice not found." },
        { status: 404 }
      );
    }

    // Determine business logo from invoice business or current active business
    let logoBase64: string | null = null;
    let logoUrl = invoice.business.logoUrl;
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
        console.warn("Could not load business logo for invoice PDF:", err);
      }
    }

    const doc = generateInvoicePDF({
      invoiceNumber: invoice.invoiceNumber,
      poNumber: invoice.poNumber,
      invoiceDate: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      status: invoice.status,
      currency: invoice.currency,
      subtotal: invoice.subtotal,
      discountTotal: invoice.discountTotal,
      taxTotal: invoice.taxTotal,
      total: invoice.total,
      notes: invoice.notes,
      terms: invoice.terms,
      business: {
        name: invoice.business.name,
        email: invoice.business.email,
        phone: invoice.business.phone,
        address: invoice.business.address,
        city: invoice.business.city,
        country: invoice.business.country,
        taxId: invoice.business.taxId,
        logoBase64,
        bankDetails: invoice.business.bankDetails,
        taxLabel: invoice.business.taxLabel,
      },
      client: {
        name: invoice.client.name,
        contactPerson: invoice.client.contactPerson,
        email: invoice.client.email,
        phone: invoice.client.phone,
        address: invoice.client.address,
        city: invoice.client.city,
        country: invoice.client.country,
        taxId: invoice.client.taxId,
      },
      items: invoice.items.map((it) => ({
        description: it.description,
        quantity: it.quantity,
        unit: it.unit,
        rate: it.rate,
        taxRate: it.taxRate,
        discount: it.discount,
        amount: it.amount,
      })),
    });

    const pdfBuffer = Buffer.from(doc.output("arraybuffer"));

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="Invoice_${invoice.invoiceNumber}.pdf"`,
      },
    });
  } catch (error: any) {
    console.error("GET /api/invoices/pdf error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to generate PDF." },
      { status: 500 }
    );
  }
}
