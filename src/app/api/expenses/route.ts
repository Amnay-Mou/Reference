import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  calculateExpenseTotals,
  generateNextExpenseNumber,
} from "@/lib/invoice-utils";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const action = searchParams.get("action");
    const query = searchParams.get("q")?.trim();
    const category = searchParams.get("category")?.trim();
    const status = searchParams.get("status")?.trim();
    const paymentMode = searchParams.get("paymentMode")?.trim();
    const vendorId = searchParams.get("vendorId")?.trim();

    // 1. Action: Next expense sequence number
    if (action === "next-number") {
      const nextNum = await generateNextExpenseNumber("EXP-");
      return NextResponse.json({ success: true, nextNumber: nextNum });
    }

    // 2. Fetch single expense by ID
    if (id) {
      const expense = await prisma.expense.findUnique({
        where: { id },
        include: {
          vendor: true,
          business: true,
        },
      });

      if (!expense) {
        return NextResponse.json(
          { success: false, error: "Expense record not found." },
          { status: 404 }
        );
      }

      return NextResponse.json({ success: true, data: expense });
    }

    // 3. List expenses with filtering & summary calculation
    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    const whereClause: any = {
      businessId: business.id,
    };

    if (category && category !== "ALL") {
      whereClause.category = category;
    }

    if (status && status !== "ALL") {
      whereClause.status = status;
    }

    if (paymentMode && paymentMode !== "ALL") {
      whereClause.paymentMode = paymentMode;
    }

    if (vendorId) {
      whereClause.vendorId = vendorId;
    }

    if (query) {
      whereClause.OR = [
        { expenseNumber: { contains: query } },
        { category: { contains: query } },
        { vendorName: { contains: query } },
        { reference: { contains: query } },
        { notes: { contains: query } },
        { vendor: { name: { contains: query } } },
      ];
    }

    const [expenses, allBusinessExpenses] = await Promise.all([
      prisma.expense.findMany({
        where: whereClause,
        include: {
          vendor: true,
        },
        orderBy: { expenseDate: "desc" },
      }),
      prisma.expense.findMany({
        where: { businessId: business.id },
        select: {
          category: true,
          status: true,
          amount: true,
          taxAmount: true,
          totalAmount: true,
        },
      }),
    ]);

    // Summary calculations across all business expenses
    let totalSpends = 0;
    let totalTax = 0;
    let paidTotal = 0;
    let pendingTotal = 0;

    const categoryBreakdown: Record<string, { count: number; total: number }> = {};

    for (const exp of allBusinessExpenses) {
      const expTotal = exp.totalAmount || exp.amount;
      totalSpends += expTotal;
      totalTax += exp.taxAmount || 0;

      if (exp.status === "Paid") {
        paidTotal += expTotal;
      } else if (exp.status === "Pending") {
        pendingTotal += expTotal;
      }

      if (!categoryBreakdown[exp.category]) {
        categoryBreakdown[exp.category] = { count: 0, total: 0 };
      }
      categoryBreakdown[exp.category].count += 1;
      categoryBreakdown[exp.category].total += expTotal;
    }

    const counts = {
      all: allBusinessExpenses.length,
      paid: allBusinessExpenses.filter((e) => e.status === "Paid").length,
      pending: allBusinessExpenses.filter((e) => e.status === "Pending").length,
    };

    return NextResponse.json({
      success: true,
      data: expenses,
      summary: {
        totalSpends: Math.round(totalSpends * 100) / 100,
        totalTax: Math.round(totalTax * 100) / 100,
        paidTotal: Math.round(paidTotal * 100) / 100,
        pendingTotal: Math.round(pendingTotal * 100) / 100,
        currency: business.currency || "MAD",
        categoryBreakdown,
        counts,
      },
    });
  } catch (error: any) {
    console.error("GET /api/expenses error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to retrieve expense records." },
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
      expenseNumber,
      category,
      vendorId,
      vendorName,
      expenseDate,
      amount,
      taxRate = 0,
      currency,
      paymentMode = "Bank Transfer",
      status = "Paid",
      reference,
      notes,
      receiptUrl,
      receiptName,
    } = body;

    // Validation
    if (!category || typeof category !== "string" || category.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "Expense category is required." },
        { status: 400 }
      );
    }

    const numAmount = Number(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid positive expense amount." },
        { status: 400 }
      );
    }

    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    // Decimal-safe calculations
    const totals = calculateExpenseTotals(numAmount, Number(taxRate) || 0);

    // Resolve Vendor
    let finalVendorName = vendorName?.trim() || null;
    let finalVendorId = vendorId || null;

    if (finalVendorId) {
      const vendor = await prisma.vendor.findUnique({ where: { id: finalVendorId } });
      if (vendor) {
        finalVendorName = vendor.name;
      } else {
        finalVendorId = null;
      }
    }

    // Sequence reference number
    let finalExpNum = expenseNumber?.trim();
    if (!finalExpNum) {
      finalExpNum = await generateNextExpenseNumber("EXP-");
    }

    const expense = await prisma.expense.create({
      data: {
        businessId: business.id,
        vendorId: finalVendorId,
        vendorName: finalVendorName,
        expenseNumber: finalExpNum,
        category: category.trim(),
        expenseDate: expenseDate ? new Date(expenseDate) : new Date(),
        amount: totals.amount,
        taxRate: Number(taxRate) || 0,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        currency: currency?.trim() || business.currency || "MAD",
        paymentMode: paymentMode || "Bank Transfer",
        status: status || "Paid",
        reference: reference?.trim() || null,
        notes: notes?.trim() || null,
        receiptUrl: receiptUrl || null,
        receiptName: receiptName || null,
      },
      include: {
        vendor: true,
      },
    });

    return NextResponse.json({ success: true, data: expense }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/expenses error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to record expense." },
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
      expenseNumber,
      category,
      vendorId,
      vendorName,
      expenseDate,
      amount,
      taxRate = 0,
      currency,
      paymentMode,
      status,
      reference,
      notes,
      receiptUrl,
      receiptName,
    } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Expense ID is required for update." },
        { status: 400 }
      );
    }

    const existing = await prisma.expense.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Expense record not found." },
        { status: 404 }
      );
    }

    const numAmount = amount !== undefined ? Number(amount) : existing.amount;
    if (isNaN(numAmount) || numAmount <= 0) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid positive expense amount." },
        { status: 400 }
      );
    }

    const numTaxRate = taxRate !== undefined ? Number(taxRate) : existing.taxRate;
    const totals = calculateExpenseTotals(numAmount, numTaxRate);

    // Resolve Vendor
    let finalVendorName = vendorName !== undefined ? (vendorName?.trim() || null) : existing.vendorName;
    let finalVendorId = vendorId !== undefined ? (vendorId || null) : existing.vendorId;

    if (finalVendorId) {
      const vendor = await prisma.vendor.findUnique({ where: { id: finalVendorId } });
      if (vendor) {
        finalVendorName = vendor.name;
      }
    }

    const updated = await prisma.expense.update({
      where: { id },
      data: {
        expenseNumber: expenseNumber !== undefined ? (expenseNumber?.trim() || existing.expenseNumber) : existing.expenseNumber,
        category: category !== undefined ? category.trim() : existing.category,
        vendorId: finalVendorId,
        vendorName: finalVendorName,
        expenseDate: expenseDate ? new Date(expenseDate) : existing.expenseDate,
        amount: totals.amount,
        taxRate: numTaxRate,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        currency: currency || existing.currency,
        paymentMode: paymentMode || existing.paymentMode,
        status: status || existing.status,
        reference: reference !== undefined ? (reference?.trim() || null) : existing.reference,
        notes: notes !== undefined ? (notes?.trim() || null) : existing.notes,
        receiptUrl: receiptUrl !== undefined ? (receiptUrl || null) : existing.receiptUrl,
        receiptName: receiptName !== undefined ? (receiptName || null) : existing.receiptName,
      },
      include: {
        vendor: true,
      },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    console.error("PUT /api/expenses error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to update expense." },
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
        { success: false, error: "Expense ID is required." },
        { status: 400 }
      );
    }

    const existing = await prisma.expense.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Expense not found." },
        { status: 404 }
      );
    }

    await prisma.expense.delete({ where: { id } });

    return NextResponse.json({
      success: true,
      message: `Expense ${existing.expenseNumber || ""} deleted successfully.`,
    });
  } catch (error: any) {
    console.error("DELETE /api/expenses error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to delete expense." },
      { status: 500 }
    );
  }
}
