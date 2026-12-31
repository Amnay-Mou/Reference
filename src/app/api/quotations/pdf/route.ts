import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateQuotationPDF } from "@/lib/pdf-generator";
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
        { success: false, error: "Quotation ID is required." },
        { status: 400 }
      );
    }

    const quotation = await prisma.quotation.findUnique({
      where: { id },
      include: {
        client: true,
        items: true,
        business: true,
      },
    });

    if (!quotation) {
      return NextResponse.json(
        { success: false, error: "Quotation not found." },
        { status: 404 }
      );
    }

    let logoBase64: string | null = null;
    let logoUrl = quotation.business.logoUrl;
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
        console.warn("Could not load business logo for quotation PDF:", err);
      }
    }

    const doc = generateQuotationPDF({
      quotationNumber: quotation.quotationNumber,
      quotationDate: quotation.quotationDate,
      validUntil: quotation.validUntil,
      status: quotation.status,
      currency: quotation.currency,
      subtotal: quotation.subtotal,
      discountTotal: quotation.discountTotal,
      taxTotal: quotation.taxTotal,
      total: quotation.total,
      notes: quotation.notes,
      terms: quotation.terms,
      business: {
        name: quotation.business.name,
        email: quotation.business.email,
        phone: quotation.business.phone,
        address: quotation.business.address,
        city: quotation.business.city,
        country: quotation.business.country,
        taxId: quotation.business.taxId,
        logoBase64,
        bankDetails: quotation.business.bankDetails,
        taxLabel: quotation.business.taxLabel,
      },
      client: {
        name: quotation.client.name,
        contactPerson: quotation.client.contactPerson,
        email: quotation.client.email,
        phone: quotation.client.phone,
        address: quotation.client.address,
        city: quotation.client.city,
        country: quotation.client.country,
        taxId: quotation.client.taxId,
      },
      items: quotation.items.map((it) => ({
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
        "Content-Disposition": `attachment; filename="Quotation_${quotation.quotationNumber}.pdf"`,
      },
    });
  } catch (error: any) {
    console.error("GET /api/quotations/pdf error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to generate quotation PDF." },
      { status: 500 }
    );
  }
}
