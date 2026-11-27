import { prisma } from "@/lib/prisma";
import { validateQuantityForUnit, round2 } from "@/lib/invoice-utils";
import { roundStock } from "@/lib/fulfillment";
import {
  getOrCreateDefaultWarehouse,
  validateProductWarehouseConsistency,
} from "@/lib/warehouse";
import {
  processGrnItemTracking,
  reverseGrnTracking,
} from "@/lib/tracking";

export interface PurchaseOrderItemInput {
  productId?: string | null;
  description: string;
  quantity: number;
  unit?: string;
  unitPrice: number;
  taxRate?: number;
  discount?: number;
}

export interface CreatePurchaseOrderInput {
  businessId?: string;
  vendorId: string;
  orderNumber?: string;
  supplierReference?: string | null;
  orderDate?: string | Date;
  expectedDeliveryDate?: string | Date | null;
  deliveryAddress?: string | null;
  status?: "Draft" | "Issued";
  discountType?: "PERCENT" | "FLAT";
  discountValue?: number;
  currency?: string;
  notes?: string | null;
  terms?: string | null;
  items: PurchaseOrderItemInput[];
}

export interface GoodsReceivingItemInput {
  purchaseOrderItemId: string;
  quantityReceived: number;
  condition?: "Good" | "Damaged" | "Defective";
  notes?: string | null;
  batch?: {
    lotNumber: string;
    manufactureDate?: Date | string | null;
    expirationDate?: Date | string | null;
    supplierReference?: string | null;
    notes?: string | null;
  };
  serials?: string[];
}

export interface ConfirmGoodsReceiptInput {
  purchaseOrderId: string;
  warehouseId?: string | null;
  grnNumber?: string;
  receiptDate?: string | Date;
  deliveryReference?: string | null;
  notes?: string | null;
  items: GoodsReceivingItemInput[];
}

/**
 * Generate next unique Purchase Order number (e.g. PUR-00001).
 * Uses 'PUR-' namespace to prevent collision with Payout Receipts ('PO-').
 */
export async function generateNextPurchaseOrderNumber(
  prefix: string = "PUR-",
  db: any = prisma
): Promise<string> {
  const latestOrders = await db.purchaseOrder.findMany({
    where: {
      orderNumber: {
        startsWith: prefix,
      },
    },
    select: { orderNumber: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  let maxNum = 0;
  for (const po of latestOrders) {
    if (!po.orderNumber) continue;
    const digits = po.orderNumber.slice(prefix.length);
    const parsed = parseInt(digits, 10);
    if (!isNaN(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }

  const nextNum = maxNum + 1;
  const padded = String(nextNum).padStart(5, "0");
  return `${prefix}${padded}`;
}

/**
 * Generate next unique Goods Receiving Note number (e.g. GRN-00001).
 */
export async function generateNextGRNNumber(
  prefix: string = "GRN-",
  db: any = prisma
): Promise<string> {
  const latestNotes = await db.goodsReceivingNote.findMany({
    where: {
      grnNumber: {
        startsWith: prefix,
      },
    },
    select: { grnNumber: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  let maxNum = 0;
  for (const grn of latestNotes) {
    if (!grn.grnNumber) continue;
    const digits = grn.grnNumber.slice(prefix.length);
    const parsed = parseInt(digits, 10);
    if (!isNaN(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }

  const nextNum = maxNum + 1;
  const padded = String(nextNum).padStart(5, "0");
  return `${prefix}${padded}`;
}

/**
 * Decimal-safe financial calculations for purchase order line items and overall totals.
 */
export function calculatePurchaseOrderTotals(
  items: Array<{
    quantity: number;
    unitPrice: number;
    taxRate?: number;
    discount?: number;
    unit?: string;
    description?: string;
    productId?: string | null;
  }>,
  discountType: "PERCENT" | "FLAT" = "PERCENT",
  discountValue: number = 0
) {
  let subtotal = 0;
  let itemDiscountTotal = 0;
  let taxTotal = 0;

  const calculatedItems = items.map((item) => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const rate = Math.max(0, Number(item.unitPrice) || 0);
    const discPct = Math.min(100, Math.max(0, Number(item.discount) || 0));
    const taxRate = Math.max(0, Number(item.taxRate) || 0);

    const lineGross = round2(qty * rate);
    const lineDiscount = round2(lineGross * (discPct / 100));
    const lineNet = round2(lineGross - lineDiscount);
    const lineTax = round2(lineNet * (taxRate / 100));
    const lineTotal = round2(lineNet + lineTax);

    subtotal = round2(subtotal + lineGross);
    itemDiscountTotal = round2(itemDiscountTotal + lineDiscount);
    taxTotal = round2(taxTotal + lineTax);

    return {
      productId: item.productId || null,
      description: item.description || "",
      unit: item.unit || "Pcs",
      quantity: qty,
      unitPrice: rate,
      discount: discPct,
      taxRate: taxRate,
      amount: lineTotal,
      netAmount: lineNet,
      taxAmount: lineTax,
      lineDiscount: lineDiscount,
    };
  });

  const remainingAfterLineDiscounts = Math.max(0, subtotal - itemDiscountTotal);
  let docDiscount = 0;
  if (discountType === "PERCENT") {
    const pct = Math.min(100, Math.max(0, Number(discountValue) || 0));
    docDiscount = round2(remainingAfterLineDiscounts * (pct / 100));
  } else {
    docDiscount = round2(Math.min(remainingAfterLineDiscounts, Math.max(0, Number(discountValue) || 0)));
  }

  const totalDiscount = round2(itemDiscountTotal + docDiscount);
  const total = round2(Math.max(0, subtotal - totalDiscount) + taxTotal);

  return {
    items: calculatedItems,
    subtotal,
    itemDiscountTotal,
    documentDiscount: docDiscount,
    discountTotal: totalDiscount,
    taxTotal,
    total,
  };
}

/**
 * Returns detailed receiving eligibility for a Purchase Order,
 * including remaining receivable quantities for each item, existing GRNs,
 * and linked supplier expenses/bills.
 */
export async function getPurchaseOrderReceivingEligibility(
  purchaseOrderId: string,
  db: any = prisma
) {
  const po = await db.purchaseOrder.findUnique({
    where: { id: purchaseOrderId },
    include: {
      vendor: true,
      items: {
        include: {
          product: true,
        },
      },
      goodsReceivingNotes: {
        include: {
          items: true,
        },
        orderBy: { receiptDate: "desc" },
      },
      expenses: {
        orderBy: { expenseDate: "desc" },
      },
    },
  });

  if (!po) {
    return null;
  }

  let totalOrdered = 0;
  let totalReceived = 0;
  let totalRemaining = 0;

  const itemDetails = po.items.map((item: any) => {
    const qtyOrdered = Number(item.quantity) || 0;
    const qtyReceived = Number(item.receivedQuantity) || 0;
    const qtyRemaining = Math.max(0, roundStock(qtyOrdered - qtyReceived));
    const isFullyReceived = qtyRemaining <= 1e-6;
    const isTrackable = Boolean(item.productId);

    totalOrdered = roundStock(totalOrdered + qtyOrdered);
    totalReceived = roundStock(totalReceived + qtyReceived);
    totalRemaining = roundStock(totalRemaining + qtyRemaining);

    return {
      id: item.id,
      productId: item.productId,
      description: item.description,
      unit: item.unit,
      unitPrice: Number(item.unitPrice),
      taxRate: Number(item.taxRate),
      discount: Number(item.discount),
      amount: Number(item.amount),
      quantityOrdered: qtyOrdered,
      receivedQuantity: qtyReceived,
      quantityRemaining: qtyRemaining,
      isFullyReceived,
      isTrackable,
      productName: item.product?.name || item.description,
      currentStock: item.product ? Number(item.product.stockQuantity) : null,
      trackingMode: item.product?.trackingMode || "NONE",
      trackingAllocated: item.product?.trackingAllocated || false,
    };
  });

  const canReceive =
    (po.status === "Issued" || po.status === "Partially Received") &&
    totalRemaining > 0;

  let reasonNotReceivable: string | undefined;
  if (po.status === "Draft") {
    reasonNotReceivable = "Purchase Order is still a Draft. Please issue the order before receiving goods.";
  } else if (po.status === "Cancelled") {
    reasonNotReceivable = "Purchase Order has been cancelled. No goods can be received.";
  } else if (po.status === "Fully Received" || totalRemaining <= 0) {
    reasonNotReceivable = "All items in this Purchase Order have already been fully received.";
  }

  // Calculate billed amounts from linked expenses
  const billedAmount = po.expenses.reduce(
    (acc: number, exp: any) => round2(acc + (Number(exp.totalAmount) || Number(exp.amount) || 0)),
    0
  );
  const unbilledBalance = round2(Math.max(0, Number(po.total) - billedAmount));

  return {
    purchaseOrder: po,
    items: itemDetails,
    totalOrdered,
    totalReceived,
    totalRemaining,
    canReceive,
    reasonNotReceivable,
    grns: po.goodsReceivingNotes,
    expenses: po.expenses,
    billedAmount,
    unbilledBalance,
  };
}

/**
 * Creates and confirms a Goods Receiving Note (GRN) atomically:
 * 1. Validates receiving quantities against unit rules and remaining PO quantities.
 * 2. Creates the GoodsReceivingNote and GoodsReceivingNoteItem records.
 * 3. Updates Product.stockQuantity and generates StockMovement ("IN") for trackable products.
 * 4. Updates PurchaseOrderItem.receivedQuantity.
 * 5. Updates PurchaseOrder.status ("Partially Received" or "Fully Received").
 */
export async function confirmGoodsReceipt(
  input: ConfirmGoodsReceiptInput,
  db: any = prisma
) {
  const { purchaseOrderId, grnNumber, receiptDate, deliveryReference, notes, items } = input;

  if (!items || items.length === 0) {
    throw new Error("Cannot confirm goods receipt without line items.");
  }

  return await db.$transaction(async (tx: any) => {
    // 1. Fetch Purchase Order with items and products
    const po = await tx.purchaseOrder.findUnique({
      where: { id: purchaseOrderId },
      include: {
        items: {
          include: {
            product: true,
          },
        },
      },
    });

    if (!po) {
      throw new Error(`Purchase Order with ID ${purchaseOrderId} not found.`);
    }

    if (po.status !== "Issued" && po.status !== "Partially Received") {
      throw new Error(
        `Cannot receive goods for Purchase Order in status '${po.status}'. Order must be Issued or Partially Received.`
      );
    }

    // Resolve destination warehouse
    let destinationWarehouse: any = null;
    if (input.warehouseId) {
      destinationWarehouse = await tx.warehouse.findUnique({
        where: { id: input.warehouseId },
      });
      if (!destinationWarehouse || destinationWarehouse.businessId !== po.businessId) {
        throw new Error("Specified destination warehouse not found.");
      }
      if (destinationWarehouse.status !== "Active") {
        throw new Error(`Cannot receive goods into inactive warehouse "${destinationWarehouse.name}".`);
      }
    } else {
      destinationWarehouse = await getOrCreateDefaultWarehouse(po.businessId, tx);
      if (destinationWarehouse.status !== "Active") {
        throw new Error(`Default warehouse "${destinationWarehouse.name}" is currently inactive.`);
      }
    }

    // 2. Validate items
    const poItemMap = new Map<string, any>();
    for (const poi of po.items) {
      poItemMap.set(poi.id, poi);
    }

    const itemsToProcess: Array<{
      poItem: any;
      qtyToReceive: number;
      condition: "Good" | "Damaged" | "Defective";
      notes?: string | null;
      batch?: any;
      serials?: string[];
    }> = [];

    let totalReceiving = 0;

    for (const itemInput of items) {
      const poItem = poItemMap.get(itemInput.purchaseOrderItemId);
      if (!poItem) {
        throw new Error(
          `Line item ${itemInput.purchaseOrderItemId} does not belong to Purchase Order ${po.orderNumber}.`
        );
      }

      const qty = Number(itemInput.quantityReceived);
      if (isNaN(qty) || qty <= 0) {
        continue; // Skip zero or invalid quantities
      }

      // Unit-aware quantity validation
      const unitValidation = validateQuantityForUnit(qty, poItem.unit);
      if (!unitValidation.valid) {
        throw new Error(
          `Invalid quantity ${qty} for item "${poItem.description}": ${unitValidation.error}`
        );
      }

      // Over-receiving validation
      const ordered = Number(poItem.quantity) || 0;
      const alreadyReceived = Number(poItem.receivedQuantity) || 0;
      const remaining = Math.max(0, roundStock(ordered - alreadyReceived));

      if (qty > remaining + 1e-6) {
        throw new Error(
          `Cannot receive ${qty} ${poItem.unit || ""} for "${poItem.description}". Remaining receivable quantity is ${remaining}.`
        );
      }

      itemsToProcess.push({
        poItem,
        qtyToReceive: roundStock(qty),
        condition: itemInput.condition || "Good",
        notes: itemInput.notes || null,
        batch: itemInput.batch,
        serials: itemInput.serials,
      });

      totalReceiving = roundStock(totalReceiving + qty);
    }

    if (itemsToProcess.length === 0 || totalReceiving <= 0) {
      throw new Error("No valid receiving quantities were specified.");
    }

    // 3. Generate or use GRN Number
    const finalGrnNumber = grnNumber || (await generateNextGRNNumber("GRN-", tx));

    // Check GRN number uniqueness
    const existingGrn = await tx.goodsReceivingNote.findFirst({
      where: { grnNumber: finalGrnNumber },
    });
    if (existingGrn) {
      throw new Error(`Goods Receiving Note number ${finalGrnNumber} already exists.`);
    }

    // 4. Create GoodsReceivingNote record
    const createdGrn = await tx.goodsReceivingNote.create({
      data: {
        grnNumber: finalGrnNumber,
        businessId: po.businessId,
        purchaseOrderId: po.id,
        vendorId: po.vendorId,
        warehouseId: destinationWarehouse.id,
        receiptDate: receiptDate ? new Date(receiptDate) : new Date(),
        deliveryReference: deliveryReference || null,
        status: "Confirmed",
        notes: notes || null,
      },
    });

    const stockMovementsCreated: any[] = [];

    // 5. Process each item: Create GRN Item, increment PO item receivedQty, and update Product stock
    for (const { poItem, qtyToReceive, condition, notes: itemNote, batch, serials } of itemsToProcess) {
      // Create GRN item
      await tx.goodsReceivingNoteItem.create({
        data: {
          goodsReceivingNoteId: createdGrn.id,
          purchaseOrderItemId: poItem.id,
          productId: poItem.productId || null,
          description: poItem.description,
          quantityOrdered: Number(poItem.quantity),
          quantityReceived: qtyToReceive,
          unit: poItem.unit,
          condition: condition,
          notes: itemNote,
        },
      });

      // Update PO Item receivedQuantity
      const newReceivedQty = roundStock(Number(poItem.receivedQuantity) + qtyToReceive);
      await tx.purchaseOrderItem.update({
        where: { id: poItem.id },
        data: {
          receivedQuantity: newReceivedQty,
        },
      });

      // Update Product Stock and create StockMovement if trackable product
      if (poItem.productId) {
        const product = await tx.product.findUnique({
          where: { id: poItem.productId },
        });

        if (product) {
          // If product has no warehouse records at all, provision opening balance in default warehouse (untracked legacy only)
          const existingWhStocks = await tx.warehouseStock.findMany({ where: { productId: product.id } });
          const isTracked = product.trackingMode && product.trackingMode !== "NONE";
          if (existingWhStocks.length === 0 && Number(product.stockQuantity) > 0 && !isTracked) {
            const defWh = await getOrCreateDefaultWarehouse(po.businessId, tx);
            await tx.warehouseStock.create({
              data: {
                warehouseId: defWh.id,
                productId: product.id,
                quantity: Number(product.stockQuantity),
              },
            });
          }

          // Pre-flight consistency validation
          await validateProductWarehouseConsistency(product.id, po.businessId, tx);

          // Only increment saleable inventory if items are in Good condition
          if (condition === "Good") {
            const currentStock = Number(product.stockQuantity) || 0;
            const updatedStock = roundStock(currentStock + qtyToReceive);

            await tx.product.update({
              where: { id: product.id },
              data: {
                stockQuantity: updatedStock,
              },
            });

            // Increment/upsert destination warehouse stock
            await tx.warehouseStock.upsert({
              where: {
                warehouseId_productId: {
                  warehouseId: destinationWarehouse.id,
                  productId: product.id,
                },
              },
              update: {
                quantity: { increment: qtyToReceive },
              },
              create: {
                warehouseId: destinationWarehouse.id,
                productId: product.id,
                quantity: qtyToReceive,
              },
            });

            const movement = await tx.stockMovement.create({
              data: {
                productId: product.id,
                warehouseId: destinationWarehouse.id,
                type: "IN",
                quantity: qtyToReceive,
                previousStock: currentStock,
                newStock: updatedStock,
                reference: createdGrn.grnNumber,
                reason: `Goods receipt from PO ${po.orderNumber} (${condition}) [${destinationWarehouse.name}]`,
              },
            });

            stockMovementsCreated.push(movement);

            // Process Batch & Serial Tracking
            await processGrnItemTracking(
              {
                businessId: po.businessId,
                productId: product.id,
                warehouseId: destinationWarehouse.id,
                quantity: qtyToReceive,
                condition: condition as any,
                grnNumber: createdGrn.grnNumber,
                stockMovementId: movement.id,
                batch,
                serials,
              },
              tx
            );
          } else {
            // Damaged/Defective goods are recorded on the GRN item but do not inflate saleable stock
            await processGrnItemTracking(
              {
                businessId: po.businessId,
                productId: product.id,
                warehouseId: destinationWarehouse.id,
                quantity: qtyToReceive,
                condition: condition as any,
                grnNumber: createdGrn.grnNumber,
                batch,
                serials,
              },
              tx
            );
          }
        }
      }
    }

    // 6. Recalculate Purchase Order overall status
    const allPoItems = await tx.purchaseOrderItem.findMany({
      where: { purchaseOrderId: po.id },
    });

    let allItemsFullyReceived = true;
    let anyItemReceived = false;

    for (const item of allPoItems) {
      const ord = Number(item.quantity) || 0;
      const rec = Number(item.receivedQuantity) || 0;
      if (rec > 0) anyItemReceived = true;
      if (rec < ord - 1e-6) {
        allItemsFullyReceived = false;
      }
    }

    const nextStatus = allItemsFullyReceived
      ? "Fully Received"
      : anyItemReceived
      ? "Partially Received"
      : po.status;

    const updatedPo = await tx.purchaseOrder.update({
      where: { id: po.id },
      data: {
        status: nextStatus,
      },
    });

    return {
      grn: createdGrn,
      purchaseOrder: updatedPo,
      itemsReceivedCount: itemsToProcess.length,
      totalQuantityReceived: totalReceiving,
      stockMovements: stockMovementsCreated,
    };
  });
}

/**
 * Reverses or cancels a Confirmed Goods Receiving Note:
 * 1. Verifies current stock allows reversing without negative inventory.
 * 2. Creates compensating StockMovement ("OUT").
 * 3. Decrements Product.stockQuantity.
 * 4. Decrements PurchaseOrderItem.receivedQuantity.
 * 5. Updates GRN status to "Cancelled".
 * 6. Recalculates PurchaseOrder status.
 */
export async function cancelOrReverseGoodsReceipt(
  grnId: string,
  reason: string = "Goods receipt cancelled/reversed",
  db: any = prisma
) {
  return await db.$transaction(async (tx: any) => {
    const grn = await tx.goodsReceivingNote.findUnique({
      where: { id: grnId },
      include: {
        items: true,
        purchaseOrder: {
          include: {
            items: true,
          },
        },
      },
    });

    if (!grn) {
      throw new Error(`Goods Receiving Note with ID ${grnId} not found.`);
    }

    if (grn.status !== "Confirmed") {
      throw new Error(`Cannot cancel GRN with status '${grn.status}'. Only Confirmed GRNs can be cancelled.`);
    }

    // Determine target warehouse to reverse from
    let targetWarehouseId = (grn as any).warehouseId;
    if (!targetWarehouseId) {
      const defWh = await getOrCreateDefaultWarehouse(grn.businessId, tx);
      targetWarehouseId = defWh.id;
    }
    const targetWh = await tx.warehouse.findUnique({
      where: { id: targetWarehouseId },
    });

    // Check stock availability for all trackable items
    for (const item of grn.items) {
      if (item.productId && item.condition === "Good") {
        const product = await tx.product.findUnique({
          where: { id: item.productId },
        });

        if (!product) continue;
        const availableGlobal = Number(product.stockQuantity) || 0;
        const toDeduct = Number(item.quantityReceived) || 0;

        if (availableGlobal < toDeduct - 1e-6) {
          throw new Error(
            `Cannot reverse GRN: Reversing ${toDeduct} ${item.unit || ""} of "${product.name}" would result in negative stock (Current stock: ${availableGlobal}).`
          );
        }

        // Check target warehouse stock availability
        const whStock = await tx.warehouseStock.findUnique({
          where: {
            warehouseId_productId: {
              warehouseId: targetWarehouseId,
              productId: item.productId,
            },
          },
        });
        const availableInWh = Number(whStock?.quantity || 0);
        if (availableInWh < toDeduct - 1e-6) {
          throw new Error(
            `Cannot reverse GRN ${grn.grnNumber}: Warehouse "${targetWh?.name || targetWarehouseId}" has insufficient stock for "${product.name}". Required to reverse: ${toDeduct} ${item.unit || ""}, Available in location: ${availableInWh} ${item.unit || ""}. Reversal aborted.`
          );
        }
      }
    }

    // Execute reversals
    const revMovements: any[] = [];
    for (const item of grn.items) {
      const qtyReceived = Number(item.quantityReceived) || 0;

      // Update PO Item
      const poItem = await tx.purchaseOrderItem.findUnique({
        where: { id: item.purchaseOrderItemId },
      });

      if (poItem) {
        const updatedReceived = Math.max(0, roundStock(Number(poItem.receivedQuantity) - qtyReceived));
        await tx.purchaseOrderItem.update({
          where: { id: poItem.id },
          data: { receivedQuantity: updatedReceived },
        });
      }

      // Revert product stock and warehouse stock if item condition was Good
      if (item.productId && item.condition === "Good") {
        const product = await tx.product.findUnique({
          where: { id: item.productId },
        });

        if (product) {
          const currentStock = Number(product.stockQuantity) || 0;
          const updatedStock = Math.max(0, roundStock(currentStock - qtyReceived));

          await tx.product.update({
            where: { id: product.id },
            data: { stockQuantity: updatedStock },
          });

          // Decrement warehouse stock
          const whStock = await tx.warehouseStock.findUnique({
            where: {
              warehouseId_productId: {
                warehouseId: targetWarehouseId,
                productId: item.productId,
              },
            },
          });
          const currentWhQty = Number(whStock?.quantity || 0);
          const updatedWhQty = Math.max(0, roundStock(currentWhQty - qtyReceived));

          await tx.warehouseStock.update({
            where: {
              warehouseId_productId: {
                warehouseId: targetWarehouseId,
                productId: item.productId,
              },
            },
            data: { quantity: updatedWhQty },
          });

          const mov = await tx.stockMovement.create({
            data: {
              productId: product.id,
              warehouseId: targetWarehouseId,
              type: "OUT",
              quantity: qtyReceived,
              previousStock: currentStock,
              newStock: updatedStock,
              reference: `REV-${grn.grnNumber}`,
              reason: `${reason} (${grn.grnNumber}) [${targetWh?.name || targetWarehouseId}]`,
            },
          });
          revMovements.push(mov);
        }
      }
    }

    // Reverse Batch & Serial tracking
    await reverseGrnTracking(
      {
        businessId: grn.businessId,
        grnNumber: grn.grnNumber,
      },
      tx
    );

    // Update GRN status
    const cancelledGrn = await tx.goodsReceivingNote.update({
      where: { id: grn.id },
      data: {
        status: "Cancelled",
        notes: grn.notes ? `${grn.notes} | CANCELLED: ${reason}` : `CANCELLED: ${reason}`,
      },
    });

    // Recompute PO status
    const remainingPoItems = await tx.purchaseOrderItem.findMany({
      where: { purchaseOrderId: grn.purchaseOrderId },
    });

    let allItemsFullyReceived = true;
    let anyItemReceived = false;

    for (const poi of remainingPoItems) {
      const ord = Number(poi.quantity) || 0;
      const rec = Number(poi.receivedQuantity) || 0;
      if (rec > 0) anyItemReceived = true;
      if (rec < ord - 1e-6) {
        allItemsFullyReceived = false;
      }
    }

    const nextStatus = allItemsFullyReceived
      ? "Fully Received"
      : anyItemReceived
      ? "Partially Received"
      : "Issued";

    const updatedPo = await tx.purchaseOrder.update({
      where: { id: grn.purchaseOrderId },
      data: {
        status: nextStatus,
      },
    });

    return {
      grn: cancelledGrn,
      purchaseOrder: updatedPo,
      reversalMovements: revMovements,
    };
  });
}

/**
 * Links a supplier bill (Expense) to a Purchase Order.
 * Enforces strict currency matching: supplier bill currency must match Purchase Order currency.
 */
export async function linkExpenseToPurchaseOrder(
  expenseId: string,
  purchaseOrderId: string,
  db: any = prisma
) {
  const [expense, po] = await Promise.all([
    db.expense.findUnique({ where: { id: expenseId } }),
    db.purchaseOrder.findUnique({ where: { id: purchaseOrderId } }),
  ]);

  if (!expense) {
    throw new Error(`Supplier bill (expense) with ID ${expenseId} not found.`);
  }
  if (!po) {
    throw new Error(`Purchase Order with ID ${purchaseOrderId} not found.`);
  }

  if (expense.currency !== po.currency) {
    throw new Error(
      `Cannot link supplier bill in currency '${expense.currency}' to Purchase Order in currency '${po.currency}'. Cross-currency linking without explicit conversion is not supported.`
    );
  }

  return await db.expense.update({
    where: { id: expenseId },
    data: {
      purchaseOrderId,
    },
  });
}
