import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateCreditNotePDF } from "@/lib/pdf-generator";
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
        { success: false, error: "Credit Note ID is required." },
        { status: 400 }
      );
    }

    const creditNote = await prisma.creditNote.findUnique({
      where: { id },
      include: {
        client: true,
        invoice: true,
        items: true,
        business: true,
      },
    });

    if (!creditNote) {
      return NextResponse.json(
        { success: false, error: "Credit Note not found." },
        { status: 404 }
      );
    }

    // Determine business logo
    let logoBase64: string | null = null;
    let logoUrl = creditNote.business.logoUrl;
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
        console.warn("Could not load business logo for credit note PDF:", err);
      }
    }

    const doc = generateCreditNotePDF({
      creditNoteNumber: creditNote.creditNoteNumber,
      invoiceNumber: creditNote.invoice.invoiceNumber,
      creditNoteDate: creditNote.creditNoteDate,
      status: creditNote.status,
      currency: creditNote.currency,
      subtotal: creditNote.subtotal,
      discountTotal: creditNote.discountTotal,
      taxTotal: creditNote.taxTotal,
      total: creditNote.total,
      reason: creditNote.reason,
      notes: creditNote.notes,
      business: {
        name: creditNote.business.name,
        email: creditNote.business.email,
        phone: creditNote.business.phone,
        address: creditNote.business.address,
        city: creditNote.business.city,
        country: creditNote.business.country,
        taxId: creditNote.business.taxId,
        logoBase64,
        bankDetails: creditNote.business.bankDetails,
        taxLabel: creditNote.business.taxLabel,
      },
      client: {
        name: creditNote.client.name,
        contactPerson: creditNote.client.contactPerson,
        email: creditNote.client.email,
        phone: creditNote.client.phone,
        address: creditNote.client.address,
        city: creditNote.client.city,
        country: creditNote.client.country,
        taxId: creditNote.client.taxId,
      },
      items: creditNote.items.map((it) => ({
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
        "Content-Disposition": `attachment; filename="CreditNote_${creditNote.creditNoteNumber}.pdf"`,
      },
    });
  } catch (error: any) {
    console.error("GET /api/credit-notes/pdf error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to generate Credit Note PDF." },
      { status: 500 }
    );
  }
}
