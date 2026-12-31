import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateNextPaymentReceiptNumber, round2 } from "@/lib/invoice-utils";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const action = searchParams.get("action");
    const query = searchParams.get("q")?.trim();
    const clientId = searchParams.get("clientId")?.trim();
    const invoiceId = searchParams.get("invoiceId")?.trim();
    const paymentMethod = searchParams.get("paymentMethod")?.trim();

    // 1. Next sequence number
    if (action === "next-number") {
      const nextNum = await generateNextPaymentReceiptNumber("PR-");
      return NextResponse.json({ success: true, nextNumber: nextNum });
    }

    // 2. Fetch single receipt
    if (id) {
      const receipt = await prisma.paymentReceipt.findUnique({
        where: { id },
        include: {
          client: true,
          invoice: true,
          business: true,
        },
      });

      if (!receipt) {
        return NextResponse.json(
          { success: false, error: "Payment receipt not found." },
          { status: 404 }
        );
      }

      return NextResponse.json({ success: true, data: receipt });
    }

    // 3. List receipts
    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    const whereClause: any = {
      businessId: business.id,
    };

    if (clientId) whereClause.clientId = clientId;
    if (invoiceId) whereClause.invoiceId = invoiceId;
    if (paymentMethod && paymentMethod !== "ALL") whereClause.paymentMethod = paymentMethod;

    if (query) {
      whereClause.OR = [
        { receiptNumber: { contains: query } },
        { reference: { contains: query } },
        { notes: { contains: query } },
        { client: { name: { contains: query } } },
        { invoice: { invoiceNumber: { contains: query } } },
      ];
    }

    const receipts = await prisma.paymentReceipt.findMany({
      where: whereClause,
      include: {
        client: true,
        invoice: true,
      },
      orderBy: { paymentDate: "desc" },
    });

    const totalReceived = receipts.reduce((sum, r) => sum + r.amount, 0);

    return NextResponse.json({
      success: true,
      data: receipts,
      summary: {
        totalReceived: round2(totalReceived),
        count: receipts.length,
        currency: business.currency || "MAD",
      },
    });
  } catch (error: any) {
    console.error("GET /api/payment-receipts error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to retrieve payment receipts." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const {
      receiptNumber,
      clientId,
      invoiceId,
      paymentDate,
      amount,
      currency,
      paymentMethod = "Bank Transfer",
      reference,
      notes,
    } = body;

    if (!clientId) {
      return NextResponse.json(
        { success: false, error: "Client is required for payment receipt." },
        { status: 400 }
      );
    }

    const numAmount = round2(Number(amount));
    if (isNaN(numAmount) || numAmount <= 0) {
      return NextResponse.json(
        { success: false, error: "Payment amount must be greater than zero." },
        { status: 400 }
      );
    }

    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    // Invoice Validation & Overpayment Prevention
    let linkedInvoice: any = null;
    if (invoiceId) {
      linkedInvoice = await prisma.invoice.findUnique({
        where: { id: invoiceId },
        include: { paymentReceipts: true },
      });

      if (!linkedInvoice) {
        return NextResponse.json(
          { success: false, error: "Selected invoice not found." },
          { status: 404 }
        );
      }

      const currentPaid = round2(
        linkedInvoice.paymentReceipts.reduce((sum: number, r: any) => sum + r.amount, 0)
      );
      const remainingBalance = round2(Math.max(0, linkedInvoice.total - currentPaid));

      if (remainingBalance <= 0 || linkedInvoice.status === "Paid") {
        return NextResponse.json(
          {
            success: false,
            error: `Invoice ${linkedInvoice.invoiceNumber} is already fully paid.`,
          },
          { status: 400 }
        );
      }

      if (currency && currency !== linkedInvoice.currency) {
        return NextResponse.json(
          {
            success: false,
            error: `Payment currency (${currency}) must match invoice currency (${linkedInvoice.currency}).`,
          },
          { status: 400 }
        );
      }

      if (numAmount > remainingBalance) {
        return NextResponse.json(
          {
            success: false,
            error: `Payment amount (${numAmount} ${linkedInvoice.currency}) exceeds remaining invoice balance (${remainingBalance} ${linkedInvoice.currency}).`,
          },
          { status: 400 }
        );
      }
    }

    let finalNumber = receiptNumber?.trim();
    if (!finalNumber) {
      finalNumber = await generateNextPaymentReceiptNumber("PR-");
    }

    // Check duplicate receipt number
    const existingReceipt = await prisma.paymentReceipt.findFirst({
      where: {
        businessId: business.id,
        receiptNumber: finalNumber,
      },
    });
    if (existingReceipt) {
      return NextResponse.json(
        {
          success: false,
          error: `Payment receipt number "${finalNumber}" already exists. Please use a unique number.`,
        },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const receipt = await tx.paymentReceipt.create({
        data: {
          businessId: business.id,
          receiptNumber: finalNumber,
          clientId,
          invoiceId: invoiceId || null,
          paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
          amount: numAmount,
          currency: currency || linkedInvoice?.currency || business.currency || "MAD",
          paymentMethod: paymentMethod || "Bank Transfer",
          reference: reference?.trim() || null,
          notes: notes?.trim() || null,
        },
        include: {
          client: true,
          invoice: true,
        },
      });

      // Update Invoice paidAmount and status
      if (invoiceId && linkedInvoice) {
        const updatedPaid = round2(linkedInvoice.paidAmount + numAmount);
        const newStatus = updatedPaid >= linkedInvoice.total ? "Paid" : "Partially Paid";

        await tx.invoice.update({
          where: { id: invoiceId },
          data: {
            paidAmount: updatedPaid,
            status: newStatus,
          },
        });
      }

      return receipt;
    });

    return NextResponse.json({ success: true, data: result }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/payment-receipts error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to record payment receipt." },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const {
      id,
      receiptNumber,
      clientId,
      invoiceId,
      paymentDate,
      amount,
      currency,
      paymentMethod,
      reference,
      notes,
    } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Receipt ID is required." },
        { status: 400 }
      );
    }

    const existing = await prisma.paymentReceipt.findUnique({
      where: { id },
      include: { invoice: true },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Payment receipt not found." },
        { status: 404 }
      );
    }

    const numAmount = round2(Number(amount));
    if (isNaN(numAmount) || numAmount <= 0) {
      return NextResponse.json(
        { success: false, error: "Payment amount must be greater than zero." },
        { status: 400 }
      );
    }

    // Overpayment check if linked to invoice
    const targetInvoiceId = invoiceId !== undefined ? invoiceId : existing.invoiceId;
    if (targetInvoiceId) {
      const invoice = await prisma.invoice.findUnique({
        where: { id: targetInvoiceId },
        include: { paymentReceipts: true },
      });

      if (invoice) {
        const effectiveCurrency = currency || existing.currency;
        if (effectiveCurrency && effectiveCurrency !== invoice.currency) {
          return NextResponse.json(
            {
              success: false,
              error: `Payment currency (${effectiveCurrency}) must match invoice currency (${invoice.currency}).`,
            },
            { status: 400 }
          );
        }

        // Calculate paid by other receipts excluding this one
        const otherPaid = round2(
          invoice.paymentReceipts
            .filter((r) => r.id !== id)
            .reduce((sum, r) => sum + r.amount, 0)
        );
        const maxAllowed = round2(Math.max(0, invoice.total - otherPaid));

        if (numAmount > maxAllowed) {
          return NextResponse.json(
            {
              success: false,
              error: `Updated amount (${numAmount}) exceeds remaining invoice balance (${maxAllowed}).`,
            },
            { status: 400 }
          );
        }
      }
    }

    if (receiptNumber && receiptNumber.trim() !== existing.receiptNumber) {
      const collision = await prisma.paymentReceipt.findFirst({
        where: {
          businessId: existing.businessId,
          receiptNumber: receiptNumber.trim(),
          id: { not: id },
        },
      });
      if (collision) {
        return NextResponse.json(
          {
            success: false,
            error: `Payment receipt number "${receiptNumber.trim()}" already exists.`,
          },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const receipt = await tx.paymentReceipt.update({
        where: { id },
        data: {
          receiptNumber: receiptNumber?.trim() || existing.receiptNumber,
          clientId: clientId || existing.clientId,
          invoiceId: targetInvoiceId || null,
          paymentDate: paymentDate ? new Date(paymentDate) : existing.paymentDate,
          amount: numAmount,
          currency: currency || existing.currency,
          paymentMethod: paymentMethod || existing.paymentMethod,
          reference: reference !== undefined ? reference?.trim() || null : existing.reference,
          notes: notes !== undefined ? notes?.trim() || null : existing.notes,
        },
        include: {
          client: true,
          invoice: true,
        },
      });

      // Recalculate invoice statuses if invoiceId is involved
      if (existing.invoiceId && existing.invoiceId !== targetInvoiceId) {
        // Old invoice recalculate
        const oldInvReceipts = await tx.paymentReceipt.findMany({
          where: { invoiceId: existing.invoiceId, id: { not: id } },
        });
        const oldPaid = round2(oldInvReceipts.reduce((s, r) => s + r.amount, 0));
        const oldInv = await tx.invoice.findUnique({ where: { id: existing.invoiceId } });
        if (oldInv) {
          const oldStatus = oldPaid >= oldInv.total ? "Paid" : oldPaid > 0 ? "Partially Paid" : "Sent";
          await tx.invoice.update({
            where: { id: existing.invoiceId },
            data: { paidAmount: oldPaid, status: oldStatus },
          });
        }
      }

      if (targetInvoiceId) {
        const newInvReceipts = await tx.paymentReceipt.findMany({
          where: { invoiceId: targetInvoiceId },
        });
        const newPaid = round2(newInvReceipts.reduce((s, r) => s + r.amount, 0));
        const newInv = await tx.invoice.findUnique({ where: { id: targetInvoiceId } });
        if (newInv) {
          const newStatus = newPaid >= newInv.total ? "Paid" : newPaid > 0 ? "Partially Paid" : "Sent";
          await tx.invoice.update({
            where: { id: targetInvoiceId },
            data: { paidAmount: newPaid, status: newStatus },
          });
        }
      }

      return receipt;
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    console.error("PUT /api/payment-receipts error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to update payment receipt." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Receipt ID is required." },
        { status: 400 }
      );
    }

    const existing = await prisma.paymentReceipt.findUnique({
      where: { id },
      include: { invoice: true },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Payment receipt not found." },
        { status: 404 }
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.paymentReceipt.delete({ where: { id } });

      // Update invoice if linked
      if (existing.invoiceId) {
        const remainingReceipts = await tx.paymentReceipt.findMany({
          where: { invoiceId: existing.invoiceId },
        });
        const totalPaid = round2(remainingReceipts.reduce((s, r) => s + r.amount, 0));
        const inv = await tx.invoice.findUnique({ where: { id: existing.invoiceId } });
        if (inv) {
          const newStatus = totalPaid >= inv.total ? "Paid" : totalPaid > 0 ? "Partially Paid" : "Sent";
          await tx.invoice.update({
            where: { id: existing.invoiceId },
            data: { paidAmount: totalPaid, status: newStatus },
          });
        }
      }
    });

    return NextResponse.json({
      success: true,
      message: `Payment receipt ${existing.receiptNumber} deleted.`,
    });
  } catch (error: any) {
    console.error("DELETE /api/payment-receipts error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to delete payment receipt." },
      { status: 500 }
    );
  }
}
