import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateNextPayoutReceiptNumber, round2 } from "@/lib/invoice-utils";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const action = searchParams.get("action");
    const query = searchParams.get("q")?.trim();
    const vendorId = searchParams.get("vendorId")?.trim();
    const expenseId = searchParams.get("expenseId")?.trim();
    const paymentMethod = searchParams.get("paymentMethod")?.trim();

    // 1. Next sequence number
    if (action === "next-number") {
      const nextNum = await generateNextPayoutReceiptNumber("PO-");
      return NextResponse.json({ success: true, nextNumber: nextNum });
    }

    // 2. Single receipt
    if (id) {
      const payout = await prisma.payoutReceipt.findUnique({
        where: { id },
        include: {
          vendor: true,
          expense: true,
          business: true,
        },
      });

      if (!payout) {
        return NextResponse.json(
          { success: false, error: "Payout receipt not found." },
          { status: 404 }
        );
      }

      return NextResponse.json({ success: true, data: payout });
    }

    // 3. List payouts
    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    const whereClause: any = {
      businessId: business.id,
    };

    if (vendorId) whereClause.vendorId = vendorId;
    if (expenseId) whereClause.expenseId = expenseId;
    if (paymentMethod && paymentMethod !== "ALL") whereClause.paymentMethod = paymentMethod;

    if (query) {
      whereClause.OR = [
        { receiptNumber: { contains: query } },
        { vendorName: { contains: query } },
        { reference: { contains: query } },
        { notes: { contains: query } },
        { vendor: { name: { contains: query } } },
        { expense: { expenseNumber: { contains: query } } },
      ];
    }

    const payouts = await prisma.payoutReceipt.findMany({
      where: whereClause,
      include: {
        vendor: true,
        expense: true,
      },
      orderBy: { paymentDate: "desc" },
    });

    const totalDisbursed = payouts.reduce((sum, p) => sum + p.amount, 0);

    return NextResponse.json({
      success: true,
      data: payouts,
      summary: {
        totalDisbursed: round2(totalDisbursed),
        count: payouts.length,
        currency: business.currency || "MAD",
      },
    });
  } catch (error: any) {
    console.error("GET /api/payout-receipts error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to retrieve payout receipts." },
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
      vendorId,
      vendorName,
      expenseId,
      paymentDate,
      amount,
      currency,
      paymentMethod = "Bank Transfer",
      reference,
      notes,
    } = body;

    const numAmount = round2(Number(amount));
    if (isNaN(numAmount) || numAmount <= 0) {
      return NextResponse.json(
        { success: false, error: "Payout amount must be greater than zero." },
        { status: 400 }
      );
    }

    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    // Resolve Vendor
    let finalVendorName = vendorName?.trim() || null;
    let finalVendorId = vendorId || null;

    if (finalVendorId) {
      const v = await prisma.vendor.findUnique({ where: { id: finalVendorId } });
      if (v) finalVendorName = v.name;
    }

    // Linked Expense & Overpayment Prevention
    let linkedExpense: any = null;
    if (expenseId) {
      linkedExpense = await prisma.expense.findUnique({
        where: { id: expenseId },
        include: { payoutReceipts: true, vendor: true },
      });

      if (!linkedExpense) {
        return NextResponse.json(
          { success: false, error: "Selected expense bill not found." },
          { status: 404 }
        );
      }

      if (!finalVendorId && linkedExpense.vendorId) {
        finalVendorId = linkedExpense.vendorId;
      }
      if (!finalVendorName) {
        finalVendorName = linkedExpense.vendorName || linkedExpense.vendor?.name || "Supplier";
      }

      const totalBill = linkedExpense.totalAmount || linkedExpense.amount;
      const currentPaid = round2(
        linkedExpense.payoutReceipts.reduce((sum: number, p: any) => sum + p.amount, 0)
      );
      const remainingBalance = round2(Math.max(0, totalBill - currentPaid));

      if (remainingBalance <= 0 || linkedExpense.status === "Paid") {
        return NextResponse.json(
          {
            success: false,
            error: `Expense bill ${linkedExpense.expenseNumber || linkedExpense.id} is already fully paid.`,
          },
          { status: 400 }
        );
      }

      if (currency && currency !== linkedExpense.currency) {
        return NextResponse.json(
          {
            success: false,
            error: `Payout currency (${currency}) must match expense currency (${linkedExpense.currency}).`,
          },
          { status: 400 }
        );
      }

      if (numAmount > remainingBalance) {
        return NextResponse.json(
          {
            success: false,
            error: `Payout amount (${numAmount} ${linkedExpense.currency}) exceeds remaining expense balance (${remainingBalance} ${linkedExpense.currency}).`,
          },
          { status: 400 }
        );
      }
    }

    if (!finalVendorName && !finalVendorId) {
      finalVendorName = "Supplier / Payee";
    }

    let finalNumber = receiptNumber?.trim();
    if (!finalNumber) {
      finalNumber = await generateNextPayoutReceiptNumber("PO-");
    }

    // Check duplicate payout receipt number
    const existingPayout = await prisma.payoutReceipt.findFirst({
      where: {
        businessId: business.id,
        receiptNumber: finalNumber,
      },
    });
    if (existingPayout) {
      return NextResponse.json(
        {
          success: false,
          error: `Payout receipt number "${finalNumber}" already exists. Please use a unique number.`,
        },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const payout = await tx.payoutReceipt.create({
        data: {
          businessId: business.id,
          receiptNumber: finalNumber,
          vendorId: finalVendorId,
          vendorName: finalVendorName,
          expenseId: expenseId || null,
          paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
          amount: numAmount,
          currency: currency || linkedExpense?.currency || business.currency || "MAD",
          paymentMethod: paymentMethod || "Bank Transfer",
          reference: reference?.trim() || null,
          notes: notes?.trim() || null,
        },
        include: {
          vendor: true,
          expense: true,
        },
      });

      // Update Expense paidAmount and status
      if (expenseId && linkedExpense) {
        const totalBill = linkedExpense.totalAmount || linkedExpense.amount;
        const updatedPaid = round2(linkedExpense.paidAmount + numAmount);
        const newStatus = updatedPaid >= totalBill ? "Paid" : "Partially Paid";

        await tx.expense.update({
          where: { id: expenseId },
          data: {
            paidAmount: updatedPaid,
            status: newStatus,
          },
        });
      }

      return payout;
    });

    return NextResponse.json({ success: true, data: result }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/payout-receipts error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to record payout receipt." },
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
      vendorId,
      vendorName,
      expenseId,
      paymentDate,
      amount,
      currency,
      paymentMethod,
      reference,
      notes,
    } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Payout ID is required." },
        { status: 400 }
      );
    }

    const existing = await prisma.payoutReceipt.findUnique({
      where: { id },
      include: { expense: true },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Payout receipt not found." },
        { status: 404 }
      );
    }

    const numAmount = round2(Number(amount));
    if (isNaN(numAmount) || numAmount <= 0) {
      return NextResponse.json(
        { success: false, error: "Payout amount must be greater than zero." },
        { status: 400 }
      );
    }

    const targetExpenseId = expenseId !== undefined ? expenseId : existing.expenseId;
    if (targetExpenseId) {
      const exp = await prisma.expense.findUnique({
        where: { id: targetExpenseId },
        include: { payoutReceipts: true },
      });

      if (exp) {
        const effectiveCurrency = currency || existing.currency;
        if (effectiveCurrency && effectiveCurrency !== exp.currency) {
          return NextResponse.json(
            {
              success: false,
              error: `Payout currency (${effectiveCurrency}) must match expense currency (${exp.currency}).`,
            },
            { status: 400 }
          );
        }

        const totalBill = exp.totalAmount || exp.amount;
        const otherPaid = round2(
          exp.payoutReceipts
            .filter((p) => p.id !== id)
            .reduce((sum, p) => sum + p.amount, 0)
        );
        const maxAllowed = round2(Math.max(0, totalBill - otherPaid));

        if (numAmount > maxAllowed) {
          return NextResponse.json(
            {
              success: false,
              error: `Updated payout (${numAmount}) exceeds remaining expense balance (${maxAllowed}).`,
            },
            { status: 400 }
          );
        }
      }
    }

    if (receiptNumber && receiptNumber.trim() !== existing.receiptNumber) {
      const collision = await prisma.payoutReceipt.findFirst({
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
            error: `Payout receipt number "${receiptNumber.trim()}" already exists.`,
          },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const payout = await tx.payoutReceipt.update({
        where: { id },
        data: {
          receiptNumber: receiptNumber?.trim() || existing.receiptNumber,
          vendorId: vendorId !== undefined ? vendorId : existing.vendorId,
          vendorName: vendorName !== undefined ? vendorName?.trim() || null : existing.vendorName,
          expenseId: targetExpenseId || null,
          paymentDate: paymentDate ? new Date(paymentDate) : existing.paymentDate,
          amount: numAmount,
          currency: currency || existing.currency,
          paymentMethod: paymentMethod || existing.paymentMethod,
          reference: reference !== undefined ? reference?.trim() || null : existing.reference,
          notes: notes !== undefined ? notes?.trim() || null : existing.notes,
        },
        include: {
          vendor: true,
          expense: true,
        },
      });

      // Recalculate old expense if changed
      if (existing.expenseId && existing.expenseId !== targetExpenseId) {
        const oldExpPayouts = await tx.payoutReceipt.findMany({
          where: { expenseId: existing.expenseId, id: { not: id } },
        });
        const oldPaid = round2(oldExpPayouts.reduce((s, p) => s + p.amount, 0));
        const oldExp = await tx.expense.findUnique({ where: { id: existing.expenseId } });
        if (oldExp) {
          const totalBill = oldExp.totalAmount || oldExp.amount;
          const oldStatus = oldPaid >= totalBill ? "Paid" : oldPaid > 0 ? "Partially Paid" : "Pending";
          await tx.expense.update({
            where: { id: existing.expenseId },
            data: { paidAmount: oldPaid, status: oldStatus },
          });
        }
      }

      if (targetExpenseId) {
        const newExpPayouts = await tx.payoutReceipt.findMany({
          where: { expenseId: targetExpenseId },
        });
        const newPaid = round2(newExpPayouts.reduce((s, p) => s + p.amount, 0));
        const newExp = await tx.expense.findUnique({ where: { id: targetExpenseId } });
        if (newExp) {
          const totalBill = newExp.totalAmount || newExp.amount;
          const newStatus = newPaid >= totalBill ? "Paid" : newPaid > 0 ? "Partially Paid" : "Pending";
          await tx.expense.update({
            where: { id: targetExpenseId },
            data: { paidAmount: newPaid, status: newStatus },
          });
        }
      }

      return payout;
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    console.error("PUT /api/payout-receipts error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to update payout receipt." },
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
        { success: false, error: "Payout ID is required." },
        { status: 400 }
      );
    }

    const existing = await prisma.payoutReceipt.findUnique({
      where: { id },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Payout receipt not found." },
        { status: 404 }
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.payoutReceipt.delete({ where: { id } });

      if (existing.expenseId) {
        const remainingPayouts = await tx.payoutReceipt.findMany({
          where: { expenseId: existing.expenseId },
        });
        const totalPaid = round2(remainingPayouts.reduce((s, p) => s + p.amount, 0));
        const exp = await tx.expense.findUnique({ where: { id: existing.expenseId } });
        if (exp) {
          const totalBill = exp.totalAmount || exp.amount;
          const newStatus = totalPaid >= totalBill ? "Paid" : totalPaid > 0 ? "Partially Paid" : "Pending";
          await tx.expense.update({
            where: { id: existing.expenseId },
            data: { paidAmount: totalPaid, status: newStatus },
          });
        }
      }
    });

    return NextResponse.json({
      success: true,
      message: `Payout voucher ${existing.receiptNumber} deleted.`,
    });
  } catch (error: any) {
    console.error("DELETE /api/payout-receipts error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to delete payout receipt." },
      { status: 500 }
    );
  }
}
