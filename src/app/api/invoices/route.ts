import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  calculateInvoiceTotals,
  generateNextInvoiceNumber,
  validateQuantityForUnit,
  isCountBasedUnit,
  round2,
} from "@/lib/invoice-utils";
import { getInvoiceFulfillmentInfo } from "@/lib/fulfillment";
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

    // 1. Action: get next auto-generated unique invoice number
    if (action === "next-number") {
      const biz = await prisma.business.findFirst();
      const prefix = biz?.invoicePrefix || "A";
      const nextNum = await generateNextInvoiceNumber(prefix);
      return NextResponse.json({ success: true, nextNumber: nextNum });
    }

    // 2. Fetch single invoice by ID
    if (id) {
      const invoice = await prisma.invoice.findUnique({
        where: { id },
        include: {
          client: true,
          items: {
            include: {
              product: true,
            },
          },
          salesReturns: {
            where: { status: { not: "Cancelled" } },
            include: { items: true },
          },
          creditNotes: {
            where: { status: { not: "Void" } },
            select: { id: true, total: true, refundedAmount: true, status: true },
          },
          business: true,
        },
      });

      if (!invoice) {
        return NextResponse.json(
          { success: false, error: "Invoice not found." },
          { status: 404 }
        );
      }

      const fulfillmentInfo = await getInvoiceFulfillmentInfo(id);

      // Return Status
      let totalReturnedQty = 0;
      let totalOriginalQty = 0;
      if (invoice.items) {
        for (const item of invoice.items) {
          totalOriginalQty += item.quantity;
        }
      }
      if (invoice.salesReturns) {
        for (const sr of invoice.salesReturns) {
          for (const item of sr.items) {
            totalReturnedQty += item.quantity;
          }
        }
      }
      let returnStatus: "NOT RETURNED" | "PARTIALLY RETURNED" | "FULLY RETURNED" =
        "NOT RETURNED";
      if (totalReturnedQty >= totalOriginalQty && totalOriginalQty > 0) {
        returnStatus = "FULLY RETURNED";
      } else if (totalReturnedQty > 0) {
        returnStatus = "PARTIALLY RETURNED";
      }

      // Derived Credit Note & Refund Status
      let totalCreditedAmount = 0;
      let totalRefundedAmount = 0;
      if (invoice.creditNotes) {
        for (const cn of invoice.creditNotes) {
          totalCreditedAmount += cn.total;
          totalRefundedAmount += cn.refundedAmount || 0;
        }
      }
      let creditStatus: "NOT CREDITED" | "PARTIALLY CREDITED" | "FULLY CREDITED" =
        "NOT CREDITED";
      if (totalCreditedAmount >= invoice.total - 1e-4 && invoice.total > 0) {
        creditStatus = "FULLY CREDITED";
      } else if (totalCreditedAmount > 0) {
        creditStatus = "PARTIALLY CREDITED";
      }

      let refundStatus: "NOT REFUNDED" | "PARTIALLY REFUNDED" | "FULLY REFUNDED" =
        "NOT REFUNDED";
      if (totalRefundedAmount >= invoice.total - 1e-4 && invoice.total > 0) {
        refundStatus = "FULLY REFUNDED";
      } else if (totalRefundedAmount > 0) {
        refundStatus = "PARTIALLY REFUNDED";
      }

      return NextResponse.json({
        success: true,
        data: {
          ...invoice,
          fulfillmentStatus: fulfillmentInfo?.fulfillmentStatus || "UNFULFILLED",
          fulfillmentInfo,
          returnStatus,
          creditStatus,
          refundStatus,
          totalCreditedAmount: round2(totalCreditedAmount),
          totalRefundedAmount: round2(totalRefundedAmount),
        },
      });
    }

    // 3. List invoices with filtering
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
          status === "PAID"
            ? "Paid"
            : status === "SENT"
            ? "Sent"
            : status === "DRAFT"
            ? "Draft"
            : status === "OVERDUE"
            ? "Overdue"
            : status,
      };
    }

    if (query) {
      whereClause.OR = [
        { invoiceNumber: { contains: query } },
        { poNumber: { contains: query } },
        { client: { name: { contains: query } } },
      ];
    }

    const [invoices, allInvoices] = await Promise.all([
      prisma.invoice.findMany({
        where: whereClause,
        include: {
          client: true,
          items: true,
          salesReturns: {
            where: { status: { not: "Cancelled" } },
            include: { items: true },
          },
          creditNotes: {
            where: { status: { not: "Void" } },
            select: { id: true, total: true, refundedAmount: true, status: true },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.invoice.findMany({
        where: { businessId: business.id },
        select: { status: true },
      }),
    ]);

    // Aggregate counts for status tabs
    const counts = {
      all: allInvoices.length,
      draft: allInvoices.filter((i) => i.status === "Draft").length,
      sent: allInvoices.filter((i) => i.status === "Sent").length,
      paid: allInvoices.filter((i) => i.status === "Paid").length,
      overdue: allInvoices.filter((i) => i.status === "Overdue").length,
    };

    // Compute fulfillment status for listed invoices
    const invoiceNumbers = invoices.map((i) => i.invoiceNumber);
    const relatedRefs = [
      ...invoiceNumbers.map((n) => `INV-${n}`),
      ...invoiceNumbers.map((n) => `REV-${n}`),
    ];
    const movements =
      relatedRefs.length > 0
        ? await prisma.stockMovement.findMany({
            where: { reference: { in: relatedRefs } },
            select: { reference: true, type: true, createdAt: true },
            orderBy: { createdAt: "asc" },
          })
        : [];

    const enrichedInvoices = invoices.map((inv) => {
      const invRef = `INV-${inv.invoiceNumber}`;
      const revRef = `REV-${inv.invoiceNumber}`;
      const invCreatedAt = new Date(inv.createdAt).getTime() - 2000;
      const invMovements = movements.filter(
        (m) =>
          (m.reference === invRef || m.reference === revRef) &&
          new Date(m.createdAt).getTime() >= invCreatedAt
      );

      const outMovements = invMovements.filter(
        (m) => m.reference === invRef && m.type === "OUT"
      );
      const revMovements = invMovements.filter(
        (m) => m.reference === revRef && m.type === "IN"
      );

      const lastRevTime =
        revMovements.length > 0
          ? new Date(revMovements[revMovements.length - 1].createdAt).getTime()
          : 0;

      const activeOutMovements = outMovements.filter(
        (m) => new Date(m.createdAt).getTime() > lastRevTime
      );

      let fulfillmentStatus: "UNFULFILLED" | "FULFILLED" | "REVERSED" =
        "UNFULFILLED";
      if (outMovements.length > 0) {
        fulfillmentStatus = activeOutMovements.length > 0 ? "FULFILLED" : "REVERSED";
      }

      // Derived Sales Return Status
      let totalOriginalQty = 0;
      for (const it of inv.items) {
        totalOriginalQty += it.quantity;
      }
      let totalReturnedQty = 0;
      if (inv.salesReturns) {
        for (const sr of inv.salesReturns) {
          if (sr.status === "Confirmed") {
            for (const sri of sr.items) {
              totalReturnedQty += sri.quantity;
            }
          }
        }
      }
      let returnStatus: "NOT RETURNED" | "PARTIALLY RETURNED" | "FULLY RETURNED" =
        "NOT RETURNED";
      if (totalReturnedQty >= totalOriginalQty && totalOriginalQty > 0) {
        returnStatus = "FULLY RETURNED";
      } else if (totalReturnedQty > 0) {
        returnStatus = "PARTIALLY RETURNED";
      }

      // Derived Credit Note & Refund Status
      let totalCreditedAmount = 0;
      let totalRefundedAmount = 0;
      if (inv.creditNotes) {
        for (const cn of inv.creditNotes) {
          totalCreditedAmount += cn.total;
          totalRefundedAmount += cn.refundedAmount || 0;
        }
      }
      let creditStatus: "NOT CREDITED" | "PARTIALLY CREDITED" | "FULLY CREDITED" =
        "NOT CREDITED";
      if (totalCreditedAmount >= inv.total - 1e-4 && inv.total > 0) {
        creditStatus = "FULLY CREDITED";
      } else if (totalCreditedAmount > 0) {
        creditStatus = "PARTIALLY CREDITED";
      }

      let refundStatus: "NOT REFUNDED" | "PARTIALLY REFUNDED" | "FULLY REFUNDED" =
        "NOT REFUNDED";
      if (totalRefundedAmount >= inv.total - 1e-4 && inv.total > 0) {
        refundStatus = "FULLY REFUNDED";
      } else if (totalRefundedAmount > 0) {
        refundStatus = "PARTIALLY REFUNDED";
      }

      return {
        ...inv,
        fulfillmentStatus,
        returnStatus,
        creditStatus,
        refundStatus,
        totalCreditedAmount: round2(totalCreditedAmount),
        totalRefundedAmount: round2(totalRefundedAmount),
      };
    });

    return NextResponse.json({
      success: true,
      data: enrichedInvoices,
      invoices: enrichedInvoices,
      counts,
    });
  } catch (error: any) {
    console.error("GET /api/invoices error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to retrieve invoices." },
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
      invoiceNumber,
      poNumber,
      invoiceDate,
      dueDate,
      status = "Draft",
      discountType = "PERCENT",
      discountValue = 0,
      currency,
      notes,
      terms,
      items,
    } = body;

    // Server-side validation
    if (!clientId) {
      return NextResponse.json(
        { success: false, error: "Client is required for creating an invoice." },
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
        { success: false, error: "Invoice must contain at least one line item." },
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

    // Determine invoice number
    let finalInvoiceNum = invoiceNumber?.trim();
    if (!finalInvoiceNum) {
      finalInvoiceNum = await generateNextInvoiceNumber("A");
    }

    // Check uniqueness of invoiceNumber
    const existing = await prisma.invoice.findFirst({
      where: {
        businessId: business.id,
        invoiceNumber: finalInvoiceNum,
      },
    });
    if (existing) {
      // If user supplied number collides, regenerate or reject
      return NextResponse.json(
        {
          success: false,
          error: `Invoice number "${finalInvoiceNum}" already exists. Please use a unique number.`,
        },
        { status: 400 }
      );
    }

    const hasHistoricalMovements = await prisma.stockMovement.findFirst({
      where: {
        reference: { in: [`INV-${finalInvoiceNum}`, `REV-${finalInvoiceNum}`] },
      },
    });
    if (hasHistoricalMovements) {
      return NextResponse.json(
        {
          success: false,
          error: `Invoice number "${finalInvoiceNum}" has historical inventory audit records from a previously issued document and cannot be reused. Please use a unique number.`,
        },
        { status: 400 }
      );
    }

    // Perform decimal-safe server-side calculations
    const calc = calculateInvoiceTotals(items, discountType, discountValue);

    const parsedInvoiceDate = invoiceDate ? new Date(invoiceDate) : new Date();
    const parsedDueDate = dueDate
      ? new Date(dueDate)
      : new Date(Date.now() + 15 * 24 * 60 * 60 * 1000);

    const createdInvoice = await prisma.$transaction(async (tx) => {
      const inv = await tx.invoice.create({
        data: {
          businessId: business.id,
          clientId: client.id,
          invoiceNumber: finalInvoiceNum,
          poNumber: poNumber?.trim() || null,
          invoiceDate: parsedInvoiceDate,
          dueDate: parsedDueDate,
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
          salesReturns: {
            where: { status: { not: "Cancelled" } },
            include: { items: true },
          },
          creditNotes: {
            where: { status: { not: "Void" } },
            select: { id: true, total: true, refundedAmount: true, status: true },
          },
        },
      });
      return inv;
    });

    return NextResponse.json({ success: true, data: createdInvoice }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/invoices error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to create invoice." },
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
      invoiceNumber,
      poNumber,
      invoiceDate,
      dueDate,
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
        { success: false, error: "Invoice ID is required for updating." },
        { status: 400 }
      );
    }

    const existing = await prisma.invoice.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Invoice not found." },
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
        { success: false, error: "Invoice must contain at least one line item." },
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

    // Check unique number conflict with other invoices
    if (invoiceNumber && invoiceNumber !== existing.invoiceNumber) {
      const conflict = await prisma.invoice.findFirst({
        where: {
          businessId: existing.businessId,
          invoiceNumber: invoiceNumber.trim(),
          id: { not: id },
        },
      });
      if (conflict) {
        return NextResponse.json(
          {
            success: false,
            error: `Invoice number "${invoiceNumber}" is already in use by another invoice.`,
          },
          { status: 400 }
        );
      }
    }

    // Guard: Prevent silent modifications to fulfilled invoices
    const fulfillmentInfo = await getInvoiceFulfillmentInfo(id);
    if (fulfillmentInfo && fulfillmentInfo.fulfillmentStatus === "FULFILLED") {
      const oldItems = existing.items;
      const itemsChanged =
        items.length !== oldItems.length ||
        items.some((it: any, idx: number) => {
          const old = oldItems[idx];
          if (!old) return true;
          const oldProd = old.productId || null;
          const newProd =
            typeof it.productId === "string" && it.productId.trim().length > 0
              ? it.productId.trim()
              : null;
          return (
            oldProd !== newProd ||
            Number(it.quantity) !== Number(old.quantity)
          );
        });

      if (itemsChanged) {
        return NextResponse.json(
          {
            success: false,
            error: `Cannot modify products or quantities on fulfilled Invoice ${existing.invoiceNumber}. Please reverse fulfillment first to return stock to inventory.`,
          },
          { status: 400 }
        );
      }
    }

    // Recalculate
    const calc = calculateInvoiceTotals(items, discountType, discountValue);

    const updated = await prisma.$transaction(async (tx) => {
      // Delete old items
      await tx.invoiceItem.deleteMany({
        where: { invoiceId: id },
      });

      // Update invoice and re-create items
      const inv = await tx.invoice.update({
        where: { id },
        data: {
          clientId,
          invoiceNumber: (invoiceNumber || existing.invoiceNumber).trim(),
          poNumber: poNumber !== undefined ? (poNumber?.trim() || null) : existing.poNumber,
          invoiceDate: invoiceDate ? new Date(invoiceDate) : existing.invoiceDate,
          dueDate: dueDate ? new Date(dueDate) : existing.dueDate,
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
          salesReturns: {
            where: { status: { not: "Cancelled" } },
            include: { items: true },
          },
          creditNotes: {
            where: { status: { not: "Void" } },
            select: { id: true, total: true, refundedAmount: true, status: true },
          },
        },
      });
      return inv;
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    console.error("PUT /api/invoices error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to update invoice." },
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
        { success: false, error: "Invoice ID is required." },
        { status: 400 }
      );
    }

    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!invoice) {
      return NextResponse.json(
        { success: false, error: "Invoice not found." },
        { status: 404 }
      );
    }

    // Action 1: Update status
    if (action === "status") {
      if (!status) {
        return NextResponse.json(
          { success: false, error: "New status is required." },
          { status: 400 }
        );
      }
      const updated = await prisma.invoice.update({
        where: { id },
        data: { status },
        include: { client: true, items: true },
      });
      return NextResponse.json({ success: true, data: updated });
    }

    // Action 2: Duplicate invoice
    if (action === "duplicate") {
      const nextNumber = await generateNextInvoiceNumber("A");
      const duplicated = await prisma.invoice.create({
        data: {
          businessId: invoice.businessId,
          clientId: invoice.clientId,
          invoiceNumber: nextNumber,
          poNumber: invoice.poNumber ? `${invoice.poNumber}-COPY` : null,
          invoiceDate: new Date(),
          dueDate: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
          status: "Draft",
          subtotal: invoice.subtotal,
          discountType: invoice.discountType,
          discountValue: invoice.discountValue,
          discountTotal: invoice.discountTotal,
          taxTotal: invoice.taxTotal,
          total: invoice.total,
          currency: invoice.currency,
          notes: invoice.notes,
          terms: invoice.terms,
          items: {
            create: invoice.items.map((it) => ({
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
          salesReturns: {
            where: { status: { not: "Cancelled" } },
            include: { items: true },
          },
          creditNotes: {
            where: { status: { not: "Void" } },
            select: { id: true, total: true, refundedAmount: true, status: true },
          },
        },
      });
      return NextResponse.json({ success: true, data: duplicated }, { status: 201 });
    }

    return NextResponse.json(
      { success: false, error: "Invalid PATCH action." },
      { status: 400 }
    );
  } catch (error: any) {
    console.error("PATCH /api/invoices error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to modify invoice." },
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
        { success: false, error: "Invoice ID is required." },
        { status: 400 }
      );
    }

    const existing = await prisma.invoice.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Invoice not found." },
        { status: 404 }
      );
    }

    const fulfillmentInfo = await getInvoiceFulfillmentInfo(id);
    if (fulfillmentInfo && (fulfillmentInfo.movements.length > 0 || fulfillmentInfo.fulfillmentStatus === "FULFILLED")) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete Invoice ${existing.invoiceNumber}. Active or historical inventory fulfillment/reversal audit movements are linked to this document. Invoices with inventory history cannot be deleted to preserve audit integrity.`,
        },
        { status: 400 }
      );
    }

    const hasReturns = await prisma.salesReturn.findFirst({
      where: { invoiceId: id },
    });
    if (hasReturns) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete Invoice ${existing.invoiceNumber}. It is linked to Sales Return ${hasReturns.returnNumber}.`,
        },
        { status: 400 }
      );
    }

    const hasCreditNotes = await prisma.creditNote.findFirst({
      where: { invoiceId: id },
    });
    if (hasCreditNotes) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete Invoice ${existing.invoiceNumber}. It is linked to Credit Note ${hasCreditNotes.creditNoteNumber}.`,
        },
        { status: 400 }
      );
    }

    const hasPayments = await prisma.paymentReceipt.findFirst({
      where: { invoiceId: id },
    });
    if (hasPayments) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete Invoice ${existing.invoiceNumber}. Payment receipts have been recorded for this invoice.`,
        },
        { status: 400 }
      );
    }

    await prisma.invoice.delete({ where: { id } });

    return NextResponse.json({
      success: true,
      message: `Invoice ${existing.invoiceNumber} deleted successfully.`,
    });
  } catch (error: any) {
    console.error("DELETE /api/invoices error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to delete invoice." },
      { status: 500 }
    );
  }
}
