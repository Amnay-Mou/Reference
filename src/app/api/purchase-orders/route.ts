import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  generateNextPurchaseOrderNumber,
  calculatePurchaseOrderTotals,
  getPurchaseOrderReceivingEligibility,
  linkExpenseToPurchaseOrder,
} from "@/lib/purchasing";
import { validateQuantityForUnit } from "@/lib/invoice-utils";
import { roundStock } from "@/lib/fulfillment";
import { requireApiAuth } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const action = searchParams.get("action");
    const status = searchParams.get("status");
    const vendorId = searchParams.get("vendorId");
    const query = searchParams.get("q")?.trim();

    // 1. Next available PO number
    if (action === "next-number") {
      const nextNumber = await generateNextPurchaseOrderNumber();
      return NextResponse.json({ success: true, nextNumber });
    }

    // 2. Receiving eligibility
    if (action === "eligibility" || action === "receiving-eligibility") {
      if (!id) {
        return NextResponse.json({ success: false, error: "Missing purchase order ID." }, { status: 400 });
      }
      const eligibility = await getPurchaseOrderReceivingEligibility(id);
      if (!eligibility) {
        return NextResponse.json({ success: false, error: "Purchase Order not found." }, { status: 404 });
      }
      return NextResponse.json({ success: true, eligibility });
    }

    // 3. Single Purchase Order by ID
    if (id) {
      const purchaseOrder = await prisma.purchaseOrder.findUnique({
        where: { id },
        include: {
          vendor: true,
          items: {
            include: {
              product: true,
            },
          },
          goodsReceivingNotes: {
            include: {
              items: {
                include: {
                  product: true,
                },
              },
            },
            orderBy: { receiptDate: "desc" },
          },
          expenses: {
            orderBy: { expenseDate: "desc" },
          },
          business: true,
        },
      });

      if (!purchaseOrder) {
        return NextResponse.json({ success: false, error: "Purchase Order not found." }, { status: 404 });
      }

      return NextResponse.json({ success: true, purchaseOrder });
    }

    // 4. List Purchase Orders with filters
    const business = await prisma.business.findFirst();
    const where: any = {};
    if (business) {
      where.businessId = business.id;
    }
    if (status && status !== "ALL") {
      where.status = status;
    }
    if (vendorId) {
      where.vendorId = vendorId;
    }
    if (query) {
      where.OR = [
        { orderNumber: { contains: query } },
        { supplierReference: { contains: query } },
        { vendor: { name: { contains: query } } },
      ];
    }

    const purchaseOrders = await prisma.purchaseOrder.findMany({
      where,
      include: {
        vendor: true,
        items: true,
        goodsReceivingNotes: true,
        expenses: true,
      },
      orderBy: { orderDate: "desc" },
    });

    return NextResponse.json({ success: true, purchaseOrders });
  } catch (err: any) {
    console.error("GET /api/purchase-orders error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const {
      vendorId,
      orderNumber,
      supplierReference,
      orderDate,
      expectedDeliveryDate,
      deliveryAddress,
      status = "Draft",
      discountType = "PERCENT",
      discountValue = 0,
      currency,
      notes,
      terms,
      items,
    } = body;

    // Validation
    if (!vendorId) {
      return NextResponse.json({ success: false, error: "Vendor / Supplier is required." }, { status: 400 });
    }

    const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
      return NextResponse.json({ success: false, error: "Selected vendor not found." }, { status: 404 });
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ success: false, error: "At least one line item is required." }, { status: 400 });
    }

    // Validate each item
    for (const item of items) {
      const qty = Number(item.quantity);
      if (isNaN(qty) || qty <= 0) {
        return NextResponse.json(
          { success: false, error: `Invalid quantity for item "${item.description || "Line Item"}". Must be > 0.` },
          { status: 400 }
        );
      }

      const unitVal = validateQuantityForUnit(qty, item.unit);
      if (!unitVal.valid) {
        return NextResponse.json(
          { success: false, error: unitVal.error },
          { status: 400 }
        );
      }

      if (item.productId) {
        const productExists = await prisma.product.findUnique({
          where: { id: item.productId },
        });
        if (!productExists) {
          return NextResponse.json(
            { success: false, error: `Referenced catalog product not found for item "${item.description}".` },
            { status: 400 }
          );
        }
      }
    }

    const business = await prisma.business.findFirst();
    const targetBusinessId = business?.id || vendor.businessId;
    if (!targetBusinessId) {
      return NextResponse.json({ success: false, error: "Business profile not found." }, { status: 400 });
    }
    const finalOrderNumber = orderNumber || (await generateNextPurchaseOrderNumber());

    // Ensure orderNumber is unique
    const existingPo = await prisma.purchaseOrder.findFirst({
      where: { orderNumber: finalOrderNumber },
    });
    if (existingPo) {
      return NextResponse.json(
        { success: false, error: `Purchase Order number '${finalOrderNumber}' already exists.` },
        { status: 400 }
      );
    }

    // Calculate totals
    const calc = calculatePurchaseOrderTotals(items, discountType, Number(discountValue) || 0);

    const purchaseOrder = await prisma.$transaction(async (tx) => {
      const created = await tx.purchaseOrder.create({
        data: {
          businessId: targetBusinessId,
          vendorId,
          orderNumber: finalOrderNumber,
          supplierReference: supplierReference || null,
          orderDate: orderDate ? new Date(orderDate) : new Date(),
          expectedDeliveryDate: expectedDeliveryDate ? new Date(expectedDeliveryDate) : null,
          deliveryAddress: deliveryAddress || null,
          status: status === "Issued" ? "Issued" : "Draft",
          subtotal: calc.subtotal,
          discountType,
          discountValue: Number(discountValue) || 0,
          discountTotal: calc.discountTotal,
          taxTotal: calc.taxTotal,
          total: calc.total,
          currency: currency || vendor.currency || business?.currency || "MAD",
          notes: notes || null,
          terms: terms || business?.defaultTerms || null,
        },
      });

      for (const item of calc.items) {
        await tx.purchaseOrderItem.create({
          data: {
            purchaseOrderId: created.id,
            productId: item.productId || null,
            description: item.description,
            quantity: item.quantity,
            receivedQuantity: 0,
            unit: item.unit,
            unitPrice: item.unitPrice,
            taxRate: item.taxRate,
            discount: item.discount,
            amount: item.amount,
          },
        });
      }

      return await tx.purchaseOrder.findUnique({
        where: { id: created.id },
        include: {
          vendor: true,
          items: {
            include: {
              product: true,
            },
          },
        },
      });
    });

    return NextResponse.json({ success: true, purchaseOrder });
  } catch (err: any) {
    console.error("POST /api/purchase-orders error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { id, vendorId, supplierReference, orderDate, expectedDeliveryDate, deliveryAddress, discountType, discountValue, notes, terms, items, currency } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: "Purchase Order ID is required." }, { status: 400 });
    }

    const existingPo = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: { items: true, goodsReceivingNotes: true },
    });

    if (!existingPo) {
      return NextResponse.json({ success: false, error: "Purchase Order not found." }, { status: 404 });
    }

    // Lock currency for non-draft orders
    if (existingPo.status !== "Draft" && currency && currency !== existingPo.currency) {
      return NextResponse.json(
        { success: false, error: `Cannot change currency for Purchase Order in status '${existingPo.status}'. Currency is locked upon issuance.` },
        { status: 400 }
      );
    }

    // If order is not Draft and has GRNs, item changes are restricted
    const hasGRNs = existingPo.goodsReceivingNotes && existingPo.goodsReceivingNotes.length > 0;

    if (hasGRNs && items) {
      return NextResponse.json(
        { success: false, error: "Cannot modify line items for a Purchase Order that has Goods Receiving Notes." },
        { status: 400 }
      );
    }

    if (items && Array.isArray(items) && items.length > 0) {
      // Validate items
      for (const item of items) {
        const qty = Number(item.quantity);
        if (isNaN(qty) || qty <= 0) {
          return NextResponse.json(
            { success: false, error: `Invalid quantity for item "${item.description}". Must be > 0.` },
            { status: 400 }
          );
        }
        const unitVal = validateQuantityForUnit(qty, item.unit);
        if (!unitVal.valid) {
          return NextResponse.json({ success: false, error: unitVal.error }, { status: 400 });
        }

        if (item.productId) {
          const productExists = await prisma.product.findUnique({
            where: { id: item.productId },
          });
          if (!productExists) {
            return NextResponse.json(
              { success: false, error: `Referenced catalog product not found for item "${item.description}".` },
              { status: 400 }
            );
          }
        }
      }

      const discType = discountType || existingPo.discountType;
      const discVal = discountValue !== undefined ? Number(discountValue) : existingPo.discountValue;
      const calc = calculatePurchaseOrderTotals(items, discType, discVal);

      const updated = await prisma.$transaction(async (tx) => {
        // Remove existing items and replace
        await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: id } });

        for (const item of calc.items) {
          await tx.purchaseOrderItem.create({
            data: {
              purchaseOrderId: id,
              productId: item.productId || null,
              description: item.description,
              quantity: item.quantity,
              receivedQuantity: 0,
              unit: item.unit,
              unitPrice: item.unitPrice,
              taxRate: item.taxRate,
              discount: item.discount,
              amount: item.amount,
            },
          });
        }

        return await tx.purchaseOrder.update({
          where: { id },
          data: {
            vendorId: vendorId || existingPo.vendorId,
            supplierReference: supplierReference !== undefined ? supplierReference : existingPo.supplierReference,
            orderDate: orderDate ? new Date(orderDate) : existingPo.orderDate,
            expectedDeliveryDate: expectedDeliveryDate !== undefined ? (expectedDeliveryDate ? new Date(expectedDeliveryDate) : null) : existingPo.expectedDeliveryDate,
            deliveryAddress: deliveryAddress !== undefined ? deliveryAddress : existingPo.deliveryAddress,
            subtotal: calc.subtotal,
            discountType: discType,
            discountValue: discVal,
            discountTotal: calc.discountTotal,
            taxTotal: calc.taxTotal,
            total: calc.total,
            currency: (existingPo.status === "Draft" && currency) ? currency : existingPo.currency,
            notes: notes !== undefined ? notes : existingPo.notes,
            terms: terms !== undefined ? terms : existingPo.terms,
          },
          include: { vendor: true, items: true },
        });
      });

      return NextResponse.json({ success: true, purchaseOrder: updated });
    }

    // Only updating headers / notes
    const updated = await prisma.purchaseOrder.update({
      where: { id },
      data: {
        vendorId: vendorId || existingPo.vendorId,
        supplierReference: supplierReference !== undefined ? supplierReference : existingPo.supplierReference,
        orderDate: orderDate ? new Date(orderDate) : existingPo.orderDate,
        expectedDeliveryDate: expectedDeliveryDate !== undefined ? (expectedDeliveryDate ? new Date(expectedDeliveryDate) : null) : existingPo.expectedDeliveryDate,
        deliveryAddress: deliveryAddress !== undefined ? deliveryAddress : existingPo.deliveryAddress,
        currency: (existingPo.status === "Draft" && currency) ? currency : existingPo.currency,
        notes: notes !== undefined ? notes : existingPo.notes,
        terms: terms !== undefined ? terms : existingPo.terms,
      },
      include: { vendor: true, items: true },
    });

    return NextResponse.json({ success: true, purchaseOrder: updated });
  } catch (err: any) {
    console.error("PUT /api/purchase-orders error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { id, action, expenseId } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: "Purchase Order ID is required." }, { status: 400 });
    }

    const po = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: { items: true, goodsReceivingNotes: true },
    });

    if (!po) {
      return NextResponse.json({ success: false, error: "Purchase Order not found." }, { status: 404 });
    }

    if (action === "issue") {
      if (po.status !== "Draft") {
        return NextResponse.json(
          { success: false, error: `Only Draft orders can be issued. Current status: ${po.status}` },
          { status: 400 }
        );
      }

      const updated = await prisma.purchaseOrder.update({
        where: { id },
        data: { status: "Issued" },
      });

      return NextResponse.json({ success: true, purchaseOrder: updated });
    }

    if (action === "cancel") {
      // Check if goods have been received
      const totalReceived = po.items.reduce((acc, item) => acc + Number(item.receivedQuantity || 0), 0);
      if (totalReceived > 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Cannot cancel a Purchase Order that has received goods. Reverse goods receipts first.",
          },
          { status: 400 }
        );
      }

      const updated = await prisma.purchaseOrder.update({
        where: { id },
        data: { status: "Cancelled" },
      });

      return NextResponse.json({ success: true, purchaseOrder: updated });
    }

    if (action === "link-bill" || action === "link-expense") {
      if (!expenseId) {
        return NextResponse.json({ success: false, error: "Missing expenseId to link." }, { status: 400 });
      }

      try {
        const updatedExpense = await linkExpenseToPurchaseOrder(expenseId, id);
        return NextResponse.json({ success: true, expense: updatedExpense });
      } catch (linkErr: any) {
        return NextResponse.json({ success: false, error: linkErr.message }, { status: 400 });
      }
    }

    return NextResponse.json({ success: false, error: `Unsupported action '${action}'.` }, { status: 400 });
  } catch (err: any) {
    console.error("PATCH /api/purchase-orders error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, error: "Purchase Order ID is required." }, { status: 400 });
    }

    const po = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: { goodsReceivingNotes: true },
    });

    if (!po) {
      return NextResponse.json({ success: false, error: "Purchase Order not found." }, { status: 404 });
    }

    if (po.status !== "Draft") {
      return NextResponse.json(
        { success: false, error: `Only Draft purchase orders can be deleted. Status is '${po.status}'.` },
        { status: 400 }
      );
    }

    if (po.goodsReceivingNotes && po.goodsReceivingNotes.length > 0) {
      return NextResponse.json(
        { success: false, error: "Cannot delete purchase order with existing Goods Receiving Notes." },
        { status: 400 }
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: id } });
      await tx.purchaseOrder.delete({ where: { id } });
    });

    return NextResponse.json({ success: true, message: "Purchase Order deleted." });
  } catch (err: any) {
    console.error("DELETE /api/purchase-orders error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
