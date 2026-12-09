import { prisma } from "@/lib/prisma";
import type { PrismaClient } from "@prisma/client";
import { validateQuantityForUnit } from "@/lib/invoice-utils";
import {
  processTransferTracking,
  reverseTransferTracking,
  processAdjustmentTracking,
  reverseAdjustmentTracking,
} from "@/lib/tracking";

export interface CreateWarehouseInput {
  businessId: string;
  name: string;
  code?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string;
  status?: "Active" | "Inactive";
  isDefault?: boolean;
  notes?: string | null;
}

export interface UpdateWarehouseInput {
  name?: string;
  code?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string;
  status?: "Active" | "Inactive";
  isDefault?: boolean;
  notes?: string | null;
}

export interface WarehouseReconciliationItem {
  productId: string;
  productName: string;
  sku: string;
  unit: string;
  globalStock: number;
  warehouseStockSum: number;
  difference: number;
  hasNegativeStock: boolean;
  status: "IN_SYNC" | "DISCREPANCY";
  breakdown: Array<{
    warehouseId: string;
    warehouseName: string;
    warehouseCode: string | null;
    quantity: number;
  }>;
}

export interface WarehouseReconciliationSummary {
  isSynchronized: boolean;
  totalProducts: number;
  synchronizedCount: number;
  discrepancyCount: number;
  negativeStockCount: number;
  totalGlobalUnits: number;
  totalWarehouseUnits: number;
  items: WarehouseReconciliationItem[];
  diagnosticMessage: string;
}

export interface WarehouseInitializationResult {
  success: boolean;
  message: string;
  defaultWarehouse: any;
  totalProducts: number;
  initializedCount: number;
  alreadyExistingCount: number;
  skippedCount: number;
  reconciliation: WarehouseReconciliationSummary;
}

// ---------------------------------------------------------------------------
// Transfer Interfaces
// ---------------------------------------------------------------------------
export interface CreateTransferItemInput {
  productId: string;
  quantity: number;
  unit?: string | null;
  notes?: string | null;
  tracking?: {
    batchAllocations?: Array<{ batchId: string; quantity: number }>;
    serialNumbers?: string[];
    serialIds?: string[];
  };
}

export interface CreateTransferInput {
  businessId: string;
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  transferDate?: Date | string;
  reference?: string | null;
  notes?: string | null;
  items: CreateTransferItemInput[];
  itemTracking?: Record<string, { batchAllocations?: Array<{ batchId: string; quantity: number }>; serialNumbers?: string[]; serialIds?: string[] }>;
  confirmImmediately?: boolean;
}

export interface UpdateTransferInput {
  sourceWarehouseId?: string;
  destinationWarehouseId?: string;
  transferDate?: Date | string;
  reference?: string | null;
  notes?: string | null;
  items?: CreateTransferItemInput[];
}

// ---------------------------------------------------------------------------
// Adjustment Interfaces
// ---------------------------------------------------------------------------
export interface CreateAdjustmentInput {
  businessId: string;
  warehouseId: string;
  productId: string;
  adjustmentType?: "Increase" | "Decrease";
  type?: "Increase" | "Decrease";
  quantity: number;
  unit?: string;
  reason: string;
  notes?: string | null;
  adjustmentDate?: Date | string;
  trackingOptions?: {
    batchId?: string;
    batch?: {
      lotNumber: string;
      manufactureDate?: Date | string | null;
      expirationDate?: Date | string | null;
      supplierReference?: string | null;
      notes?: string | null;
    };
    serialNumbers?: string[];
    serialIds?: string[];
  };
}

export interface UpdateAdjustmentInput {
  warehouseId?: string;
  productId?: string;
  adjustmentType?: "Increase" | "Decrease";
  quantity?: number;
  reason?: string;
  notes?: string | null;
  adjustmentDate?: Date | string;
}

function isPrismaClientLike(arg: any): boolean {
  return Boolean(
    arg &&
    typeof arg === "object" &&
    (typeof arg.$transaction === "function" ||
      typeof arg.$executeRaw === "function" ||
      arg.warehouseStockAdjustment ||
      arg.warehouseTransfer ||
      arg.warehouse ||
      arg.product)
  );
}

function getDb(client?: PrismaClient | any) {
  return client || prisma;
}

/**
 * Retrieves or lazily provisions the single Default Warehouse for a business.
 * Ensures the business always has a valid location anchor.
 */
export async function getOrCreateDefaultWarehouse(
  businessId: string,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  // 1. Look for an existing default warehouse
  let defaultWarehouse = await db.warehouse.findFirst({
    where: { businessId, isDefault: true },
  });

  if (defaultWarehouse) {
    return defaultWarehouse;
  }

  // 2. Look for any existing warehouse to elevate to default
  const existingWarehouse = await db.warehouse.findFirst({
    where: { businessId },
    orderBy: { createdAt: "asc" },
  });

  if (existingWarehouse) {
    defaultWarehouse = await db.warehouse.update({
      where: { id: existingWarehouse.id },
      data: { isDefault: true, status: "Active" },
    });
    return defaultWarehouse;
  }

  // 3. Provision the initial "Main Warehouse"
  defaultWarehouse = await db.warehouse.create({
    data: {
      businessId,
      name: "Main Warehouse",
      code: "WH-MAIN",
      address: "Main Business Facility",
      city: "Casablanca",
      country: "Morocco",
      status: "Active",
      isDefault: true,
      notes: "Primary storage facility provisioned automatically.",
    },
  });

  return defaultWarehouse;
}

/**
 * Initializes location-based warehouse stock from legacy Product.stockQuantity.
 *
 * SAFETY INVARIANTS:
 * 1. Non-destructive: Existing Product.stockQuantity is NEVER modified.
 * 2. Idempotent: Can be run multiple times safely; existing WarehouseStock records are preserved.
 * 3. Audit-Clean: Does NOT manufacture artificial StockMovement IN movements.
 * 4. Opening Balances: Treated as snapshot records, not new physical receipts.
 * 5. Unit & Decimal Safe: Preserves floating point quantities (e.g. 2.5 kg).
 */
export async function initializeWarehouseStockFromProducts(
  businessId: string,
  client?: PrismaClient | any
): Promise<WarehouseInitializationResult> {
  const db = getDb(client);

  const defaultWarehouse = await getOrCreateDefaultWarehouse(businessId, db);

  const products = await db.product.findMany({
    where: { businessId },
    orderBy: { createdAt: "asc" },
  });

  let initializedCount = 0;
  let alreadyExistingCount = 0;
  let skippedCount = 0;

  for (const product of products) {
    const existingStock = await db.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: defaultWarehouse.id,
          productId: product.id,
        },
      },
    });

    if (existingStock) {
      alreadyExistingCount++;
      continue;
    }

    // Check all existing warehouse stocks across all locations for this product
    const allWhStocks = await db.warehouseStock.findMany({
      where: { productId: product.id },
    });

    const totalAllocated = allWhStocks.reduce(
      (sum: number, ws: any) => sum + Number(ws.quantity || 0),
      0
    );

    const isTracked = product.trackingMode && product.trackingMode !== "NONE";
    const globalStock = Math.round(Number(product.stockQuantity || 0) * 100) / 100;
    const unallocated = Math.max(0, Math.round((globalStock - totalAllocated) * 100) / 100);

    // Tracked products (BATCH/SERIAL) must NEVER have opening warehouse stock provisioned automatically.
    // Only untracked products with positive unallocated legacy stock can be allocated to default warehouse.
    const initialQty = isTracked ? 0 : unallocated;

    if (initialQty > 0) {
      await db.warehouseStock.create({
        data: {
          warehouseId: defaultWarehouse.id,
          productId: product.id,
          quantity: initialQty,
        },
      });
      initializedCount++;
    } else {
      skippedCount++;
    }
  }

  const reconciliation = await reconcileWarehouseStock(businessId, db);

  return {
    success: true,
    message: `Initialized ${initializedCount} warehouse stock balances for Default Warehouse (${defaultWarehouse.name}). ${alreadyExistingCount} already existed.`,
    defaultWarehouse,
    totalProducts: products.length,
    initializedCount,
    alreadyExistingCount,
    skippedCount,
    reconciliation,
  };
}

/**
 * Reconciles global Product.stockQuantity against the sum of WarehouseStock.quantity.
 * Detects any divergence and negative stock without modifying historical records.
 */
export async function reconcileWarehouseStock(
  businessId: string,
  client?: PrismaClient | any
): Promise<WarehouseReconciliationSummary> {
  const db = getDb(client);

  const products = await db.product.findMany({
    where: { businessId },
    include: {
      warehouseStocks: {
        include: {
          warehouse: {
            select: { id: true, name: true, code: true },
          },
        },
      },
    },
    orderBy: { name: "asc" },
  });

  const items: WarehouseReconciliationItem[] = [];
  let synchronizedCount = 0;
  let discrepancyCount = 0;
  let negativeStockCount = 0;
  let totalGlobalUnits = 0;
  let totalWarehouseUnits = 0;

  for (const product of products) {
    const globalStock = Math.round(Number(product.stockQuantity || 0) * 100) / 100;
    const warehouseStockSum = Math.round(
      (product.warehouseStocks || []).reduce(
        (sum: number, ws: any) => sum + Number(ws.quantity || 0),
        0
      ) * 100
    ) / 100;

    const hasNeg =
      globalStock < -0.0001 ||
      (product.warehouseStocks || []).some((ws: any) => Number(ws.quantity || 0) < -0.0001);

    if (hasNeg) {
      negativeStockCount++;
    }

    const diff = Math.round((globalStock - warehouseStockSum) * 100) / 100;
    const isSync = Math.abs(diff) < 0.0001;

    if (isSync) {
      synchronizedCount++;
    } else {
      discrepancyCount++;
    }

    totalGlobalUnits = Math.round((totalGlobalUnits + globalStock) * 100) / 100;
    totalWarehouseUnits = Math.round((totalWarehouseUnits + warehouseStockSum) * 100) / 100;

    items.push({
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      unit: product.unit,
      globalStock,
      warehouseStockSum,
      difference: diff,
      hasNegativeStock: hasNeg,
      status: isSync ? "IN_SYNC" : "DISCREPANCY",
      breakdown: (product.warehouseStocks || []).map((ws: any) => ({
        warehouseId: ws.warehouseId,
        warehouseName: ws.warehouse?.name || "Unknown",
        warehouseCode: ws.warehouse?.code || null,
        quantity: Math.round(Number(ws.quantity || 0) * 100) / 100,
      })),
    });
  }

  const isSynchronized = discrepancyCount === 0 && negativeStockCount === 0;

  let diagnosticMessage = "All catalog products match their location stock distributions.";
  if (discrepancyCount > 0) {
    diagnosticMessage = `${discrepancyCount} product(s) have unallocated or mismatched balances between global and warehouse locations. Operations for affected products are guarded.`;
  } else if (negativeStockCount > 0) {
    diagnosticMessage = `${negativeStockCount} product(s) possess negative stock balances requiring audit review.`;
  }

  return {
    isSynchronized,
    totalProducts: products.length,
    synchronizedCount,
    discrepancyCount,
    negativeStockCount,
    totalGlobalUnits,
    totalWarehouseUnits,
    items,
    diagnosticMessage,
  };
}

/**
 * Validates that a specific product's global stock strictly matches the sum of its
 * location balances before allowing warehouse-level transfers or adjustments.
 */
export async function validateProductWarehouseConsistency(
  productId: string,
  businessId: string,
  client?: PrismaClient | any
): Promise<{
  isConsistent: boolean;
  globalStock: number;
  warehouseSum: number;
  difference: number;
  error?: string;
}> {
  const db = getDb(client);

  const product = await db.product.findUnique({
    where: { id: productId },
    include: { warehouseStocks: true },
  });

  if (!product || product.businessId !== businessId) {
    return {
      isConsistent: false,
      globalStock: 0,
      warehouseSum: 0,
      difference: 0,
      error: "Product not found or belongs to a different business profile.",
    };
  }

  const globalStock = Math.round(Number(product.stockQuantity || 0) * 100) / 100;
  const warehouseSum = Math.round(
    (product.warehouseStocks || []).reduce(
      (sum: number, ws: any) => sum + Number(ws.quantity || 0),
      0
    ) * 100
  ) / 100;

  const diff = Math.round((globalStock - warehouseSum) * 100) / 100;
  const isConsistent = Math.abs(diff) < 0.0001;

  return {
    isConsistent,
    globalStock,
    warehouseSum,
    difference: diff,
    error: isConsistent
      ? undefined
      : `Cannot execute warehouse operation for "${product.name}" (${product.sku}): Global stock (${globalStock} ${product.unit}) does not match total warehouse stock (${warehouseSum} ${product.unit}). Difference: ${diff > 0 ? "+" : ""}${diff} ${product.unit}. Resolve discrepancy via reconciliation first.`,
  };
}

/**
 * Lists all warehouses for a business with aggregated metrics.
 */
export async function listWarehouses(
  businessId: string,
  filters?: { search?: string; status?: string },
  client?: PrismaClient | any
) {
  const db = getDb(client);

  const whereClause: any = { businessId };
  if (filters?.status && filters.status !== "ALL") {
    whereClause.status = filters.status;
  }
  if (filters?.search && filters.search.trim()) {
    const term = filters.search.trim();
    whereClause.OR = [
      { name: { contains: term } },
      { code: { contains: term } },
      { city: { contains: term } },
      { address: { contains: term } },
    ];
  }

  const warehouses = await db.warehouse.findMany({
    where: whereClause,
    include: {
      stocks: {
        select: {
          productId: true,
          quantity: true,
        },
      },
    },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });

  return warehouses.map((wh: any) => {
    const totalItems = wh.stocks ? wh.stocks.length : 0;
    const totalQuantity = (wh.stocks || []).reduce(
      (sum: number, s: any) => sum + Number(s.quantity || 0),
      0
    );
    return {
      id: wh.id,
      businessId: wh.businessId,
      name: wh.name,
      code: wh.code,
      address: wh.address,
      city: wh.city,
      country: wh.country,
      status: wh.status,
      isDefault: wh.isDefault,
      notes: wh.notes,
      totalItems,
      totalQuantity: Math.round(totalQuantity * 100) / 100,
      createdAt: wh.createdAt,
      updatedAt: wh.updatedAt,
    };
  });
}

/**
 * Retrieves a single warehouse by ID along with its product stock breakdown.
 */
export async function getWarehouse(
  warehouseId: string,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  const warehouse = await db.warehouse.findUnique({
    where: { id: warehouseId },
    include: {
      stocks: {
        include: {
          product: {
            select: {
              id: true,
              name: true,
              sku: true,
              category: true,
              unit: true,
              sellingPrice: true,
              purchaseCost: true,
              stockQuantity: true,
              status: true,
            },
          },
        },
        orderBy: { product: { name: "asc" } },
      },
    },
  });

  if (!warehouse) return null;

  const totalQuantity = (warehouse.stocks || []).reduce(
    (sum: number, s: any) => sum + Number(s.quantity || 0),
    0
  );
  const totalValue = (warehouse.stocks || []).reduce(
    (sum: number, s: any) =>
      sum + Number(s.quantity || 0) * Number(s.product?.purchaseCost || 0),
    0
  );

  return {
    ...warehouse,
    totalItems: warehouse.stocks?.length || 0,
    totalQuantity: Math.round(totalQuantity * 100) / 100,
    totalValue: Math.round(totalValue * 100) / 100,
  };
}

/**
 * Creates a new warehouse for a business.
 */
export async function createWarehouse(
  data: CreateWarehouseInput,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  const cleanName = String(data.name || "").trim();
  if (!cleanName) {
    throw new Error("Warehouse name is required.");
  }

  const cleanCode = data.code ? String(data.code).trim().toUpperCase() : null;

  // Validate duplicate code
  if (cleanCode) {
    const existingCode = await db.warehouse.findFirst({
      where: {
        businessId: data.businessId,
        code: cleanCode,
      },
    });
    if (existingCode) {
      throw new Error(`Warehouse with code "${cleanCode}" already exists for this business.`);
    }
  }

  // Count existing warehouses
  const count = await db.warehouse.count({
    where: { businessId: data.businessId },
  });

  // If first warehouse or explicitly requested as default
  const isDefault = count === 0 ? true : Boolean(data.isDefault);

  if (isDefault) {
    // Unset other defaults for this business
    await db.warehouse.updateMany({
      where: { businessId: data.businessId, isDefault: true },
      data: { isDefault: false },
    });
  }

  const warehouse = await db.warehouse.create({
    data: {
      businessId: data.businessId,
      name: cleanName,
      code: cleanCode,
      address: data.address?.trim() || null,
      city: data.city?.trim() || null,
      country: data.country?.trim() || "Morocco",
      status: data.status || "Active",
      isDefault,
      notes: data.notes?.trim() || null,
    },
  });

  return warehouse;
}

/**
 * Updates an existing warehouse.
 */
export async function updateWarehouse(
  id: string,
  data: UpdateWarehouseInput,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  const existing = await db.warehouse.findUnique({
    where: { id },
  });

  if (!existing) {
    throw new Error("Warehouse not found.");
  }

  const cleanName = data.name !== undefined ? String(data.name).trim() : existing.name;
  if (!cleanName) {
    throw new Error("Warehouse name cannot be empty.");
  }

  let cleanCode = existing.code;
  if (data.code !== undefined) {
    cleanCode = data.code ? String(data.code).trim().toUpperCase() : null;
    if (cleanCode && cleanCode !== existing.code) {
      const duplicate = await db.warehouse.findFirst({
        where: {
          businessId: existing.businessId,
          code: cleanCode,
          id: { not: id },
        },
      });
      if (duplicate) {
        throw new Error(`Warehouse with code "${cleanCode}" already exists.`);
      }
    }
  }

  // Guard: Default warehouse cannot be deactivated
  if (data.status === "Inactive" && existing.isDefault) {
    throw new Error(
      "The default warehouse cannot be deactivated. Designate another warehouse as default first."
    );
  }

  // Guard: Default warehouse cannot be unset without setting another
  if (data.isDefault === false && existing.isDefault) {
    throw new Error(
      "A business must always have a default warehouse. Designate another warehouse as default instead."
    );
  }

  if (data.isDefault === true && !existing.isDefault) {
    // Demote current default
    await db.warehouse.updateMany({
      where: { businessId: existing.businessId, isDefault: true },
      data: { isDefault: false },
    });
  }

  const updated = await db.warehouse.update({
    where: { id },
    data: {
      name: cleanName,
      code: cleanCode,
      address: data.address !== undefined ? data.address?.trim() || null : existing.address,
      city: data.city !== undefined ? data.city?.trim() || null : existing.city,
      country: data.country !== undefined ? data.country?.trim() || "Morocco" : existing.country,
      status: data.status !== undefined ? data.status : existing.status,
      isDefault: data.isDefault !== undefined ? data.isDefault : existing.isDefault,
      notes: data.notes !== undefined ? data.notes?.trim() || null : existing.notes,
    },
  });

  return updated;
}

/**
 * Sets a specific warehouse as default and activates it.
 */
export async function setDefaultWarehouse(
  businessId: string,
  warehouseId: string,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  const target = await db.warehouse.findUnique({
    where: { id: warehouseId },
  });

  if (!target || target.businessId !== businessId) {
    throw new Error("Warehouse not found for this business.");
  }

  await db.warehouse.updateMany({
    where: { businessId, isDefault: true },
    data: { isDefault: false },
  });

  const updated = await db.warehouse.update({
    where: { id: warehouseId },
    data: { isDefault: true, status: "Active" },
  });

  return updated;
}

/**
 * Deletes a warehouse safely with strict historical preservation guards:
 * 1. Default warehouse cannot be deleted.
 * 2. Warehouses with active stock balances cannot be deleted.
 * 3. Warehouses with historical transfers or adjustments cannot be deleted.
 */
export async function deleteWarehouse(
  id: string,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  const warehouse = await db.warehouse.findUnique({
    where: { id },
    include: {
      stocks: true,
    },
  });

  if (!warehouse) {
    throw new Error("Warehouse not found.");
  }

  if (warehouse.isDefault) {
    throw new Error(
      "Cannot delete the default warehouse. Designate another warehouse as default first."
    );
  }

  const nonZeroStock = (warehouse.stocks || []).some(
    (s: any) => Math.abs(Number(s.quantity || 0)) > 0.0001
  );
  if (nonZeroStock) {
    throw new Error(
      "Cannot delete warehouse with non-zero stock balances. Please reassign or adjust stock to zero first."
    );
  }

  // Check if warehouse has transfer history
  if (db.warehouseTransfer) {
    const transferCount = await db.warehouseTransfer.count({
      where: {
        OR: [{ sourceWarehouseId: id }, { destinationWarehouseId: id }],
      },
    });
    if (transferCount > 0) {
      throw new Error(
        `Cannot delete warehouse with ${transferCount} transfer history records. Deactivate the warehouse instead to preserve audit records.`
      );
    }
  }

  // Check if warehouse has adjustment history
  if (db.warehouseStockAdjustment) {
    const adjustmentCount = await db.warehouseStockAdjustment.count({
      where: { warehouseId: id },
    });
    if (adjustmentCount > 0) {
      throw new Error(
        `Cannot delete warehouse with ${adjustmentCount} stock adjustment history records. Deactivate the warehouse instead to preserve audit records.`
      );
    }
  }

  // Remove zero-quantity stock placeholder records then delete warehouse
  await db.warehouseStock.deleteMany({
    where: { warehouseId: id },
  });

  await db.warehouse.delete({
    where: { id },
  });

  return { success: true, message: `Warehouse "${warehouse.name}" deleted successfully.` };
}

// ===========================================================================
// PHASE 8 STEP 4.2: WAREHOUSE TRANSFERS
// ===========================================================================

/**
 * Generates the next sequential warehouse transfer identifier (e.g. WTR-00001).
 */
export async function generateNextTransferNumber(
  businessId: string,
  client?: PrismaClient | any
): Promise<string> {
  const db = getDb(client);

  if (!db.warehouseTransfer) return "WTR-00001";

  const transfers = await db.warehouseTransfer.findMany({
    where: { businessId },
    select: { transferNumber: true },
  });

  let maxNum = 0;
  for (const t of transfers) {
    const match = t.transferNumber.match(/^WTR-(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }

  return `WTR-${String(maxNum + 1).padStart(5, "0")}`;
}

/**
 * Creates a new draft warehouse transfer order.
 */
export async function createWarehouseTransfer(
  data: CreateTransferInput,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  if (data.sourceWarehouseId === data.destinationWarehouseId) {
    throw new Error("Source and destination warehouses must be different locations.");
  }

  const [sourceWh, destWh] = await Promise.all([
    db.warehouse.findUnique({ where: { id: data.sourceWarehouseId } }),
    db.warehouse.findUnique({ where: { id: data.destinationWarehouseId } }),
  ]);

  if (!sourceWh || sourceWh.businessId !== data.businessId) {
    throw new Error("Source warehouse not found or belongs to a different business.");
  }
  if (!destWh || destWh.businessId !== data.businessId) {
    throw new Error("Destination warehouse not found or belongs to a different business.");
  }

  if (sourceWh.status === "Inactive") {
    throw new Error(`Source warehouse "${sourceWh.name}" is Inactive. Transfers from inactive locations are blocked.`);
  }
  if (destWh.status === "Inactive") {
    throw new Error(`Destination warehouse "${destWh.name}" is Inactive. Transfers to inactive locations are blocked.`);
  }

  if (!data.items || data.items.length === 0) {
    throw new Error("Warehouse transfer requires at least one product line item.");
  }

  // Validate items
  const validatedItems: Array<{ productId: string; quantity: number; unit: string; notes?: string | null }> = [];
  const seenProductIds = new Set<string>();

  for (const item of data.items) {
    if (!item.productId) throw new Error("Product ID is required for transfer item.");
    if (seenProductIds.has(item.productId)) {
      throw new Error("Duplicate product line detected in transfer. Combine quantities into a single item line.");
    }
    seenProductIds.add(item.productId);

    const product = await db.product.findUnique({
      where: { id: item.productId },
      include: { warehouseStocks: true },
    });

    if (!product || product.businessId !== data.businessId) {
      throw new Error(`Product not found or belongs to another business profile.`);
    }

    const qty = Number(item.quantity);
    const qtyCheck = validateQuantityForUnit(qty, product.unit);
    if (!qtyCheck.valid) {
      throw new Error(`Invalid transfer quantity for "${product.name}": ${qtyCheck.error}`);
    }

    // Consistency check: Global stock vs warehouse sum
    const consistency = await validateProductWarehouseConsistency(product.id, data.businessId, db);
    if (!consistency.isConsistent) {
      throw new Error(consistency.error);
    }

    // Check source warehouse available stock
    const sourceStockRecord = product.warehouseStocks.find((ws: any) => ws.warehouseId === data.sourceWarehouseId);
    const availableQty = sourceStockRecord ? Number(sourceStockRecord.quantity || 0) : 0;
    if (qty > availableQty) {
      throw new Error(
        `Insufficient stock in source warehouse "${sourceWh.name}" for "${product.name}". Available: ${availableQty} ${product.unit}, Requested: ${qty} ${product.unit}.`
      );
    }

    const trackingInfo = item.tracking || (data.itemTracking ? data.itemTracking[item.productId] : undefined);
    let itemNotes = item.notes?.trim() || null;
    if (trackingInfo && (trackingInfo.batchAllocations?.length || trackingInfo.serialIds?.length || trackingInfo.serialNumbers?.length)) {
      itemNotes = JSON.stringify({
        note: itemNotes || "",
        tracking: trackingInfo,
      });
    }

    validatedItems.push({
      productId: product.id,
      quantity: Math.round(qty * 100) / 100,
      unit: product.unit,
      notes: itemNotes,
    });
  }

  const transferNumber = await generateNextTransferNumber(data.businessId, db);

  const transfer = await db.warehouseTransfer.create({
    data: {
      businessId: data.businessId,
      transferNumber,
      sourceWarehouseId: data.sourceWarehouseId,
      destinationWarehouseId: data.destinationWarehouseId,
      status: "Draft",
      transferDate: data.transferDate ? new Date(data.transferDate) : new Date(),
      reference: data.reference?.trim() || null,
      notes: data.notes?.trim() || null,
      items: {
        create: validatedItems.map((vi) => ({
          productId: vi.productId,
          quantity: vi.quantity,
          unit: vi.unit,
          notes: vi.notes,
        })),
      },
    },
    include: {
      items: {
        include: { product: true },
      },
      sourceWarehouse: true,
      destinationWarehouse: true,
    },
  });

  if (data.confirmImmediately) {
    const confirmed = await confirmWarehouseTransfer(transfer.id, data.itemTracking, db);
    return confirmed;
  }

  return transfer;
}

/**
 * Confirms a draft warehouse transfer atomically.
 *
 * CRITICAL INVARIANTS:
 * 1. Decrements source WarehouseStock.
 * 2. Increments destination WarehouseStock.
 * 3. Product.stockQuantity is strictly PRESERVED (no global inventory change).
 * 4. Checks pre-flight consistency with global stock.
 * 5. Idempotent: cannot re-confirm an already confirmed transfer.
 */
export async function confirmWarehouseTransfer(
  transferId: string,
  clientOrOptions?: PrismaClient | any,
  optionsOrClient?: any
) {
  let client: any = undefined;
  let itemTracking: Record<string, { batchAllocations?: Array<{ batchId: string; quantity: number }>; serialNumbers?: string[]; serialIds?: string[] }> | undefined = undefined;

  if (isPrismaClientLike(clientOrOptions)) {
    client = clientOrOptions;
    if (optionsOrClient && typeof optionsOrClient === "object") {
      itemTracking = optionsOrClient.itemTracking;
    }
  } else if (isPrismaClientLike(optionsOrClient)) {
    client = optionsOrClient;
    if (clientOrOptions && typeof clientOrOptions === "object") {
      itemTracking = clientOrOptions.itemTracking;
    }
  } else if (clientOrOptions && typeof clientOrOptions === "object") {
    itemTracking = clientOrOptions.itemTracking;
    if (isPrismaClientLike(clientOrOptions.client)) {
      client = clientOrOptions.client;
    }
  }
  const db = getDb(client);

  return await db.$transaction(async (tx: any) => {
    const transfer = await tx.warehouseTransfer.findUnique({
      where: { id: transferId },
      include: {
        items: {
          include: { product: true },
        },
        sourceWarehouse: true,
        destinationWarehouse: true,
      },
    });

    if (!transfer) {
      throw new Error("Warehouse transfer not found.");
    }

    if (transfer.status === "Confirmed") {
      throw new Error(`Warehouse transfer "${transfer.transferNumber}" is already confirmed.`);
    }
    if (transfer.status === "Reversed") {
      throw new Error(`Cannot confirm reversed transfer "${transfer.transferNumber}".`);
    }
    if (transfer.status === "Cancelled") {
      throw new Error(`Cannot confirm cancelled transfer "${transfer.transferNumber}".`);
    }

    if (transfer.sourceWarehouse.status === "Inactive") {
      throw new Error(`Source warehouse "${transfer.sourceWarehouse.name}" is Inactive.`);
    }
    if (transfer.destinationWarehouse.status === "Inactive") {
      throw new Error(`Destination warehouse "${transfer.destinationWarehouse.name}" is Inactive.`);
    }

    for (const item of transfer.items) {
      const qty = Number(item.quantity);

      // Verify consistency between global and location totals
      const consistency = await validateProductWarehouseConsistency(item.productId, transfer.businessId, tx);
      if (!consistency.isConsistent) {
        throw new Error(consistency.error);
      }

      // Check and decrement source stock
      const sourceStock = await tx.warehouseStock.findUnique({
        where: {
          warehouseId_productId: {
            warehouseId: transfer.sourceWarehouseId,
            productId: item.productId,
          },
        },
      });

      const currentSourceQty = sourceStock ? Number(sourceStock.quantity || 0) : 0;
      if (qty > currentSourceQty) {
        throw new Error(
          `Insufficient stock in source warehouse "${transfer.sourceWarehouse.name}" for "${item.product.name}". Available: ${currentSourceQty} ${item.unit}, Required: ${qty} ${item.unit}.`
        );
      }

      const newSourceQty = Math.round((currentSourceQty - qty) * 100) / 100;
      await tx.warehouseStock.update({
        where: { id: sourceStock.id },
        data: { quantity: newSourceQty },
      });

      // Increment destination stock (create if does not exist)
      const destStock = await tx.warehouseStock.findUnique({
        where: {
          warehouseId_productId: {
            warehouseId: transfer.destinationWarehouseId,
            productId: item.productId,
          },
        },
      });

      if (destStock) {
        const newDestQty = Math.round((Number(destStock.quantity || 0) + qty) * 100) / 100;
        await tx.warehouseStock.update({
          where: { id: destStock.id },
          data: { quantity: newDestQty },
        });
      } else {
        await tx.warehouseStock.create({
          data: {
            warehouseId: transfer.destinationWarehouseId,
            productId: item.productId,
            quantity: qty,
          },
        });
      }

      // Process Batch & Serial Tracking
      let trackingForProduct = itemTracking
        ? itemTracking[item.productId] || itemTracking[item.id]
        : undefined;

      if (!trackingForProduct && item.notes) {
        try {
          const parsed = JSON.parse(item.notes);
          if (parsed && typeof parsed === "object") {
            if (parsed.tracking) {
              trackingForProduct = parsed.tracking;
            } else if (parsed.batchAllocations || parsed.serialIds || parsed.serialNumbers) {
              trackingForProduct = parsed;
            }
          }
        } catch {}
      }

      await processTransferTracking(
        {
          businessId: transfer.businessId,
          productId: item.productId,
          sourceWarehouseId: transfer.sourceWarehouseId,
          destinationWarehouseId: transfer.destinationWarehouseId,
          quantity: qty,
          transferNumber: transfer.transferNumber,
          batchAllocations: trackingForProduct?.batchAllocations,
          serialNumbers: trackingForProduct?.serialNumbers,
          serialIds: trackingForProduct?.serialIds,
        },
        tx
      );

      // Note: Product.stockQuantity is deliberately NOT modified (internal location reallocation)
    }

    const updated = await tx.warehouseTransfer.update({
      where: { id: transferId },
      data: {
        status: "Confirmed",
        confirmedAt: new Date(),
      },
      include: {
        items: {
          include: { product: true },
        },
        sourceWarehouse: true,
        destinationWarehouse: true,
      },
    });

    return updated;
  });
}

/**
 * Reverses a confirmed warehouse transfer.
 * Restores original quantities to source warehouse and deducts from destination warehouse.
 * Global Product.stockQuantity remains completely unchanged.
 */
export async function reverseWarehouseTransfer(
  transferId: string,
  reasonOrClient?: string | PrismaClient | any,
  clientArg?: PrismaClient | any
) {
  let reason: string | undefined = undefined;
  let client: any = undefined;

  if (typeof reasonOrClient === "string") {
    reason = reasonOrClient;
    client = clientArg;
  } else if (reasonOrClient && (reasonOrClient.$transaction || reasonOrClient.warehouseTransfer)) {
    client = reasonOrClient;
  } else {
    client = clientArg;
  }

  const db = getDb(client);

  return await db.$transaction(async (tx: any) => {
    const transfer = await tx.warehouseTransfer.findUnique({
      where: { id: transferId },
      include: {
        items: {
          include: { product: true },
        },
        sourceWarehouse: true,
        destinationWarehouse: true,
      },
    });

    if (!transfer) {
      throw new Error("Warehouse transfer not found.");
    }

    if (transfer.status === "Reversed") {
      throw new Error(`Warehouse transfer "${transfer.transferNumber}" is already reversed.`);
    }
    if (transfer.status !== "Confirmed") {
      throw new Error(`Only Confirmed transfers can be reversed. Current status: ${transfer.status}`);
    }

    // Verify destination warehouse has sufficient stock for reversal
    for (const item of transfer.items) {
      const qty = Number(item.quantity);

      const destStock = await tx.warehouseStock.findUnique({
        where: {
          warehouseId_productId: {
            warehouseId: transfer.destinationWarehouseId,
            productId: item.productId,
          },
        },
      });

      const currentDestQty = destStock ? Number(destStock.quantity || 0) : 0;
      if (qty > currentDestQty) {
        throw new Error(
          `Cannot reverse transfer "${transfer.transferNumber}": Destination warehouse "${transfer.destinationWarehouse.name}" has insufficient stock for "${item.product.name}" (available: ${currentDestQty} ${item.unit}, required to return: ${qty} ${item.unit}).`
        );
      }

      // Deduct from destination
      const newDestQty = Math.round((currentDestQty - qty) * 100) / 100;
      await tx.warehouseStock.update({
        where: { id: destStock.id },
        data: { quantity: newDestQty },
      });

      // Restore to source
      const sourceStock = await tx.warehouseStock.findUnique({
        where: {
          warehouseId_productId: {
            warehouseId: transfer.sourceWarehouseId,
            productId: item.productId,
          },
        },
      });

      if (sourceStock) {
        const newSourceQty = Math.round((Number(sourceStock.quantity || 0) + qty) * 100) / 100;
        await tx.warehouseStock.update({
          where: { id: sourceStock.id },
          data: { quantity: newSourceQty },
        });
      } else {
        await tx.warehouseStock.create({
          data: {
            warehouseId: transfer.sourceWarehouseId,
            productId: item.productId,
            quantity: qty,
          },
        });
      }
    }

    // Reverse Batch & Serial tracking
    await reverseTransferTracking(
      {
        businessId: transfer.businessId,
        transferNumber: transfer.transferNumber,
        sourceWarehouseId: transfer.sourceWarehouseId,
        destinationWarehouseId: transfer.destinationWarehouseId,
      },
      tx
    );

    const updatedNotes = reason
      ? transfer.notes
        ? `${transfer.notes} | Reversal Reason: ${reason}`
        : `Reversal Reason: ${reason}`
      : transfer.notes;

    const updated = await tx.warehouseTransfer.update({
      where: { id: transferId },
      data: {
        status: "Reversed",
        reversedAt: new Date(),
        notes: updatedNotes,
      },
      include: {
        items: {
          include: { product: true },
        },
        sourceWarehouse: true,
        destinationWarehouse: true,
      },
    });

    return updated;
  });
}

/**
 * Cancels a draft warehouse transfer without modifying stock.
 */
export async function cancelWarehouseTransfer(
  transferId: string,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  const transfer = await db.warehouseTransfer.findUnique({
    where: { id: transferId },
  });

  if (!transfer) {
    throw new Error("Warehouse transfer not found.");
  }

  if (transfer.status === "Confirmed") {
    throw new Error("Cannot cancel a Confirmed transfer. Use the Reverse Transfer action instead.");
  }
  if (transfer.status === "Reversed") {
    throw new Error("Cannot cancel a Reversed transfer.");
  }
  if (transfer.status === "Cancelled") {
    throw new Error("Transfer is already cancelled.");
  }

  const updated = await db.warehouseTransfer.update({
    where: { id: transferId },
    data: { status: "Cancelled" },
    include: {
      items: { include: { product: true } },
      sourceWarehouse: true,
      destinationWarehouse: true,
    },
  });

  return updated;
}

/**
 * Deletes a draft or cancelled warehouse transfer.
 */
export async function deleteWarehouseTransfer(
  transferId: string,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  const transfer = await db.warehouseTransfer.findUnique({
    where: { id: transferId },
  });

  if (!transfer) {
    throw new Error("Warehouse transfer not found.");
  }

  if (transfer.status === "Confirmed" || transfer.status === "Reversed") {
    throw new Error(
      `Cannot delete ${transfer.status.toLowerCase()} warehouse transfer "${transfer.transferNumber}". Audit records must be preserved.`
    );
  }

  await db.warehouseTransfer.delete({
    where: { id: transferId },
  });

  return { success: true, message: `Transfer "${transfer.transferNumber}" deleted successfully.` };
}

/**
 * Lists warehouse transfers for a business with optional filtering.
 */
export async function listWarehouseTransfers(
  businessId: string,
  filters?: { status?: string; warehouseId?: string; search?: string },
  client?: PrismaClient | any
) {
  const db = getDb(client);

  if (!db.warehouseTransfer) return [];

  const whereClause: any = { businessId };
  if (filters?.status && filters.status !== "ALL") {
    whereClause.status = filters.status;
  }
  if (filters?.warehouseId) {
    whereClause.OR = [
      { sourceWarehouseId: filters.warehouseId },
      { destinationWarehouseId: filters.warehouseId },
    ];
  }
  if (filters?.search && filters.search.trim()) {
    const term = filters.search.trim();
    whereClause.OR = [
      { transferNumber: { contains: term } },
      { reference: { contains: term } },
      { notes: { contains: term } },
      { sourceWarehouse: { name: { contains: term } } },
      { destinationWarehouse: { name: { contains: term } } },
    ];
  }

  return await db.warehouseTransfer.findMany({
    where: whereClause,
    include: {
      items: {
        include: {
          product: {
            select: { id: true, name: true, sku: true, unit: true, trackingMode: true, trackingAllocated: true },
          },
        },
      },
      sourceWarehouse: { select: { id: true, name: true, code: true, city: true } },
      destinationWarehouse: { select: { id: true, name: true, code: true, city: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Retrieves a single warehouse transfer by ID.
 */
export async function getWarehouseTransfer(
  transferId: string,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  if (!db.warehouseTransfer) return null;

  const transfer = await db.warehouseTransfer.findUnique({
    where: { id: transferId },
    include: {
      items: {
        include: {
          product: {
            select: { id: true, name: true, sku: true, unit: true, category: true, trackingMode: true, trackingAllocated: true },
          },
        },
      },
      sourceWarehouse: true,
      destinationWarehouse: true,
    },
  });

  if (!transfer) return null;

  const normalizedItems = transfer.items.map((it: any) => {
    let cleanNotes = it.notes;
    let tracking: any = null;
    if (it.notes && it.notes.startsWith("{")) {
      try {
        const parsed = JSON.parse(it.notes);
        if (parsed && typeof parsed === "object") {
          if (parsed.tracking) {
            tracking = parsed.tracking;
            cleanNotes = parsed.note || null;
          } else if (parsed.batchAllocations || parsed.serialIds || parsed.serialNumbers) {
            tracking = parsed;
            cleanNotes = null;
          }
        }
      } catch {}
    }
    return {
      ...it,
      notes: cleanNotes,
      tracking,
    };
  });

  return {
    ...transfer,
    items: normalizedItems,
  };
}

/**
 * Updates draft tracking allocations on a warehouse transfer without confirming it.
 */
export async function updateWarehouseTransferTracking(
  transferId: string,
  itemTracking: Record<string, { batchAllocations?: Array<{ batchId: string; quantity: number }>; serialNumbers?: string[]; serialIds?: string[] }>,
  client?: PrismaClient | any
) {
  const db = getDb(client);
  const transfer = await db.warehouseTransfer.findUnique({
    where: { id: transferId },
    include: { items: true },
  });

  if (!transfer) throw new Error("Warehouse transfer not found.");
  if (transfer.status !== "Draft") {
    throw new Error("Only Draft warehouse transfers can have tracking allocations updated.");
  }

  for (const it of transfer.items) {
    const tracking = itemTracking[it.productId] || itemTracking[it.id];
    if (tracking) {
      let existingNote = it.notes || "";
      if (existingNote.startsWith("{")) {
        try {
          const parsed = JSON.parse(existingNote);
          if (parsed && typeof parsed === "object" && "note" in parsed) {
            existingNote = parsed.note;
          }
        } catch {}
      }

      const newNotes = JSON.stringify({
        note: existingNote,
        tracking,
      });

      await db.warehouseTransferItem.update({
        where: { id: it.id },
        data: { notes: newNotes },
      });
    }
  }

  return await getWarehouseTransfer(transferId, db);
}

// ===========================================================================
// PHASE 8 STEP 4.2: WAREHOUSE STOCK ADJUSTMENTS
// ===========================================================================

/**
 * Generates the next sequential stock adjustment identifier (e.g. ADJ-00001).
 */
export async function generateNextAdjustmentNumber(
  businessId: string,
  client?: PrismaClient | any
): Promise<string> {
  const db = getDb(client);

  if (!db.warehouseStockAdjustment) return "ADJ-00001";

  const adjustments = await db.warehouseStockAdjustment.findMany({
    where: { businessId },
    select: { adjustmentNumber: true },
  });

  let maxNum = 0;
  for (const a of adjustments) {
    const match = a.adjustmentNumber.match(/^ADJ-(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }

  return `ADJ-${String(maxNum + 1).padStart(5, "0")}`;
}

/**
 * Creates a new draft stock adjustment record.
 */
export async function createWarehouseStockAdjustment(
  data: CreateAdjustmentInput,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  const warehouse = await db.warehouse.findUnique({
    where: { id: data.warehouseId },
  });
  if (!warehouse || warehouse.businessId !== data.businessId) {
    throw new Error("Warehouse not found or belongs to another business profile.");
  }
  if (warehouse.status === "Inactive") {
    throw new Error(`Warehouse "${warehouse.name}" is Inactive. Stock adjustments on inactive locations are prohibited.`);
  }

  const product = await db.product.findUnique({
    where: { id: data.productId },
    include: { warehouseStocks: true },
  });
  if (!product || product.businessId !== data.businessId) {
    throw new Error("Product not found or belongs to another business profile.");
  }

  const adjType = data.adjustmentType || (data as any).type;
  if (adjType !== "Increase" && adjType !== "Decrease") {
    throw new Error("Adjustment type must be either 'Increase' or 'Decrease'.");
  }

  const qty = Number(data.quantity);
  const qtyCheck = validateQuantityForUnit(qty, product.unit);
  if (!qtyCheck.valid) {
    throw new Error(`Invalid adjustment quantity: ${qtyCheck.error}`);
  }

  const cleanReason = String(data.reason || "").trim();
  if (!cleanReason) {
    throw new Error("Adjustment reason is required.");
  }

  // Pre-flight consistency check
  const consistency = await validateProductWarehouseConsistency(product.id, data.businessId, db);
  if (!consistency.isConsistent) {
    throw new Error(consistency.error);
  }

  // If decreasing, verify warehouse and global stock sufficiency
  if (adjType === "Decrease") {
    const whStock = product.warehouseStocks.find((ws: any) => ws.warehouseId === data.warehouseId);
    const availableWhStock = whStock ? Number(whStock.quantity || 0) : 0;
    if (qty > availableWhStock) {
      throw new Error(
        `Insufficient stock in warehouse "${warehouse.name}" for "${product.name}". Available: ${availableWhStock} ${product.unit}, Decrease requested: ${qty} ${product.unit}. Negative inventory is prevented.`
      );
    }
    if (qty > Number(product.stockQuantity || 0)) {
      throw new Error(
        `Insufficient global stock for "${product.name}". Global available: ${product.stockQuantity} ${product.unit}, Decrease requested: ${qty} ${product.unit}.`
      );
    }
  }

  const adjustmentNumber = await generateNextAdjustmentNumber(data.businessId, db);

  let notesToStore = data.notes?.trim() || null;
  if (data.trackingOptions && Object.keys(data.trackingOptions).length > 0) {
    notesToStore = JSON.stringify({
      note: notesToStore || "",
      tracking: data.trackingOptions,
    });
  }

  const adjustment = await db.warehouseStockAdjustment.create({
    data: {
      businessId: data.businessId,
      adjustmentNumber,
      warehouseId: data.warehouseId,
      productId: data.productId,
      adjustmentType: adjType,
      quantity: Math.round(qty * 100) / 100,
      unit: product.unit,
      reason: cleanReason,
      notes: notesToStore,
      status: "Draft",
      adjustmentDate: data.adjustmentDate ? new Date(data.adjustmentDate) : new Date(),
    },
    include: {
      warehouse: true,
      product: true,
    },
  });

  return adjustment;
}

/**
 * Confirms a draft stock adjustment atomically.
 * Updates location WarehouseStock, global Product.stockQuantity, and logs an audit-compliant StockMovement.
 */
export async function confirmWarehouseStockAdjustment(
  adjustmentId: string,
  clientOrOptions?: PrismaClient | any,
  optionsOrClient?: any
) {
  let client: any = undefined;
  let trackingOptions: any = undefined;
  if (isPrismaClientLike(clientOrOptions)) {
    client = clientOrOptions;
    if (optionsOrClient && typeof optionsOrClient === "object") trackingOptions = optionsOrClient;
  } else if (isPrismaClientLike(optionsOrClient)) {
    client = optionsOrClient;
    if (clientOrOptions && typeof clientOrOptions === "object") trackingOptions = clientOrOptions;
  } else if (clientOrOptions && typeof clientOrOptions === "object") {
    trackingOptions = clientOrOptions;
    if (isPrismaClientLike(clientOrOptions.client)) {
      client = clientOrOptions.client;
    }
  }
  const db = getDb(client);

  return await db.$transaction(async (tx: any) => {
    const adjustment = await tx.warehouseStockAdjustment.findUnique({
      where: { id: adjustmentId },
      include: {
        warehouse: true,
        product: true,
      },
    });

    if (!adjustment) {
      throw new Error("Stock adjustment record not found.");
    }

    if (adjustment.status === "Confirmed") {
      throw new Error(`Stock adjustment "${adjustment.adjustmentNumber}" is already confirmed.`);
    }
    if (adjustment.status === "Reversed") {
      throw new Error(`Cannot confirm reversed stock adjustment "${adjustment.adjustmentNumber}".`);
    }
    if (adjustment.status === "Cancelled") {
      throw new Error(`Cannot confirm cancelled stock adjustment "${adjustment.adjustmentNumber}".`);
    }

    if (adjustment.warehouse.status === "Inactive") {
      throw new Error(`Warehouse "${adjustment.warehouse.name}" is Inactive. Confirming adjustments on inactive locations is blocked.`);
    }

    const qty = Number(adjustment.quantity);
    const product = adjustment.product;
    const currentGlobalStock = Math.round(Number(product.stockQuantity || 0) * 100) / 100;

    // Verify consistency
    const consistency = await validateProductWarehouseConsistency(product.id, adjustment.businessId, tx);
    if (!consistency.isConsistent) {
      throw new Error(consistency.error);
    }

    const whStock = await tx.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: adjustment.warehouseId,
          productId: adjustment.productId,
        },
      },
    });

    const currentWhQty = whStock ? Number(whStock.quantity || 0) : 0;

    let newWhQty = currentWhQty;
    let newGlobalStock = currentGlobalStock;
    let movementType = "IN";

    if (adjustment.adjustmentType === "Increase") {
      newWhQty = Math.round((currentWhQty + qty) * 100) / 100;
      newGlobalStock = Math.round((currentGlobalStock + qty) * 100) / 100;
      movementType = "IN";
    } else {
      // Decrease
      if (qty > currentWhQty) {
        throw new Error(
          `Insufficient location stock in "${adjustment.warehouse.name}" for "${product.name}". Available: ${currentWhQty} ${adjustment.unit}, Decrease: ${qty} ${adjustment.unit}.`
        );
      }
      if (qty > currentGlobalStock) {
        throw new Error(
          `Insufficient global stock for "${product.name}". Available: ${currentGlobalStock} ${adjustment.unit}, Decrease: ${qty} ${adjustment.unit}.`
        );
      }
      newWhQty = Math.round((currentWhQty - qty) * 100) / 100;
      newGlobalStock = Math.round((currentGlobalStock - qty) * 100) / 100;
      movementType = "OUT";
    }

    // 1. Update WarehouseStock
    if (whStock) {
      await tx.warehouseStock.update({
        where: { id: whStock.id },
        data: { quantity: newWhQty },
      });
    } else {
      await tx.warehouseStock.create({
        data: {
          warehouseId: adjustment.warehouseId,
          productId: adjustment.productId,
          quantity: newWhQty,
        },
      });
    }

    // 2. Update Product global stock
    const updatedProduct = await tx.product.update({
      where: { id: product.id },
      data: { stockQuantity: newGlobalStock },
    });

    // 3. Record Audit-Compliant Global StockMovement
    const movement = await tx.stockMovement.create({
      data: {
        productId: product.id,
        type: movementType,
        quantity: qty,
        previousStock: currentGlobalStock,
        newStock: newGlobalStock,
        reference: adjustment.adjustmentNumber,
        reason: `Warehouse Stock Adjustment (${adjustment.warehouse.name}): ${adjustment.reason}`,
      },
    });

    // Process Batch & Serial Tracking
    let resolvedTracking = trackingOptions;
    if (!resolvedTracking && adjustment.notes) {
      try {
        const parsed = JSON.parse(adjustment.notes);
        if (parsed && typeof parsed === "object") {
          resolvedTracking = parsed.tracking || parsed;
        }
      } catch {}
    }

    await processAdjustmentTracking(
      {
        businessId: adjustment.businessId,
        productId: product.id,
        warehouseId: adjustment.warehouseId,
        adjustmentType: adjustment.adjustmentType as any,
        quantity: qty,
        adjustmentNumber: adjustment.adjustmentNumber,
        stockMovementId: movement.id,
        batchId: resolvedTracking?.batchId,
        batch: resolvedTracking?.batch,
        serialNumbers: resolvedTracking?.serialNumbers,
        serialIds: resolvedTracking?.serialIds,
      },
      tx
    );

    // 4. Update Adjustment record
    const updatedAdjustment = await tx.warehouseStockAdjustment.update({
      where: { id: adjustmentId },
      data: {
        status: "Confirmed",
        confirmedAt: new Date(),
      },
      include: {
        warehouse: true,
        product: true,
      },
    });

    return {
      adjustment: updatedAdjustment,
      product: updatedProduct,
      stockMovement: movement,
    };
  });
}

/**
 * Reverses a confirmed stock adjustment with a compensating movement.
 */
export async function reverseWarehouseStockAdjustment(
  adjustmentId: string,
  reasonOrClient?: string | PrismaClient | any,
  clientArg?: PrismaClient | any
) {
  let reason: string | undefined = undefined;
  let client: any = undefined;

  if (typeof reasonOrClient === "string") {
    reason = reasonOrClient;
    client = clientArg;
  } else if (isPrismaClientLike(reasonOrClient)) {
    client = reasonOrClient;
    reason = typeof clientArg === "string" ? clientArg : undefined;
  } else {
    client = clientArg;
  }

  const db = getDb(client);

  return await db.$transaction(async (tx: any) => {
    const adjustment = await tx.warehouseStockAdjustment.findUnique({
      where: { id: adjustmentId },
      include: {
        warehouse: true,
        product: true,
      },
    });

    if (!adjustment) {
      throw new Error("Stock adjustment record not found.");
    }

    const cleanReason = String(reason || "").trim();
    if (!cleanReason) {
      throw new Error("A valid reason is required to reverse a stock adjustment.");
    }

    if (adjustment.status === "Reversed") {
      throw new Error(`Stock adjustment "${adjustment.adjustmentNumber}" is already reversed.`);
    }
    if (adjustment.status !== "Confirmed") {
      throw new Error(`Only Confirmed adjustments can be reversed. Current status: ${adjustment.status}`);
    }

    const qty = Number(adjustment.quantity);
    const product = adjustment.product;
    const currentGlobalStock = Math.round(Number(product.stockQuantity || 0) * 100) / 100;

    const whStock = await tx.warehouseStock.findUnique({
      where: {
        warehouseId_productId: {
          warehouseId: adjustment.warehouseId,
          productId: adjustment.productId,
        },
      },
    });

    const currentWhQty = whStock ? Number(whStock.quantity || 0) : 0;

    let newWhQty = currentWhQty;
    let newGlobalStock = currentGlobalStock;
    let compensatingType = "OUT";

    if (adjustment.adjustmentType === "Increase") {
      // Reversing an Increase means deducting the added quantity
      if (qty > currentWhQty) {
        throw new Error(
          `Cannot reverse adjustment "${adjustment.adjustmentNumber}": Insufficient location stock in "${adjustment.warehouse.name}" for "${product.name}" (available: ${currentWhQty} ${adjustment.unit}, required: ${qty} ${adjustment.unit}).`
        );
      }
      if (qty > currentGlobalStock) {
        throw new Error(
          `Cannot reverse adjustment "${adjustment.adjustmentNumber}": Insufficient global stock for "${product.name}" (available: ${currentGlobalStock} ${adjustment.unit}, required: ${qty} ${adjustment.unit}).`
        );
      }
      newWhQty = Math.round((currentWhQty - qty) * 100) / 100;
      newGlobalStock = Math.round((currentGlobalStock - qty) * 100) / 100;
      compensatingType = "OUT";
    } else {
      // Reversing a Decrease means restoring the deducted quantity
      newWhQty = Math.round((currentWhQty + qty) * 100) / 100;
      newGlobalStock = Math.round((currentGlobalStock + qty) * 100) / 100;
      compensatingType = "IN";
    }

    // 1. Update location stock
    if (whStock) {
      await tx.warehouseStock.update({
        where: { id: whStock.id },
        data: { quantity: newWhQty },
      });
    } else {
      await tx.warehouseStock.create({
        data: {
          warehouseId: adjustment.warehouseId,
          productId: adjustment.productId,
          quantity: newWhQty,
        },
      });
    }

    // 2. Update global stock
    const updatedProduct = await tx.product.update({
      where: { id: product.id },
      data: { stockQuantity: newGlobalStock },
    });

    // 3. Record Compensating StockMovement
    const movement = await tx.stockMovement.create({
      data: {
        productId: product.id,
        type: compensatingType,
        quantity: qty,
        previousStock: currentGlobalStock,
        newStock: newGlobalStock,
        reference: `REV-${adjustment.adjustmentNumber}`,
        reason: `Reversal of Adjustment ${adjustment.adjustmentNumber}${reason ? ` (${reason})` : ""}`,
      },
    });

    // 4. Update Adjustment status
    // Reverse Batch & Serial tracking
    await reverseAdjustmentTracking(
      {
        businessId: adjustment.businessId,
        adjustmentNumber: adjustment.adjustmentNumber,
        warehouseId: adjustment.warehouseId,
      },
      tx
    );

    const updatedNotes = reason
      ? adjustment.notes
        ? `${adjustment.notes} | Reversal: ${reason}`
        : `Reversal: ${reason}`
      : adjustment.notes;

    const updatedAdjustment = await tx.warehouseStockAdjustment.update({
      where: { id: adjustmentId },
      data: {
        status: "Reversed",
        reversedAt: new Date(),
        notes: updatedNotes,
      },
      include: {
        warehouse: true,
        product: true,
      },
    });

    return {
      adjustment: updatedAdjustment,
      product: updatedProduct,
      compensatingMovement: movement,
    };
  });
}

/**
 * Cancels a draft stock adjustment.
 */
export async function cancelWarehouseStockAdjustment(
  adjustmentId: string,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  const adjustment = await db.warehouseStockAdjustment.findUnique({
    where: { id: adjustmentId },
  });

  if (!adjustment) {
    throw new Error("Stock adjustment record not found.");
  }

  if (adjustment.status === "Confirmed") {
    throw new Error("Cannot cancel a Confirmed adjustment. Use Reverse Adjustment instead.");
  }
  if (adjustment.status === "Reversed") {
    throw new Error("Cannot cancel a Reversed adjustment.");
  }
  if (adjustment.status === "Cancelled") {
    throw new Error("Adjustment is already cancelled.");
  }

  return await db.warehouseStockAdjustment.update({
    where: { id: adjustmentId },
    data: { status: "Cancelled" },
    include: { warehouse: true, product: true },
  });
}

/**
 * Deletes a draft or cancelled stock adjustment.
 */
export async function deleteWarehouseStockAdjustment(
  adjustmentId: string,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  const adjustment = await db.warehouseStockAdjustment.findUnique({
    where: { id: adjustmentId },
  });

  if (!adjustment) {
    throw new Error("Stock adjustment record not found.");
  }

  if (adjustment.status === "Confirmed" || adjustment.status === "Reversed") {
    throw new Error(
      `Cannot delete ${adjustment.status.toLowerCase()} stock adjustment "${adjustment.adjustmentNumber}". Historical audit records must be preserved.`
    );
  }

  await db.warehouseStockAdjustment.delete({
    where: { id: adjustmentId },
  });

  return { success: true, message: `Adjustment "${adjustment.adjustmentNumber}" deleted successfully.` };
}

/**
 * Lists stock adjustments for a business with optional filtering.
 */
export async function listWarehouseStockAdjustments(
  businessId: string,
  filters?: { status?: string; warehouseId?: string; productId?: string; type?: string; search?: string },
  client?: PrismaClient | any
) {
  const db = getDb(client);

  if (!db.warehouseStockAdjustment) return [];

  const whereClause: any = { businessId };
  if (filters?.status && filters.status !== "ALL") {
    whereClause.status = filters.status;
  }
  if (filters?.warehouseId) {
    whereClause.warehouseId = filters.warehouseId;
  }
  if (filters?.productId) {
    whereClause.productId = filters.productId;
  }
  if (filters?.type && filters.type !== "ALL") {
    whereClause.adjustmentType = filters.type;
  }
  if (filters?.search && filters.search.trim()) {
    const term = filters.search.trim();
    whereClause.OR = [
      { adjustmentNumber: { contains: term } },
      { reason: { contains: term } },
      { notes: { contains: term } },
      { product: { name: { contains: term } } },
      { product: { sku: { contains: term } } },
      { warehouse: { name: { contains: term } } },
    ];
  }

  return await db.warehouseStockAdjustment.findMany({
    where: whereClause,
    include: {
      warehouse: { select: { id: true, name: true, code: true, city: true } },
      product: { select: { id: true, name: true, sku: true, unit: true, category: true, stockQuantity: true, trackingMode: true, trackingAllocated: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Retrieves a single stock adjustment by ID.
 */
export async function getWarehouseStockAdjustment(
  adjustmentId: string,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  if (!db.warehouseStockAdjustment) return null;

  const adjustment = await db.warehouseStockAdjustment.findUnique({
    where: { id: adjustmentId },
    include: {
      warehouse: true,
      product: true,
    },
  });

  if (!adjustment) return null;

  let cleanNotes = adjustment.notes;
  let tracking: any = null;
  if (adjustment.notes && adjustment.notes.startsWith("{")) {
    try {
      const parsed = JSON.parse(adjustment.notes);
      if (parsed && typeof parsed === "object") {
        if (parsed.tracking) {
          tracking = parsed.tracking;
          cleanNotes = parsed.note || null;
        } else if (parsed.batchId || parsed.serialIds || parsed.serialNumbers || parsed.batch) {
          tracking = parsed;
          cleanNotes = null;
        }
      }
    } catch {}
  }

  return {
    ...adjustment,
    notes: cleanNotes,
    tracking,
  };
}
