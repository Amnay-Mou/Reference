import { prisma } from "@/lib/prisma";
import type { PrismaClient } from "@prisma/client";
import { isCountBasedUnit, validateQuantityForUnit, round2 } from "@/lib/invoice-utils";
import { getInvoiceFulfillmentInfo, roundStock } from "@/lib/fulfillment";
import {
  getOrCreateDefaultWarehouse,
  validateProductWarehouseConsistency,
} from "@/lib/warehouse";
import { processSalesReturnTracking } from "@/lib/tracking";

export interface ReturnItemInput {
  invoiceItemId?: string;
  productId?: string | null;
  description: string;
  quantity: number;
  unit: string;
  rate?: number;
  condition?: "Resaleable" | "Damaged" | "Good";
  restockAction?: "RESTOCK" | "DISCARD" | "NONE";
  batchId?: string;
  serialNumbers?: string[];
  serialIds?: string[];
}

export interface ReturnItemEligibility {
  invoiceItemId: string;
  productId: string | null;
  description: string;
  originalQuantity: number;
  previouslyReturnedQuantity: number;
  remainingReturnableQuantity: number;
  unit: string;
  rate: number;
  isCountBased: boolean;
  isTrackable: boolean;
}

export interface InvoiceReturnEligibility {
  invoiceId: string;
  invoiceNumber: string;
  clientId: string;
  clientName: string;
  invoiceStatus: string;
  fulfillmentStatus: string;
  fulfillmentWarehouseId?: string | null;
  fulfillmentWarehouseName?: string | null;
  isFulfilled: boolean;
  canReturn: boolean;
  reasonNotReturnable?: string;
  items: ReturnItemEligibility[];
  existingReturns: Array<{
    id: string;
    returnNumber: string;
    returnDate: string;
    status: string;
    reason: string | null;
    itemsCount: number;
  }>;
}

export interface EligibleInvoiceForReturn {
  id: string;
  invoiceNumber: string;
  clientId: string;
  clientName: string;
  invoiceDate: string;
  status: string;
  fulfillmentStatus: "UNFULFILLED" | "FULFILLED" | "REVERSED";
  isFulfilled: boolean;
  total: number;
  paidAmount: number;
  currency: string;
  totalItemsCount: number;
  returnableItemsCount: number;
  remainingReturnableQuantity: number;
  hasTrackableItems: boolean;
}

/**
 * Retrieves all invoices eligible for Sales Returns:
 * - Excludes Draft and Cancelled invoices.
 * - Supports Sent, Paid, Partially Paid, and Overdue statuses.
 * - Excludes invoices where all item quantities have already been returned.
 * - Computes accurate fulfillment status.
 */
export async function getEligibleInvoicesForReturn(
  prismaClient: any = prisma
): Promise<EligibleInvoiceForReturn[]> {
  const business = await prismaClient.business.findFirst();
  if (!business) return [];

  const invoices = await prismaClient.invoice.findMany({
    where: {
      businessId: business.id,
      status: { notIn: ["Cancelled", "Draft"] },
    },
    include: {
      client: true,
      items: {
        include: { product: true },
      },
      salesReturns: {
        where: { status: { not: "Cancelled" } },
        include: { items: true },
      },
    },
    orderBy: { invoiceDate: "desc" },
  });

  if (invoices.length === 0) return [];

  // Batch query movements to calculate fulfillment statuses efficiently
  const invoiceNumbers = invoices.map((i: any) => i.invoiceNumber);
  const relatedRefs = [
    ...invoiceNumbers.map((n: string) => `INV-${n}`),
    ...invoiceNumbers.map((n: string) => `REV-${n}`),
  ];

  const movements =
    relatedRefs.length > 0
      ? await prismaClient.stockMovement.findMany({
          where: { reference: { in: relatedRefs } },
          select: { reference: true, type: true },
        })
      : [];

  const eligibleList: EligibleInvoiceForReturn[] = [];

  for (const inv of invoices) {
    const invRef = `INV-${inv.invoiceNumber}`;
    const revRef = `REV-${inv.invoiceNumber}`;
    const outCount = movements.filter((m: any) => m.reference === invRef && m.type === "OUT").length;
    const revCount = movements.filter((m: any) => m.reference === revRef && m.type === "IN").length;

    let fulfillmentStatus: "UNFULFILLED" | "FULFILLED" | "REVERSED" = "UNFULFILLED";
    if (outCount > 0) {
      fulfillmentStatus = revCount >= outCount ? "REVERSED" : "FULFILLED";
    }

    const isFulfilled = fulfillmentStatus === "FULFILLED";

    // Calculate returned quantities per line item
    const returnedByItem = new Map<string, number>();
    for (const sr of inv.salesReturns) {
      for (const it of sr.items) {
        let itemId = it.invoiceItemId;
        if (!itemId && it.productId) {
          const match = inv.items.find((x: any) => x.productId === it.productId);
          if (match) itemId = match.id;
        }
        if (!itemId) {
          const match = inv.items.find(
            (x: any) => x.description.trim().toLowerCase() === it.description.trim().toLowerCase()
          );
          if (match) itemId = match.id;
        }
        if (itemId) {
          const cur = returnedByItem.get(itemId) || 0;
          returnedByItem.set(itemId, roundStock(cur + it.quantity));
        }
      }
    }

    let remainingTotal = 0;
    let returnableCount = 0;
    let hasTrackable = false;

    for (const it of inv.items) {
      if (it.productId) hasTrackable = true;
      const prevReturned = returnedByItem.get(it.id) || 0;
      const rem = Math.max(0, roundStock(it.quantity - prevReturned));
      if (rem > 0) {
        remainingTotal = roundStock(remainingTotal + rem);
        returnableCount++;
      }
    }

    // Must have remaining returnable quantity > 0
    if (remainingTotal > 0) {
      eligibleList.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        clientId: inv.clientId,
        clientName: inv.client?.name || "Client",
        invoiceDate: inv.invoiceDate.toISOString(),
        status: inv.status,
        fulfillmentStatus,
        isFulfilled,
        total: inv.total,
        paidAmount: inv.paidAmount || 0,
        currency: inv.currency,
        totalItemsCount: inv.items.length,
        returnableItemsCount: returnableCount,
        remainingReturnableQuantity: remainingTotal,
        hasTrackableItems: hasTrackable,
      });
    }
  }

  return eligibleList;
}

/**
 * Derives return eligibility for an invoice and its line items.
 */
export async function getInvoiceReturnEligibility(
  invoiceId: string,
  prismaClient: any = prisma
): Promise<InvoiceReturnEligibility | null> {
  const invoice = await prismaClient.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      client: true,
      items: {
        include: {
          product: true,
        },
      },
      salesReturns: {
        include: {
          items: true,
        },
        orderBy: {
          createdAt: "desc",
        },
      },
    },
  });

  if (!invoice) return null;

  // Determine fulfillment status
  const fulfillmentInfo = await getInvoiceFulfillmentInfo(invoiceId, prismaClient);
  const isFulfilled = fulfillmentInfo?.fulfillmentStatus === "FULFILLED";

  // Calculate previously returned quantities per invoiceItemId
  const returnedByItem = new Map<string, number>();
  for (const sr of invoice.salesReturns) {
    if (sr.status === "Cancelled") continue;
    for (const item of sr.items) {
      let itemId = item.invoiceItemId;
      if (!itemId && item.productId) {
        const match = invoice.items.find((x: any) => x.productId === item.productId);
        if (match) itemId = match.id;
      }
      if (!itemId) {
        const match = invoice.items.find(
          (x: any) => x.description.trim().toLowerCase() === item.description.trim().toLowerCase()
        );
        if (match) itemId = match.id;
      }
      if (itemId) {
        const cur = returnedByItem.get(itemId) || 0;
        returnedByItem.set(itemId, roundStock(cur + item.quantity));
      }
    }
  }

  const items: ReturnItemEligibility[] = invoice.items.map((it: any) => {
    const prevReturned = returnedByItem.get(it.id) || 0;
    const remaining = Math.max(0, roundStock(it.quantity - prevReturned));
    return {
      invoiceItemId: it.id,
      productId: it.productId,
      description: it.description,
      originalQuantity: it.quantity,
      previouslyReturnedQuantity: prevReturned,
      remainingReturnableQuantity: remaining,
      unit: it.unit,
      rate: it.rate,
      isCountBased: isCountBasedUnit(it.unit),
      isTrackable: Boolean(it.productId),
    };
  });

  const totalRemaining = items.reduce((sum, it) => sum + it.remainingReturnableQuantity, 0);
  const canReturn = totalRemaining > 0 && invoice.status !== "Cancelled";

  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    clientId: invoice.clientId,
    clientName: invoice.client.name,
    invoiceStatus: invoice.status,
    fulfillmentStatus: fulfillmentInfo?.fulfillmentStatus || "UNFULFILLED",
    fulfillmentWarehouseId: fulfillmentInfo?.fulfillmentWarehouseId || null,
    fulfillmentWarehouseName: fulfillmentInfo?.fulfillmentWarehouseName || null,
    isFulfilled,
    canReturn,
    reasonNotReturnable:
      !canReturn
        ? totalRemaining === 0
          ? "All line items on this invoice have already been fully returned."
          : `Cannot return items for invoice with status "${invoice.status}".`
        : undefined,
    items,
    existingReturns: invoice.salesReturns.map((sr: any) => ({
      id: sr.id,
      returnNumber: sr.returnNumber,
      returnDate: sr.returnDate.toISOString(),
      status: sr.status,
      reason: sr.reason,
      itemsCount: sr.items.length,
    })),
  };
}

/**
 * Creates a Sales Return record (Draft or Confirmed) with strict validation.
 */
export async function createSalesReturn(
  data: {
    invoiceId: string;
    warehouseId?: string | null;
    returnDate?: string | Date;
    status?: "Draft" | "Confirmed";
    reason?: string;
    notes?: string;
    items: ReturnItemInput[];
  },
  prismaClient: any = prisma
) {
  return await prismaClient.$transaction(async (tx: any) => {
    const eligibility = await getInvoiceReturnEligibility(data.invoiceId, tx);
    if (!eligibility) {
      throw new Error("Invoice not found.");
    }

    if (!data.items || data.items.length === 0) {
      throw new Error("At least one return item must be provided.");
    }

    const business = await tx.business.findFirst();

    // Determine target restocking warehouse
    let resolvedWarehouseId: string | null = null;
    if (data.warehouseId) {
      const wh = await tx.warehouse.findUnique({
        where: { id: data.warehouseId },
      });
      if (!wh || wh.businessId !== business.id) {
        throw new Error("Specified warehouse not found for this business.");
      }
      if (wh.status !== "Active") {
        throw new Error(
          `Cannot return items to warehouse "${wh.name}": Warehouse is inactive.`
        );
      }
      resolvedWarehouseId = wh.id;
    } else if (eligibility.fulfillmentWarehouseId) {
      resolvedWarehouseId = eligibility.fulfillmentWarehouseId;
    } else {
      const defWh = await getOrCreateDefaultWarehouse(business.id, tx);
      resolvedWarehouseId = defWh.id;
    }

    // Validate quantities against unit rules and remaining returnable limits
    const itemCreationData: any[] = [];
    for (const inputItem of data.items) {
      if (inputItem.quantity <= 0) {
        throw new Error(`Return quantity must be greater than zero for "${inputItem.description}".`);
      }

      const qtyCheck = validateQuantityForUnit(inputItem.quantity, inputItem.unit);
      if (!qtyCheck.valid) {
        throw new Error(
          `Invalid quantity for "${inputItem.description}" (${inputItem.unit}): ${qtyCheck.error}`
        );
      }

      let resolvedInvoiceItemId = inputItem.invoiceItemId || null;
      let eligibleItem = resolvedInvoiceItemId
        ? eligibility.items.find((it) => it.invoiceItemId === resolvedInvoiceItemId)
        : null;

      if (!eligibleItem && inputItem.productId) {
        eligibleItem = eligibility.items.find((it) => it.productId === inputItem.productId);
        if (eligibleItem) resolvedInvoiceItemId = eligibleItem.invoiceItemId;
      }

      if (!eligibleItem) {
        eligibleItem = eligibility.items.find(
          (it) => it.description.trim().toLowerCase() === inputItem.description.trim().toLowerCase()
        );
        if (eligibleItem) resolvedInvoiceItemId = eligibleItem.invoiceItemId;
      }

      if (eligibleItem) {
        if (inputItem.quantity > eligibleItem.remainingReturnableQuantity + 1e-6) {
          throw new Error(
            `Cannot return ${inputItem.quantity} ${inputItem.unit} of "${eligibleItem.description}". Maximum returnable is ${eligibleItem.remainingReturnableQuantity} ${eligibleItem.unit}.`
          );
        }
      }

      const itemDesc = (inputItem.description || eligibleItem?.description || "Returned Item").trim();
      itemCreationData.push({
        invoiceItemId: resolvedInvoiceItemId,
        productId: inputItem.productId || (eligibleItem ? eligibleItem.productId : null),
        description: itemDesc,
        quantity: inputItem.quantity,
        unit: inputItem.unit || (eligibleItem ? eligibleItem.unit : "Pcs"),
        rate: inputItem.rate || (eligibleItem ? eligibleItem.rate : 0),
        condition: inputItem.condition || "Resaleable",
        restockAction: inputItem.restockAction || (inputItem.condition === "Damaged" ? "DISCARD" : "RESTOCK"),
        restocked: false,
      });
    }

    // Generate sequential Return Number: SR-00001
    const count = await tx.salesReturn.count({ where: { businessId: business.id } });
    const returnNumber = `SR-${String(count + 1).padStart(5, "0")}`;

    const status = data.status || "Draft";

    const itemTrackingPayload: Record<string, any> = {};
    for (let i = 0; i < data.items.length; i++) {
      const it = data.items[i];
      if (it.batchId || (it.serialIds && it.serialIds.length > 0) || (it.serialNumbers && it.serialNumbers.length > 0)) {
        const key = it.productId || String(i);
        itemTrackingPayload[key] = {
          batchId: it.batchId,
          serialIds: it.serialIds,
          serialNumbers: it.serialNumbers,
        };
      }
    }
    const trackingTag = Object.keys(itemTrackingPayload).length > 0
      ? `<!--TRACKING:${JSON.stringify(itemTrackingPayload)}-->`
      : "";
    const combinedNotes = data.notes
      ? (trackingTag ? `${data.notes}\n${trackingTag}` : data.notes)
      : (trackingTag || null);

    const salesReturn = await tx.salesReturn.create({
      data: {
        businessId: business.id,
        clientId: eligibility.clientId,
        invoiceId: eligibility.invoiceId,
        warehouseId: resolvedWarehouseId,
        returnNumber,
        returnDate: data.returnDate ? new Date(data.returnDate) : new Date(),
        status,
        reason: data.reason || null,
        notes: combinedNotes,
        items: {
          create: itemCreationData,
        },
      },
      include: {
        items: true,
      },
    });

    // If confirmed immediately, trigger physical inventory restock if applicable
    if (status === "Confirmed") {
      await processReturnRestock(salesReturn.id, tx, itemTrackingPayload);
    }

    return await tx.salesReturn.findUnique({
      where: { id: salesReturn.id },
      include: {
        items: { include: { product: true } },
        invoice: true,
        client: true,
        warehouse: true,
      },
    });
  });
}

/**
 * Confirms a draft sales return and triggers physical inventory restock if applicable.
 */
export async function confirmSalesReturn(
  returnId: string,
  clientOrOptions?: PrismaClient | any,
  optionsArg?: { itemTracking?: Record<string, { batchId?: string; serialNumbers?: string[]; serialIds?: string[] }> }
) {
  let client: any = undefined;
  let callerTracking: any = undefined;
  if (clientOrOptions && (clientOrOptions.$transaction || clientOrOptions.salesReturn)) {
    client = clientOrOptions;
    if (optionsArg?.itemTracking) callerTracking = optionsArg.itemTracking;
  } else if (clientOrOptions && typeof clientOrOptions === "object") {
    callerTracking = clientOrOptions.itemTracking || clientOrOptions;
  }
  const db = client || prisma;

  return await db.$transaction(async (tx: any) => {
    const sr = await tx.salesReturn.findUnique({
      where: { id: returnId },
      include: {
        items: true,
        invoice: true,
      },
    });

    if (!sr) {
      throw new Error("Sales Return not found.");
    }

    if (sr.status === "Confirmed") {
      throw new Error(`Sales Return ${sr.returnNumber} is already confirmed.`);
    }

    if (sr.status === "Cancelled") {
      throw new Error(`Cannot confirm cancelled Sales Return ${sr.returnNumber}.`);
    }

    // Update status to Confirmed
    await tx.salesReturn.update({
      where: { id: returnId },
      data: { status: "Confirmed" },
    });

    // Process physical restocking
    await processReturnRestock(returnId, tx, callerTracking);

    return await tx.salesReturn.findUnique({
      where: { id: returnId },
      include: {
        items: { include: { product: true } },
        invoice: true,
        client: true,
        warehouse: true,
      },
    });
  });
}

/**
 * Internal worker: Restocks resaleable catalog items if the invoice was previously fulfilled.
 * Prevents double restocking or restocking damaged goods.
 */
async function processReturnRestock(returnId: string, tx: any, callerTracking?: any) {
  const sr = await tx.salesReturn.findUnique({
    where: { id: returnId },
    include: {
      items: true,
      invoice: true,
    },
  });

  if (!sr) return;

  const fulfillmentInfo = await getInvoiceFulfillmentInfo(sr.invoiceId, tx);
  const wasFulfilled = fulfillmentInfo?.fulfillmentStatus === "FULFILLED";

  // If invoice was never fulfilled (goods never left warehouse), do not fabricate physical restock!
  if (!wasFulfilled) {
    return;
  }

  let parsedTracking: Record<string, any> = {};
  if (sr.notes && sr.notes.includes("<!--TRACKING:")) {
    try {
      const match = sr.notes.match(/<!--TRACKING:(.*?)-->/);
      if (match && match[1]) {
        parsedTracking = JSON.parse(match[1]);
      }
    } catch (e) {}
  }
  if (callerTracking) {
    parsedTracking = { ...parsedTracking, ...callerTracking };
  }

  let targetWarehouseId = sr.warehouseId;
  if (!targetWarehouseId) {
    const defWh = await getOrCreateDefaultWarehouse(sr.businessId, tx);
    targetWarehouseId = defWh.id;
  }

  // Iterate items eligible for physical restocking
  for (let i = 0; i < sr.items.length; i++) {
    const item = sr.items[i];
    if (item.restocked) continue; // Already restocked

    const itemTrack = parsedTracking[item.productId || ""] || parsedTracking[String(i)] || parsedTracking[item.id] || {};
    const batchId = itemTrack.batchId || (item as any).batchId;
    const serialIds = itemTrack.serialIds || (item as any).serialIds;
    const serialNumbers = itemTrack.serialNumbers || (item as any).serialNumbers;

    const isResaleable = item.condition === "Resaleable" || (item.condition as string) === "Good";
    const wantsRestock = item.restockAction === "RESTOCK";
    const hasProduct = Boolean(item.productId);

    if (hasProduct && isResaleable && wantsRestock) {
      const product = await tx.product.findUnique({
        where: { id: item.productId },
      });

      if (!product) continue;

      // If product has no warehouse records at all, provision opening balance in default warehouse (untracked legacy only)
      const existingWhStocks = await tx.warehouseStock.findMany({ where: { productId: item.productId! } });
      const isTracked = product.trackingMode && product.trackingMode !== "NONE";
      if (existingWhStocks.length === 0 && Number(product.stockQuantity) > 0 && !isTracked) {
        const defWh = await getOrCreateDefaultWarehouse(sr.businessId, tx);
        await tx.warehouseStock.create({
          data: {
            warehouseId: defWh.id,
            productId: item.productId!,
            quantity: Number(product.stockQuantity),
          },
        });
      }

      const consistency = await validateProductWarehouseConsistency(
        item.productId!,
        sr.businessId,
        tx
      );
      if (!consistency.isConsistent) {
        throw new Error(consistency.error);
      }

      const newStock = roundStock(product.stockQuantity + item.quantity);

      await tx.product.update({
        where: { id: product.id },
        data: { stockQuantity: newStock },
      });

      // Increment location WarehouseStock
      const ws = await tx.warehouseStock.findUnique({
        where: {
          warehouseId_productId: {
            warehouseId: targetWarehouseId,
            productId: product.id,
          },
        },
      });
      const prevWhQty = ws ? Number(ws.quantity) : 0;
      const newWhQty = roundStock(prevWhQty + item.quantity);

      await tx.warehouseStock.upsert({
        where: {
          warehouseId_productId: {
            warehouseId: targetWarehouseId,
            productId: product.id,
          },
        },
        update: { quantity: newWhQty },
        create: {
          warehouseId: targetWarehouseId,
          productId: product.id,
          quantity: newWhQty,
        },
      });

      await tx.stockMovement.create({
        data: {
          productId: product.id,
          warehouseId: targetWarehouseId,
          type: "IN",
          quantity: item.quantity,
          previousStock: product.stockQuantity,
          newStock,
          reference: `RET-${sr.returnNumber}`,
          reason: `Sales Return Restock: ${sr.returnNumber} (Invoice: ${sr.invoice.invoiceNumber})`,
        },
      });

      await tx.salesReturnItem.update({
        where: { id: item.id },
        data: { restocked: true },
      });

      await processSalesReturnTracking(
        {
          businessId: sr.businessId,
          productId: product.id,
          warehouseId: targetWarehouseId,
          quantity: item.quantity,
          returnNumber: sr.returnNumber,
          condition: item.condition as any,
          restockAction: item.restockAction as any,
          batchId,
          serialNumbers,
          serialIds,
        },
        tx
      );
    } else if (hasProduct) {
      await processSalesReturnTracking(
        {
          businessId: sr.businessId,
          productId: item.productId!,
          warehouseId: targetWarehouseId,
          quantity: item.quantity,
          returnNumber: sr.returnNumber,
          condition: item.condition as any,
          restockAction: item.restockAction as any,
          batchId,
          serialNumbers,
          serialIds,
        },
        tx
      );
    }
  }
}
