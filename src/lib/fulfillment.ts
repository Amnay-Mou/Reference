import { prisma } from "@/lib/prisma";
import { PrismaClient } from "@prisma/client";
import { validateQuantityForUnit } from "@/lib/invoice-utils";
import {
  getOrCreateDefaultWarehouse,
  validateProductWarehouseConsistency,
} from "@/lib/warehouse";
import {
  processFulfillmentTracking,
  reverseFulfillmentTracking,
  getAvailableBatches,
  getAvailableSerials,
} from "@/lib/tracking";

export type FulfillmentStatus = "UNFULFILLED" | "FULFILLED" | "REVERSED";

export interface StockCheckItem {
  itemId: string;
  productId: string | null;
  productName: string;
  sku: string | null;
  unit: string;
  requestedQty: number;
  availableStock: number;
  warehouseStock?: number;
  sufficient: boolean;
  isTrackable: boolean;
  trackingMode?: string;
  availableBatches?: any[];
  availableSerials?: any[];
}

export interface InvoiceFulfillmentInfo {
  invoiceId: string;
  invoiceNumber: string;
  invoiceStatus: string;
  fulfillmentStatus: FulfillmentStatus;
  fulfilledAt: string | null;
  reversedAt: string | null;
  fulfillmentWarehouseId?: string | null;
  fulfillmentWarehouseName?: string | null;
  selectedWarehouseId?: string | null;
  selectedWarehouseName?: string | null;
  hasTrackableItems: boolean;
  canFulfill: boolean;
  canReverse: boolean;
  reasonNotFulfillable?: string;
  reasonNotReversible?: string;
  items: StockCheckItem[];
  movements: Array<{
    id: string;
    type: string;
    quantity: number;
    previousStock: number;
    newStock: number;
    reference: string | null;
    reason: string | null;
    createdAt: string;
    productName: string;
    sku: string;
    warehouseId?: string | null;
    warehouseName?: string | null;
  }>;
}

/**
 * Decimal-safe round for stock quantities (supports up to 4 decimal places for precision).
 */
export function roundStock(num: number): number {
  return Math.round((num + Number.EPSILON) * 10000) / 10000;
}

/**
 * Derives comprehensive fulfillment info and stock status for an invoice.
 */
export async function getInvoiceFulfillmentInfo(
  invoiceId: string,
  optionsOrClient?: { warehouseId?: string } | any,
  prismaClientArg?: any
): Promise<InvoiceFulfillmentInfo | null> {
  let selectedWarehouseId: string | undefined = undefined;
  let client: any = prisma;

  if (optionsOrClient) {
    if (
      typeof optionsOrClient === "object" &&
      ("invoice" in optionsOrClient || "$transaction" in optionsOrClient)
    ) {
      client = optionsOrClient;
    } else if (typeof optionsOrClient === "object") {
      if ("warehouseId" in optionsOrClient) {
        selectedWarehouseId = optionsOrClient.warehouseId;
      }
      if ("client" in optionsOrClient && optionsOrClient.client) {
        client = optionsOrClient.client;
      }
      if (prismaClientArg) {
        client = prismaClientArg;
      }
    }
  }

  const invoice = await client.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      items: {
        include: {
          product: true,
        },
      },
    },
  });

  if (!invoice) return null;

  const invRef = `INV-${invoice.invoiceNumber}`;
  const revRef = `REV-${invoice.invoiceNumber}`;

  // Find all stock movements associated with this invoice
  // Bound to this specific invoice instance by document ID and creation timestamp
  const allCandidateMovements = await client.stockMovement.findMany({
    where: {
      reference: { in: [invRef, revRef] },
    },
    include: {
      product: true,
      warehouse: true,
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  const movements = allCandidateMovements.filter((m: any) => {
    if (m.reason && m.reason.includes("(Invoice ID: ")) {
      return m.reason.includes(`(Invoice ID: ${invoice.id})`);
    }
    return new Date(m.createdAt).getTime() >= new Date(invoice.createdAt).getTime();
  });

  const outMovements = movements.filter(
    (m: any) => m.reference === invRef && m.type === "OUT"
  );
  const revMovements = movements.filter(
    (m: any) => m.reference === revRef && m.type === "IN"
  );

  let fulfillmentStatus: FulfillmentStatus = "UNFULFILLED";
  let fulfilledAt: string | null = null;
  let reversedAt: string | null = null;
  let fulfillmentWarehouseId: string | null = null;
  let fulfillmentWarehouseName: string | null = null;

  const lastRevTime =
    revMovements.length > 0
      ? new Date(revMovements[revMovements.length - 1].createdAt).getTime()
      : 0;

  const activeOutMovements = outMovements.filter(
    (m: any) => new Date(m.createdAt).getTime() > lastRevTime
  );

  if (outMovements.length > 0) {
    fulfilledAt = outMovements[outMovements.length - 1].createdAt.toISOString();
    if (activeOutMovements.length === 0) {
      fulfillmentStatus = "REVERSED";
      reversedAt = revMovements[revMovements.length - 1].createdAt.toISOString();
    } else {
      fulfillmentStatus = "FULFILLED";
      const lastOut: any = activeOutMovements[activeOutMovements.length - 1];
      fulfillmentWarehouseId = lastOut.warehouseId || null;
      fulfillmentWarehouseName = lastOut.warehouse ? lastOut.warehouse.name : null;
    }
  }

  // Resolve warehouse for stock availability check if specified
  let selectedWarehouse: any = null;
  if (selectedWarehouseId) {
    selectedWarehouse = await client.warehouse.findUnique({
      where: { id: selectedWarehouseId },
    });
  }

  // Stock check on each item
  const trackableItems: StockCheckItem[] = [];
  let allSufficient = true;

  for (const it of invoice.items) {
    const isTrackable = Boolean(it.productId && it.product);
    const availableStock = it.product ? it.product.stockQuantity : 0;

    let warehouseStock: number | undefined = undefined;
    if (isTrackable && selectedWarehouse) {
      const ws = await client.warehouseStock.findUnique({
        where: {
          warehouseId_productId: {
            warehouseId: selectedWarehouse.id,
            productId: it.productId!,
          },
        },
      });
      if (ws) {
        warehouseStock = Number(ws.quantity);
      } else if (selectedWarehouse.isDefault) {
        // For uninitialized legacy untracked products with no location records at all, default warehouse mirrors catalog stock
        const anyWs = await client.warehouseStock.findFirst({
          where: { productId: it.productId! },
        });
        const isTracked = it.product?.trackingMode && it.product.trackingMode !== "NONE";
        if (!anyWs && !isTracked) {
          warehouseStock = availableStock;
        } else {
          warehouseStock = 0;
        }
      } else {
        warehouseStock = 0;
      }
    }

    let sufficient = true;
    if (isTrackable) {
      if (selectedWarehouse) {
        sufficient =
          warehouseStock !== undefined &&
          warehouseStock >= it.quantity &&
          availableStock >= it.quantity;
      } else {
        sufficient = availableStock >= it.quantity;
      }
    }

    if (isTrackable && !sufficient) {
      allSufficient = false;
    }

    let availableBatches: any[] | undefined = undefined;
    let availableSerials: any[] | undefined = undefined;

    if (isTrackable && it.productId && selectedWarehouse) {
      if (it.product?.trackingMode === "BATCH") {
        try {
          availableBatches = await getAvailableBatches(it.productId, selectedWarehouse.id, client);
        } catch (_) {}
      } else if (it.product?.trackingMode === "SERIAL") {
        try {
          availableSerials = await getAvailableSerials(it.productId, selectedWarehouse.id, client);
        } catch (_) {}
      }
    }

    trackableItems.push({
      itemId: it.id,
      productId: it.productId,
      productName: it.product ? it.product.name : it.description,
      sku: it.product ? it.product.sku : null,
      unit: it.unit,
      requestedQty: it.quantity,
      availableStock,
      warehouseStock,
      sufficient,
      isTrackable,
      trackingMode: it.product?.trackingMode || "NONE",
      availableBatches,
      availableSerials,
    });
  }

  const hasTrackableItems = trackableItems.some((it) => it.isTrackable);

  let canFulfill = false;
  let reasonNotFulfillable: string | undefined;

  if (invoice.status === "Draft") {
    reasonNotFulfillable = "Draft invoices cannot be fulfilled. Please mark as Sent or Paid first.";
  } else if (fulfillmentStatus === "FULFILLED") {
    reasonNotFulfillable = `Invoice ${invoice.invoiceNumber} has already been fulfilled and dispatched.`;
  } else if (!hasTrackableItems) {
    reasonNotFulfillable = "Invoice does not contain any catalog products eligible for inventory fulfillment.";
  } else if (!allSufficient) {
    reasonNotFulfillable = selectedWarehouse
      ? `One or more line items exceed current available stock in warehouse "${selectedWarehouse.name}".`
      : "One or more line items exceed current available stock.";
  } else {
    canFulfill = true;
  }

  let canReverse = false;
  let reasonNotReversible: string | undefined;

  if (fulfillmentStatus === "FULFILLED") {
    // Audit active fulfillment cycle against confirmed Sales Returns that already restocked inventory
    const confirmedReturns = await client.salesReturn.findMany({
      where: {
        invoiceId,
        status: "Confirmed",
        createdAt: { gt: new Date(lastRevTime) },
      },
      include: {
        items: true,
      },
    });

    const activeOutByProduct = new Map<string, number>();
    for (const out of activeOutMovements) {
      const cur = activeOutByProduct.get(out.productId) || 0;
      activeOutByProduct.set(out.productId, roundStock(cur + out.quantity));
    }

    const restockedByProduct = new Map<string, number>();
    for (const sr of confirmedReturns) {
      for (const item of sr.items) {
        if (item.productId && (item.restocked || item.restockAction === "RESTOCK")) {
          const cur = restockedByProduct.get(item.productId) || 0;
          restockedByProduct.set(item.productId, roundStock(cur + item.quantity));
        }
      }
    }

    let netReversibleQty = 0;
    for (const [prodId, outQty] of activeOutByProduct.entries()) {
      const returnedQty = restockedByProduct.get(prodId) || 0;
      netReversibleQty = roundStock(netReversibleQty + Math.max(0, outQty - returnedQty));
    }

    if (netReversibleQty <= 0) {
      canReverse = false;
      reasonNotReversible =
        "All fulfilled items have already been returned and restocked via Sales Returns.";
    } else {
      canReverse = true;
    }
  }

  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    invoiceStatus: invoice.status,
    fulfillmentStatus,
    fulfilledAt,
    reversedAt,
    fulfillmentWarehouseId,
    fulfillmentWarehouseName,
    selectedWarehouseId: selectedWarehouse?.id || null,
    selectedWarehouseName: selectedWarehouse?.name || null,
    hasTrackableItems,
    canFulfill,
    canReverse,
    reasonNotFulfillable,
    reasonNotReversible,
    items: trackableItems,
    movements: movements.map((m: any) => ({
      id: m.id,
      type: m.type,
      quantity: m.quantity,
      previousStock: m.previousStock,
      newStock: m.newStock,
      reference: m.reference,
      reason: m.reason,
      createdAt: m.createdAt.toISOString(),
      productName: m.product.name,
      sku: m.product.sku,
      warehouseId: m.warehouseId || null,
      warehouseName: m.warehouse ? m.warehouse.name : null,
    })),
  };
}

/**
 * Atomically fulfills an invoice: validates stock, decrements inventory, and creates OUT movements.
 */
export async function fulfillInvoice(
  invoiceId: string,
  optionsOrReason?:
    | {
        warehouseId?: string;
        reason?: string;
        lineItemTracking?: any;
        allowExpired?: boolean;
      }
    | string,
  prismaClient: any = prisma
): Promise<{
  success: boolean;
  invoiceNumber: string;
  deductedCount: number;
  warehouseId: string;
  warehouseName: string;
}> {
  return await prismaClient.$transaction(async (tx: any) => {
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        items: {
          include: {
            product: true,
          },
        },
      },
    });

    if (!invoice) {
      throw new Error("Invoice not found.");
    }

    if (invoice.status === "Draft") {
      throw new Error(
        `Draft invoices cannot be fulfilled. Please mark Invoice ${invoice.invoiceNumber} as Sent or Paid first.`
      );
    }

    let targetWarehouseId: string | undefined = undefined;
    let customReason: string | undefined = undefined;
    let lineItemTracking: any = undefined;
    let allowExpired: boolean | undefined = undefined;
    if (typeof optionsOrReason === "object" && optionsOrReason !== null) {
      targetWarehouseId = optionsOrReason.warehouseId;
      customReason = optionsOrReason.reason;
      lineItemTracking = optionsOrReason.lineItemTracking;
      allowExpired = optionsOrReason.allowExpired;
    } else if (typeof optionsOrReason === "string") {
      customReason = optionsOrReason;
    }

    let sourceWarehouse: any = null;
    if (targetWarehouseId) {
      sourceWarehouse = await tx.warehouse.findUnique({
        where: { id: targetWarehouseId },
      });
      if (!sourceWarehouse || sourceWarehouse.businessId !== invoice.businessId) {
        throw new Error(`Specified warehouse not found for this business.`);
      }
      if (sourceWarehouse.status !== "Active") {
        throw new Error(
          `Cannot fulfill from warehouse "${sourceWarehouse.name}": Warehouse is inactive.`
        );
      }
    } else {
      sourceWarehouse = await getOrCreateDefaultWarehouse(invoice.businessId, tx);
    }

    const invRef = `INV-${invoice.invoiceNumber}`;
    const revRef = `REV-${invoice.invoiceNumber}`;

    // Verify idempotency: ensure invoice is not currently in an active fulfilled cycle
    const allOut = await tx.stockMovement.findMany({
      where: { reference: invRef, type: "OUT" },
      orderBy: { createdAt: "asc" },
    });
    const allRev = await tx.stockMovement.findMany({
      where: { reference: revRef, type: "IN" },
      orderBy: { createdAt: "asc" },
    });

    const isThisInvoice = (m: any) => {
      if (m.reason && m.reason.includes("(Invoice ID: ")) {
        return m.reason.includes(`(Invoice ID: ${invoice.id})`);
      }
      return new Date(m.createdAt).getTime() >= new Date(invoice.createdAt).getTime();
    };

    const existingOut = allOut.filter(isThisInvoice);
    const existingRev = allRev.filter(isThisInvoice);

    const lastRevTime =
      existingRev.length > 0
        ? new Date(existingRev[existingRev.length - 1].createdAt).getTime()
        : 0;

    const activeOut = existingOut.filter(
      (m: any) => new Date(m.createdAt).getTime() > lastRevTime
    );

    if (activeOut.length > 0) {
      throw new Error(`Invoice ${invoice.invoiceNumber} has already been fulfilled.`);
    }

    // Filter trackable line items
    const trackableItems = invoice.items.filter(
      (it: any) => it.productId && it.quantity > 0
    );

    if (trackableItems.length === 0) {
      throw new Error(
        `Invoice ${invoice.invoiceNumber} contains no catalog products to fulfill.`
      );
    }

    // Aggregate required quantities by product to handle duplicate line items safely
    const requiredByProduct = new Map<string, number>();
    for (const it of trackableItems) {
      const current = requiredByProduct.get(it.productId) || 0;
      requiredByProduct.set(it.productId, roundStock(current + it.quantity));
    }

    // Pre-flight check: verify every product has consistency, valid unit quantity, and sufficient stock
    for (const [productId, requiredQty] of requiredByProduct.entries()) {
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (!product) {
        throw new Error(`Catalog product ID ${productId} no longer exists.`);
      }
      const unitToCheck = product.unit;
      const qtyValidation = validateQuantityForUnit(requiredQty, unitToCheck);
      if (!qtyValidation.valid) {
        throw new Error(
          `Cannot fulfill "${product.name}" (${product.sku}): ${qtyValidation.error}`
        );
      }

      // If product has no warehouse records at all, provision opening balance in default warehouse (untracked legacy only)
      const existingWhStocks = await tx.warehouseStock.findMany({ where: { productId } });
      const isTracked = product.trackingMode && product.trackingMode !== "NONE";
      if (existingWhStocks.length === 0 && !isTracked && Number(product.stockQuantity || 0) > 0) {
        const defaultWh = await getOrCreateDefaultWarehouse(invoice.businessId, tx);
        await tx.warehouseStock.create({
          data: {
            warehouseId: defaultWh.id,
            productId,
            quantity: Number(product.stockQuantity || 0),
          },
        });
      }

      // Check product-warehouse consistency before dispatching
      const consistency = await validateProductWarehouseConsistency(
        productId,
        invoice.businessId,
        tx
      );
      if (!consistency.isConsistent) {
        throw new Error(consistency.error);
      }

      if (product.stockQuantity < requiredQty) {
        throw new Error(
          `Insufficient stock for "${product.name}" (${product.sku}). Required: ${requiredQty} ${product.unit}, Available: ${product.stockQuantity} ${product.unit}. Fulfillment aborted.`
        );
      }

      // Check location-specific stock in source warehouse
      const whStock = await tx.warehouseStock.findUnique({
        where: {
          warehouseId_productId: {
            warehouseId: sourceWarehouse.id,
            productId,
          },
        },
      });
      const whAvailable = whStock ? Number(whStock.quantity) : 0;
      if (whAvailable < requiredQty) {
        throw new Error(
          `Insufficient stock in warehouse "${sourceWarehouse.name}" for "${product.name}" (${product.sku}). Required: ${requiredQty} ${product.unit}, Available in warehouse: ${whAvailable} ${product.unit}. Fulfillment aborted.`
        );
      }
    }

    // Atomically decrement stock and create StockMovement records
    for (const it of trackableItems) {
      const freshProduct = await tx.product.findUnique({
        where: { id: it.productId },
      });
      const newStock = roundStock(freshProduct.stockQuantity - it.quantity);

      await tx.product.update({
        where: { id: it.productId },
        data: { stockQuantity: newStock },
      });

      // Atomically decrement WarehouseStock
      const ws = await tx.warehouseStock.findUnique({
        where: {
          warehouseId_productId: {
            warehouseId: sourceWarehouse.id,
            productId: it.productId,
          },
        },
      });
      const prevWhQty = ws ? Number(ws.quantity) : 0;
      const newWhQty = roundStock(prevWhQty - it.quantity);

      await tx.warehouseStock.upsert({
        where: {
          warehouseId_productId: {
            warehouseId: sourceWarehouse.id,
            productId: it.productId,
          },
        },
        update: {
          quantity: newWhQty,
        },
        create: {
          warehouseId: sourceWarehouse.id,
          productId: it.productId,
          quantity: newWhQty,
        },
      });

      const createdMovement = await tx.stockMovement.create({
        data: {
          productId: it.productId,
          warehouseId: sourceWarehouse.id,
          type: "OUT",
          quantity: it.quantity,
          previousStock: freshProduct.stockQuantity,
          newStock,
          reference: invRef,
          reason:
            (customReason?.trim() ||
              `Sales Fulfillment: ${invoice.invoiceNumber} [${sourceWarehouse.name}]`) +
            ` (Invoice ID: ${invoice.id})`,
        },
      });

      const rawTracking = lineItemTracking
        ? lineItemTracking[it.productId] || lineItemTracking[it.id]
        : undefined;

      const batchAllocations = rawTracking?.batchAllocations ||
        (rawTracking?.batchId ? [{ batchId: rawTracking.batchId, quantity: rawTracking.quantity || it.quantity }] : undefined);

      await processFulfillmentTracking(
        {
          businessId: invoice.businessId,
          productId: it.productId,
          warehouseId: sourceWarehouse.id,
          quantity: it.quantity,
          invoiceNumber: invoice.invoiceNumber,
          stockMovementId: createdMovement.id,
          batchAllocations,
          serialNumbers: rawTracking?.serialNumbers,
          serialIds: rawTracking?.serialIds,
          allowExpired,
        },
        tx
      );
    }

    return {
      success: true,
      invoiceNumber: invoice.invoiceNumber,
      deductedCount: trackableItems.length,
      warehouseId: sourceWarehouse.id,
      warehouseName: sourceWarehouse.name,
    };
  });
}

/**
 * Atomically reverses fulfillment for an invoice: creates compensating IN movements and restores stock.
 */
export async function reverseFulfillment(
  invoiceId: string,
  reason?: string,
  prismaClient: any = prisma
): Promise<{ success: boolean; invoiceNumber: string; restoredCount: number }> {
  return await prismaClient.$transaction(async (tx: any) => {
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
    });

    if (!invoice) {
      throw new Error("Invoice not found.");
    }

    const defaultWh = await getOrCreateDefaultWarehouse(invoice.businessId, tx);

    const invRef = `INV-${invoice.invoiceNumber}`;
    const revRef = `REV-${invoice.invoiceNumber}`;
    const allCandidateMovements = await tx.stockMovement.findMany({
      where: { reference: { in: [invRef, revRef] } },
      orderBy: { createdAt: "asc" },
    });

    const movements = allCandidateMovements.filter((m: any) => {
      if (m.reason && m.reason.includes("(Invoice ID: ")) {
        return m.reason.includes(`(Invoice ID: ${invoice.id})`);
      }
      return new Date(m.createdAt).getTime() >= new Date(invoice.createdAt).getTime();
    });

    const outMovements = movements.filter(
      (m: any) => m.reference === invRef && m.type === "OUT"
    );
    const revMovements = movements.filter(
      (m: any) => m.reference === revRef && m.type === "IN"
    );

    if (outMovements.length === 0) {
      throw new Error(`Invoice ${invoice.invoiceNumber} has not been fulfilled.`);
    }

    const lastRevTime =
      revMovements.length > 0
        ? new Date(revMovements[revMovements.length - 1].createdAt).getTime()
        : 0;

    const activeOutMovements = outMovements.filter(
      (m: any) => new Date(m.createdAt).getTime() > lastRevTime
    );

    if (activeOutMovements.length === 0) {
      throw new Error(
        `Fulfillment for Invoice ${invoice.invoiceNumber} has already been reversed.`
      );
    }

    // Query confirmed returns in the active fulfillment cycle
    const confirmedReturns = await tx.salesReturn.findMany({
      where: {
        invoiceId,
        status: "Confirmed",
        createdAt: { gt: new Date(lastRevTime) },
      },
      include: {
        items: true,
      },
    });

    const restockedByProduct = new Map<string, number>();
    for (const sr of confirmedReturns) {
      for (const item of sr.items) {
        if (item.productId && (item.restocked || item.restockAction === "RESTOCK")) {
          const cur = restockedByProduct.get(item.productId) || 0;
          restockedByProduct.set(item.productId, roundStock(cur + item.quantity));
        }
      }
    }

    // Aggregate active dispatched quantities by product & warehouse
    // To support cycle-aware restoration to the original dispatch warehouse
    const activeOutByProductAndWh = new Map<
      string,
      { productId: string; warehouseId: string; quantity: number }
    >();
    for (const out of activeOutMovements) {
      const whId = out.warehouseId || defaultWh.id;
      const key = `${out.productId}__${whId}`;
      const existing = activeOutByProductAndWh.get(key) || {
        productId: out.productId,
        warehouseId: whId,
        quantity: 0,
      };
      existing.quantity = roundStock(existing.quantity + out.quantity);
      activeOutByProductAndWh.set(key, existing);
    }

    // Check net reversible quantity overall
    let totalNetReversible = 0;
    const dispatchedTotalByProduct = new Map<string, number>();
    for (const out of activeOutMovements) {
      const cur = dispatchedTotalByProduct.get(out.productId) || 0;
      dispatchedTotalByProduct.set(out.productId, roundStock(cur + out.quantity));
    }
    for (const [prodId, dispatched] of dispatchedTotalByProduct.entries()) {
      const alreadyRestocked = restockedByProduct.get(prodId) || 0;
      totalNetReversible = roundStock(
        totalNetReversible + Math.max(0, dispatched - alreadyRestocked)
      );
    }

    if (totalNetReversible <= 0) {
      throw new Error(
        `Cannot reverse fulfillment for Invoice ${invoice.invoiceNumber}: All dispatched items have already been returned and restocked via Sales Returns.`
      );
    }

    let totalRestoredCount = 0;
    // Track how much has been restocked per product to offset across warehouse dispatches
    const remainingRestockedToOffset = new Map<string, number>(restockedByProduct);

    for (const entry of activeOutByProductAndWh.values()) {
      const { productId, warehouseId: targetWhId, quantity: dispatchedQty } = entry;
      const alreadyRestocked = remainingRestockedToOffset.get(productId) || 0;
      const restockedOffsetHere = Math.min(dispatchedQty, alreadyRestocked);
      remainingRestockedToOffset.set(
        productId,
        roundStock(alreadyRestocked - restockedOffsetHere)
      );

      const netToRestore = roundStock(Math.max(0, dispatchedQty - restockedOffsetHere));
      if (netToRestore <= 0) {
        continue;
      }

      const product = await tx.product.findUnique({
        where: { id: productId },
      });

      if (!product) {
        throw new Error(
          `Product ID ${productId} referenced by active fulfillment movement not found.`
        );
      }

      // If product has no warehouse records at all, provision opening balance in default warehouse (untracked legacy only)
      const existingWhStocks = await tx.warehouseStock.findMany({ where: { productId } });
      const isTracked = product.trackingMode && product.trackingMode !== "NONE";
      if (existingWhStocks.length === 0 && !isTracked && Number(product.stockQuantity || 0) > 0) {
        await tx.warehouseStock.create({
          data: {
            warehouseId: defaultWh.id,
            productId,
            quantity: Number(product.stockQuantity || 0),
          },
        });
      }

      // Validate product warehouse consistency before restoring
      const consistency = await validateProductWarehouseConsistency(
        productId,
        invoice.businessId,
        tx
      );
      if (!consistency.isConsistent) {
        throw new Error(consistency.error);
      }

      const newStock = roundStock(product.stockQuantity + netToRestore);

      await tx.product.update({
        where: { id: productId },
        data: { stockQuantity: newStock },
      });

      // Restore WarehouseStock
      const ws = await tx.warehouseStock.findUnique({
        where: {
          warehouseId_productId: {
            warehouseId: targetWhId,
            productId,
          },
        },
      });
      const curWhQty = ws ? Number(ws.quantity) : 0;
      const newWhQty = roundStock(curWhQty + netToRestore);

      await tx.warehouseStock.upsert({
        where: {
          warehouseId_productId: {
            warehouseId: targetWhId,
            productId,
          },
        },
        update: { quantity: newWhQty },
        create: {
          warehouseId: targetWhId,
          productId,
          quantity: newWhQty,
        },
      });

      const noteSuffix =
        restockedOffsetHere > 0
          ? ` (${netToRestore} restored; ${restockedOffsetHere} previously returned & restocked)`
          : "";

      await tx.stockMovement.create({
        data: {
          productId,
          warehouseId: targetWhId,
          type: "IN",
          quantity: netToRestore,
          previousStock: product.stockQuantity,
          newStock,
          reference: revRef,
          reason:
            (reason?.trim() || `Fulfillment Reversal: ${invoice.invoiceNumber}`) +
            ` (Invoice ID: ${invoice.id})` +
            noteSuffix,
        },
      });

      totalRestoredCount++;
    }

    await reverseFulfillmentTracking(
      {
        businessId: invoice.businessId,
        invoiceNumber: invoice.invoiceNumber,
        sourceWarehouseId: defaultWh.id,
      },
      tx
    );

    return {
      success: true,
      invoiceNumber: invoice.invoiceNumber,
      restoredCount: totalRestoredCount,
    };
  });
}
