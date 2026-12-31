import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  calculateInvoiceTotals,
  generateNextQuotationNumber,
  generateNextInvoiceNumber,
  validateQuantityForUnit,
  isCountBasedUnit,
} from "@/lib/invoice-utils";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const action = searchParams.get("action");
    const status = searchParams.get("status")?.toUpperCase();
    const query = searchParams.get("q")?.trim();

    // 1. Action: next quotation number
    if (action === "next-number") {
      const biz = await prisma.business.findFirst();
      const prefix = biz?.quotePrefix || "Q";
      const nextNum = await generateNextQuotationNumber(prefix);
      return NextResponse.json({ success: true, nextNumber: nextNum });
    }

    // 2. Fetch single quotation by ID
    if (id) {
      const quotation = await prisma.quotation.findUnique({
        where: { id },
        include: {
          client: true,
          items: {
            include: {
              product: true,
            },
          },
          business: true,
        },
      });

      if (!quotation) {
        return NextResponse.json(
          { success: false, error: "Quotation not found." },
          { status: 404 }
        );
      }

      return NextResponse.json({ success: true, data: quotation });
    }

    // 3. List quotations with filtering
    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    const whereClause: any = {
      businessId: business.id,
    };

    if (status && status !== "ALL") {
      whereClause.status = {
        equals:
          status === "ACCEPTED"
            ? "Accepted"
            : status === "SENT"
            ? "Sent"
            : status === "DRAFT"
            ? "Draft"
            : status === "REJECTED"
            ? "Rejected"
            : status === "EXPIRED"
            ? "Expired"
            : status === "CONVERTED"
            ? "Converted"
            : status,
      };
    }

    if (query) {
      whereClause.OR = [
        { quotationNumber: { contains: query } },
        { client: { name: { contains: query } } },
      ];
    }

    const [quotations, allQuotes] = await Promise.all([
      prisma.quotation.findMany({
        where: whereClause,
        include: {
          client: true,
          items: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.quotation.findMany({
        where: { businessId: business.id },
        select: { status: true, validUntil: true },
      }),
    ]);

    // Aggregate counts for status tabs
    const counts = {
      all: allQuotes.length,
      draft: allQuotes.filter((q) => q.status === "Draft").length,
      sent: allQuotes.filter((q) => q.status === "Sent").length,
      accepted: allQuotes.filter((q) => q.status === "Accepted").length,
      rejected: allQuotes.filter((q) => q.status === "Rejected").length,
      expired: allQuotes.filter((q) => q.status === "Expired").length,
      converted: allQuotes.filter((q) => q.status === "Converted").length,
    };

    return NextResponse.json({
      success: true,
      data: quotations,
      counts,
    });
  } catch (error: any) {
    console.error("GET /api/quotations error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to retrieve quotations." },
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
      clientId,
      quotationNumber,
      quotationDate,
      validUntil,
      status = "Draft",
      discountType = "PERCENT",
      discountValue = 0,
      currency,
      notes,
      terms,
      items,
    } = body;

    if (!clientId) {
      return NextResponse.json(
        { success: false, error: "Client is required for creating a quotation." },
        { status: 400 }
      );
    }

    const client = await prisma.client.findUnique({ where: { id: clientId } });
    if (!client) {
      return NextResponse.json(
        { success: false, error: "Selected client does not exist." },
        { status: 404 }
      );
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { success: false, error: "Quotation must contain at least one line item." },
        { status: 400 }
      );
    }

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.description || it.description.trim().length === 0) {
        return NextResponse.json(
          { success: false, error: `Item #${i + 1} description is required.` },
          { status: 400 }
        );
      }
      const numQty = Number(it.quantity);
      if (isNaN(numQty) || numQty <= 0) {
        return NextResponse.json(
          { success: false, error: `Item #${i + 1} quantity must be greater than 0.` },
          { status: 400 }
        );
      }
      const qtyValidation = validateQuantityForUnit(numQty, it.unit);
      if (!qtyValidation.valid) {
        return NextResponse.json(
          {
            success: false,
            error: `Item #${i + 1} (${it.description.trim()}): ${qtyValidation.error}`,
          },
          { status: 400 }
        );
      }
      if (Number(it.rate) < 0) {
        return NextResponse.json(
          { success: false, error: `Item #${i + 1} rate cannot be negative.` },
          { status: 400 }
        );
      }
    }

    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    // Determine unique quotation number
    let finalQuoteNum = quotationNumber?.trim();
    if (!finalQuoteNum) {
      finalQuoteNum = await generateNextQuotationNumber("Q");
    }

    const existing = await prisma.quotation.findFirst({
      where: {
        businessId: business.id,
        quotationNumber: finalQuoteNum,
      },
    });
    if (existing) {
      return NextResponse.json(
        {
          success: false,
          error: `Quotation number "${finalQuoteNum}" already exists. Please use a unique number.`,
        },
        { status: 400 }
      );
    }

    const calc = calculateInvoiceTotals(items, discountType, discountValue);

    const parsedQuoteDate = quotationDate ? new Date(quotationDate) : new Date();
    const parsedValidUntil = validUntil
      ? new Date(validUntil)
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const created = await prisma.$transaction(async (tx) => {
      const q = await tx.quotation.create({
        data: {
          businessId: business.id,
          clientId: client.id,
          quotationNumber: finalQuoteNum,
          quotationDate: parsedQuoteDate,
          validUntil: parsedValidUntil,
          status: status || "Draft",
          subtotal: calc.subtotal,
          discountType: discountType || "PERCENT",
          discountValue: Number(discountValue) || 0,
          discountTotal: calc.discountTotal,
          taxTotal: calc.taxTotal,
          total: calc.grandTotal,
          currency: currency || business.currency || "MAD",
          notes: notes?.trim() || null,
          terms: terms?.trim() || null,
          items: {
            create: calc.items.map((it, idx) => ({
              description: items[idx].description.trim(),
              productId:
                typeof items[idx].productId === "string" &&
                items[idx].productId.trim().length > 0
                  ? items[idx].productId.trim()
                  : null,
              quantity: it.quantity,
              unit: items[idx].unit || "Hours",
              rate: it.rate,
              taxRate: it.taxRate,
              discount: it.discount,
              amount: it.amount,
            })),
          },
        },
        include: {
          client: true,
          items: true,
        },
      });
      return q;
    });

    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/quotations error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to create quotation." },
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
      clientId,
      quotationNumber,
      quotationDate,
      validUntil,
      status,
      discountType = "PERCENT",
      discountValue = 0,
      currency,
      notes,
      terms,
      items,
    } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Quotation ID is required for updating." },
        { status: 400 }
      );
    }

    const existing = await prisma.quotation.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Quotation not found." },
        { status: 404 }
      );
    }

    if (!clientId) {
      return NextResponse.json(
        { success: false, error: "Client is required." },
        { status: 400 }
      );
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { success: false, error: "Quotation must contain at least one line item." },
        { status: 400 }
      );
    }

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.description || it.description.trim().length === 0) {
        return NextResponse.json(
          { success: false, error: `Item #${i + 1} description is required.` },
          { status: 400 }
        );
      }
      const numQty = Number(it.quantity);
      if (isNaN(numQty) || numQty <= 0) {
        return NextResponse.json(
          { success: false, error: `Item #${i + 1} quantity must be greater than 0.` },
          { status: 400 }
        );
      }
      const qtyValidation = validateQuantityForUnit(numQty, it.unit);
      if (!qtyValidation.valid) {
        return NextResponse.json(
          {
            success: false,
            error: `Item #${i + 1} (${it.description.trim()}): ${qtyValidation.error}`,
          },
          { status: 400 }
        );
      }
      if (Number(it.rate) < 0) {
        return NextResponse.json(
          { success: false, error: `Item #${i + 1} rate cannot be negative.` },
          { status: 400 }
        );
      }
    }

    if (quotationNumber && quotationNumber !== existing.quotationNumber) {
      const conflict = await prisma.quotation.findFirst({
        where: {
          businessId: existing.businessId,
          quotationNumber: quotationNumber.trim(),
          id: { not: id },
        },
      });
      if (conflict) {
        return NextResponse.json(
          {
            success: false,
            error: `Quotation number "${quotationNumber}" is already in use.`,
          },
          { status: 400 }
        );
      }
    }

    const calc = calculateInvoiceTotals(items, discountType, discountValue);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.quotationItem.deleteMany({
        where: { quotationId: id },
      });

      const q = await tx.quotation.update({
        where: { id },
        data: {
          clientId,
          quotationNumber: (quotationNumber || existing.quotationNumber).trim(),
          quotationDate: quotationDate ? new Date(quotationDate) : existing.quotationDate,
          validUntil: validUntil ? new Date(validUntil) : existing.validUntil,
          status: status || existing.status,
          subtotal: calc.subtotal,
          discountType,
          discountValue: Number(discountValue) || 0,
          discountTotal: calc.discountTotal,
          taxTotal: calc.taxTotal,
          total: calc.grandTotal,
          currency: currency || existing.currency,
          notes: notes !== undefined ? (notes?.trim() || null) : existing.notes,
          terms: terms !== undefined ? (terms?.trim() || null) : existing.terms,
          items: {
            create: calc.items.map((it, idx) => ({
              description: items[idx].description.trim(),
              productId:
                typeof items[idx].productId === "string" &&
                items[idx].productId.trim().length > 0
                  ? items[idx].productId.trim()
                  : null,
              quantity: it.quantity,
              unit: items[idx].unit || "Hours",
              rate: it.rate,
              taxRate: it.taxRate,
              discount: it.discount,
              amount: it.amount,
            })),
          },
        },
        include: {
          client: true,
          items: true,
        },
      });
      return q;
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    console.error("PUT /api/quotations error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to update quotation." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { id, action, status } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Quotation ID is required." },
        { status: 400 }
      );
    }

    const quotation = await prisma.quotation.findUnique({
      where: { id },
      include: { items: true, client: true },
    });
    if (!quotation) {
      return NextResponse.json(
        { success: false, error: "Quotation not found." },
        { status: 404 }
      );
    }

    // Action 1: Status Update
    if (action === "status") {
      if (!status) {
        return NextResponse.json(
          { success: false, error: "New status is required." },
          { status: 400 }
        );
      }
      const updated = await prisma.quotation.update({
        where: { id },
        data: { status },
        include: { client: true, items: true },
      });
      return NextResponse.json({ success: true, data: updated });
    }

    // Action 2: Duplicate Quotation
    if (action === "duplicate") {
      const nextNumber = await generateNextQuotationNumber("Q");
      const duplicated = await prisma.quotation.create({
        data: {
          businessId: quotation.businessId,
          clientId: quotation.clientId,
          quotationNumber: nextNumber,
          quotationDate: new Date(),
          validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          status: "Draft",
          subtotal: quotation.subtotal,
          discountType: quotation.discountType,
          discountValue: quotation.discountValue,
          discountTotal: quotation.discountTotal,
          taxTotal: quotation.taxTotal,
          total: quotation.total,
          currency: quotation.currency,
          notes: quotation.notes,
          terms: quotation.terms,
          items: {
            create: quotation.items.map((it) => ({
              description: it.description,
              productId: it.productId || null,
              quantity: it.quantity,
              unit: it.unit,
              rate: it.rate,
              taxRate: it.taxRate,
              discount: it.discount,
              amount: it.amount,
            })),
          },
        },
        include: {
          client: true,
          items: true,
        },
      });
      return NextResponse.json({ success: true, data: duplicated }, { status: 201 });
    }

    // Action 3: Convert to Invoice
    if (action === "convert-to-invoice") {
      if (quotation.status === "Converted" || quotation.convertedInvoiceId) {
        return NextResponse.json(
          {
            success: false,
            error: `Quotation ${quotation.quotationNumber} has already been converted to an invoice.`,
          },
          { status: 400 }
        );
      }

      const nextInvoiceNumber = await generateNextInvoiceNumber("A");

      const result = await prisma.$transaction(async (tx) => {
        // Create new Invoice using existing client and quotation line items
        const newInvoice = await tx.invoice.create({
          data: {
            businessId: quotation.businessId,
            clientId: quotation.clientId,
            invoiceNumber: nextInvoiceNumber,
            poNumber: `REF-${quotation.quotationNumber}`,
            invoiceDate: new Date(),
            dueDate: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
            status: "Draft",
            subtotal: quotation.subtotal,
            discountType: quotation.discountType,
            discountValue: quotation.discountValue,
            discountTotal: quotation.discountTotal,
            taxTotal: quotation.taxTotal,
            total: quotation.total,
            currency: quotation.currency,
            notes: quotation.notes,
            terms: quotation.terms,
            items: {
              create: quotation.items.map((it) => ({
                description: it.description,
                productId: it.productId || null,
                quantity: it.quantity,
                unit: it.unit,
                rate: it.rate,
                taxRate: it.taxRate,
                discount: it.discount,
                amount: it.amount,
              })),
            },
          },
          include: { client: true, items: true },
        });

        // Mark quotation as Converted
        const updatedQuotation = await tx.quotation.update({
          where: { id: quotation.id },
          data: {
            status: "Converted",
            convertedInvoiceId: newInvoice.id,
          },
          include: { client: true, items: true },
        });

        return { invoice: newInvoice, quotation: updatedQuotation };
      });

      return NextResponse.json({
        success: true,
        message: `Quotation ${quotation.quotationNumber} successfully converted to Invoice ${result.invoice.invoiceNumber}.`,
        data: result,
      });
    }

    return NextResponse.json(
      { success: false, error: "Invalid PATCH action." },
      { status: 400 }
    );
  } catch (error: any) {
    console.error("PATCH /api/quotations error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to modify quotation." },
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
        { success: false, error: "Quotation ID is required." },
        { status: 400 }
      );
    }

    const existing = await prisma.quotation.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Quotation not found." },
        { status: 404 }
      );
    }

    await prisma.quotation.delete({ where: { id } });

    return NextResponse.json({
      success: true,
      message: `Quotation ${existing.quotationNumber} deleted successfully.`,
    });
  } catch (error: any) {
    console.error("DELETE /api/quotations error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to delete quotation." },
      { status: 500 }
    );
  }
}
