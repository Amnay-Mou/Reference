import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generatePaymentReceiptPDF } from "@/lib/pdf-generator";
import { readFile } from "fs/promises";
import path from "path";
import { round2 } from "@/lib/invoice-utils";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Payment Receipt ID is required." },
        { status: 400 }
      );
    }

    const receipt = await prisma.paymentReceipt.findUnique({
      where: { id },
      include: {
        client: true,
        invoice: {
          include: { paymentReceipts: true },
        },
        business: true,
      },
    });

    if (!receipt) {
      return NextResponse.json(
        { success: false, error: "Payment receipt not found." },
        { status: 404 }
      );
    }

    let logoBase64: string | null = null;
    if (receipt.business.logoUrl) {
      try {
        const fullLogoPath = path.join(
          process.cwd(),
          "public",
          receipt.business.logoUrl.replace(/^\//, "")
        );
        const logoBuffer = await readFile(fullLogoPath);
        const ext = path.extname(fullLogoPath).toLowerCase();
        const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
        logoBase64 = `data:${mime};base64,${logoBuffer.toString("base64")}`;
      } catch (err) {
        console.warn("Could not load business logo for receipt PDF:", err);
      }
    }

    let invoiceData: any = null;
    if (receipt.invoice) {
      const allPaid = round2(
        receipt.invoice.paymentReceipts.reduce((sum, r) => sum + r.amount, 0)
      );
      const remaining = round2(Math.max(0, receipt.invoice.total - allPaid));
      invoiceData = {
        invoiceNumber: receipt.invoice.invoiceNumber,
        invoiceDate: receipt.invoice.invoiceDate,
        total: receipt.invoice.total,
        paidAmount: allPaid,
        remainingBalance: remaining,
      };
    }

    const doc = generatePaymentReceiptPDF({
      receiptNumber: receipt.receiptNumber,
      paymentDate: receipt.paymentDate,
      amount: receipt.amount,
      currency: receipt.currency,
      paymentMethod: receipt.paymentMethod,
      reference: receipt.reference,
      notes: receipt.notes,
      business: {
        name: receipt.business.name,
        email: receipt.business.email,
        phone: receipt.business.phone,
        address: receipt.business.address,
        city: receipt.business.city,
        country: receipt.business.country,
        taxId: receipt.business.taxId,
        logoBase64,
      },
      client: {
        name: receipt.client.name,
        contactPerson: receipt.client.contactPerson,
        email: receipt.client.email,
        phone: receipt.client.phone,
        address: receipt.client.address,
        city: receipt.client.city,
        country: receipt.client.country,
        taxId: receipt.client.taxId,
      },
      invoice: invoiceData,
    });

    const pdfBuffer = Buffer.from(doc.output("arraybuffer"));

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="Receipt_${receipt.receiptNumber}.pdf"`,
      },
    });
  } catch (error: any) {
    console.error("GET /api/payment-receipts/pdf error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to generate receipt PDF." },
      { status: 500 }
    );
  }
}
