import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generatePayoutReceiptPDF } from "@/lib/pdf-generator";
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
        { success: false, error: "Payout Voucher ID is required." },
        { status: 400 }
      );
    }

    const payout = await prisma.payoutReceipt.findUnique({
      where: { id },
      include: {
        vendor: true,
        expense: {
          include: { payoutReceipts: true },
        },
        business: true,
      },
    });

    if (!payout) {
      return NextResponse.json(
        { success: false, error: "Payout receipt not found." },
        { status: 404 }
      );
    }

    let logoBase64: string | null = null;
    if (payout.business.logoUrl) {
      try {
        const fullLogoPath = path.join(
          process.cwd(),
          "public",
          payout.business.logoUrl.replace(/^\//, "")
        );
        const logoBuffer = await readFile(fullLogoPath);
        const ext = path.extname(fullLogoPath).toLowerCase();
        const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
        logoBase64 = `data:${mime};base64,${logoBuffer.toString("base64")}`;
      } catch (err) {
        console.warn("Could not load business logo for payout voucher PDF:", err);
      }
    }

    let expenseData: any = null;
    if (payout.expense) {
      const totalBill = payout.expense.totalAmount || payout.expense.amount;
      const allPaid = round2(
        payout.expense.payoutReceipts.reduce((sum, p) => sum + p.amount, 0)
      );
      const remaining = round2(Math.max(0, totalBill - allPaid));
      expenseData = {
        expenseNumber: payout.expense.expenseNumber,
        category: payout.expense.category,
        totalAmount: totalBill,
        paidAmount: allPaid,
        remainingBalance: remaining,
      };
    }

    const doc = generatePayoutReceiptPDF({
      receiptNumber: payout.receiptNumber,
      paymentDate: payout.paymentDate,
      amount: payout.amount,
      currency: payout.currency,
      paymentMethod: payout.paymentMethod,
      reference: payout.reference,
      notes: payout.notes,
      business: {
        name: payout.business.name,
        email: payout.business.email,
        phone: payout.business.phone,
        address: payout.business.address,
        city: payout.business.city,
        country: payout.business.country,
        taxId: payout.business.taxId,
        logoBase64,
      },
      vendor: payout.vendor
        ? {
            name: payout.vendor.name,
            email: payout.vendor.email,
            phone: payout.vendor.phone,
            taxId: payout.vendor.taxId,
          }
        : null,
      vendorName: payout.vendorName,
      expense: expenseData,
    });

    const pdfBuffer = Buffer.from(doc.output("arraybuffer"));

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="Payout_${payout.receiptNumber}.pdf"`,
      },
    });
  } catch (error: any) {
    console.error("GET /api/payout-receipts/pdf error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to generate payout voucher PDF." },
      { status: 500 }
    );
  }
}
