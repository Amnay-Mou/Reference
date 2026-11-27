import { prisma } from "@/lib/prisma";
import type { PrismaClient } from "@prisma/client";
import { isCountBasedUnit, validateQuantityForUnit } from "@/lib/invoice-utils";
import { roundStock } from "@/lib/fulfillment";

export type TrackingMode = "NONE" | "BATCH" | "SERIAL";

function getDb(client?: PrismaClient | any) {
  return client || prisma;
}

export interface BatchAllocationInput {
  batchId?: string;
  lotNumber?: string;
  quantity: number;
  manufactureDate?: Date | string | null;
  expirationDate?: Date | string | null;
  supplierReference?: string | null;
  notes?: string | null;
}

export interface OpeningAllocationInput {
  productId: string;
  businessId: string;
  trackingMode: TrackingMode;
  warehouseAllocations: Array<{
    warehouseId: string;
    batches?: Array<{
      lotNumber: string;
      quantity: number;
      manufactureDate?: Date | string | null;
      expirationDate?: Date | string | null;
      supplierReference?: string | null;
      notes?: string | null;
    }>;
    serials?: string[];
  }>;
}

export interface TrackingConsistencyResult {
  isConsistent: boolean;
  trackingMode: TrackingMode;
  trackingAllocated: boolean;
  globalStock: number;
  warehouseSum: number;
  warehouseBreakdown: Array<{
    warehouseId: string;
    warehouseName: string;
    warehouseStock: number;
    trackedQuantity: number;
    difference: number;
    status: "IN_SYNC" | "DISCREPANCY";
  }>;
  errors: string[];
}

/**
 * Checks whether a batch is already expired.
 */
export function isBatchExpired(batch: { expirationDate?: Date | string | null }): boolean {
  if (!batch.expirationDate) return false;
  const exp = new Date(batch.expirationDate).getTime();
  return exp < Date.now();
}

/**
 * Checks whether a batch is expiring within threshold days.
 */
export function isBatchExpiringSoon(
  batch: { expirationDate?: Date | string | null },
  thresholdDays: number = 30
): boolean {
  if (!batch.expirationDate) return false;
  const exp = new Date(batch.expirationDate).getTime();
  const now = Date.now();
  const thresholdMs = thresholdDays * 24 * 60 * 60 * 1000;
  return exp >= now && exp <= now + thresholdMs;
}

/**
 * Validates and configures a product's tracking mode.
 * Enforces count-based unit rules for SERIAL mode.
 */
export async function setProductTrackingMode(
  productId: string,
  businessId: string,
  trackingMode: TrackingMode,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  const product = await db.product.findUnique({
    where: { id: productId },
    include: {
      warehouseStocks: true,
      inventoryBatches: true,
      inventorySerials: true,
    },
  });

  if (!product || product.businessId !== businessId) {
    throw new Error("Product not found or belongs to a different business profile.");
  }

  if (trackingMode === "SERIAL") {
    if (!isCountBasedUnit(product.unit)) {
      throw new Error(
        `Cannot enable SERIAL tracking for "${product.name}" (${product.sku}): Unit "${product.unit}" is a continuous measurement unit. SERIAL tracking requires discrete count-based units (e.g. Pcs, Units, Box).`
      );
    }
  }

  // Prevent changing mode if active tracked batches or serials exist without resolution
  if (product.trackingMode !== trackingMode && product.trackingMode !== "NONE") {
    const hasBatchesWithStock = await db.warehouseBatchStock.findFirst({
      where: {
        batch: { productId },
        quantity: { gt: 0 },
      },
    });
    const hasAvailableSerials = await db.inventorySerial.findFirst({
      where: {
        productId,
        status: "Available",
      },
    });

    if (hasBatchesWithStock || hasAvailableSerials) {
      throw new Error(
        `Cannot switch tracking mode from ${product.trackingMode} to ${trackingMode} for "${product.name}": Active tracked inventory exists. Please reconcile or consume all tracked items before altering tracking mode.`
      );
    }
  }

  const hasExistingStock = Number(product.stockQuantity || 0) > 0;
  const needsAllocation = trackingMode !== "NONE" && hasExistingStock;

  const updated = await db.product.update({
    where: { id: productId },
    data: {
      trackingMode,
      trackingAllocated: trackingMode === "NONE" ? false : !needsAllocation,
    },
  });

  return {
    success: true,
    product: updated,
    requiresAllocation: needsAllocation,
  };
}

/**
 * Explicit, audited opening traceability allocation process for products with existing stock.
 */
export async function allocateOpeningTracking(
  input: OpeningAllocationInput,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  return await db.$transaction(async (tx: any) => {
    const product = await tx.product.findUnique({
      where: { id: input.productId },
      include: {
        warehouseStocks: true,
      },
    });

    if (!product || product.businessId !== input.businessId) {
      throw new Error("Product not found for opening tracking allocation.");
    }

    if (product.trackingAllocated) {
      throw new Error(
        `Opening tracking has already been allocated for product "${product.name}". Use Stock Adjustments to modify balances.`
      );
    }

    if (input.trackingMode === "SERIAL" && !isCountBasedUnit(product.unit)) {
      throw new Error(
        `SERIAL tracking requires count-based units. "${product.unit}" is invalid.`
      );
    }

    // Verify each warehouse allocation exactly matches WarehouseStock.quantity
    for (const alloc of input.warehouseAllocations) {
      const ws = product.warehouseStocks.find((w: any) => w.warehouseId === alloc.warehouseId);
      const whStockQty = ws ? Number(ws.quantity || 0) : 0;

      if (input.trackingMode === "BATCH") {
        if (!alloc.batches || alloc.batches.length === 0) {
          if (whStockQty > 0) {
            throw new Error(
              `Warehouse allocation missing batches for warehouse ${alloc.warehouseId}. Required quantity: ${whStockQty}.`
            );
          }
          continue;
        }

        let allocatedTotal = 0;
        const seenLots = new Set<string>();
        for (const b of alloc.batches) {
          if (!b.lotNumber || !b.lotNumber.trim()) {
            throw new Error("Batch lot number cannot be empty.");
          }
          const normLot = b.lotNumber.trim();
          if (seenLots.has(normLot)) {
            throw new Error(`Duplicate lot number "${normLot}" in allocation.`);
          }
          seenLots.add(normLot);

          if (b.quantity <= 0) {
            throw new Error(`Batch quantity must be greater than zero for lot "${normLot}".`);
          }

          if (isCountBasedUnit(product.unit)) {
            const val = validateQuantityForUnit(b.quantity, product.unit);
            if (!val.valid) {
              throw new Error(`Invalid quantity for lot "${normLot}": ${val.error}`);
            }
          }

          allocatedTotal = roundStock(allocatedTotal + b.quantity);
        }

        if (Math.abs(allocatedTotal - whStockQty) > 0.0001) {
          throw new Error(
            `Allocated batch total (${allocatedTotal} ${product.unit}) does not match warehouse stock (${whStockQty} ${product.unit}) for warehouse ${alloc.warehouseId}.`
          );
        }

        // Persist batches and warehouse batch stocks
        for (const b of alloc.batches) {
          const normLot = b.lotNumber.trim();
          let batch = await tx.inventoryBatch.findUnique({
            where: {
              productId_lotNumber: {
                productId: product.id,
                lotNumber: normLot,
              },
            },
          });

          if (!batch) {
            batch = await tx.inventoryBatch.create({
              data: {
                businessId: product.businessId,
                productId: product.id,
                lotNumber: normLot,
                manufactureDate: b.manufactureDate ? new Date(b.manufactureDate) : null,
                expirationDate: b.expirationDate ? new Date(b.expirationDate) : null,
                supplierReference: b.supplierReference?.trim() || null,
                notes: b.notes?.trim() || null,
              },
            });
          }

          await tx.warehouseBatchStock.upsert({
            where: {
              warehouseId_batchId: {
                warehouseId: alloc.warehouseId,
                batchId: batch.id,
              },
            },
            create: {
              warehouseId: alloc.warehouseId,
              batchId: batch.id,
              quantity: b.quantity,
            },
            update: {
              quantity: { increment: b.quantity },
            },
          });

          await tx.inventoryTrackingEvent.create({
            data: {
              businessId: product.businessId,
              productId: product.id,
              warehouseId: alloc.warehouseId,
              batchId: batch.id,
              action: "OPENING_ALLOCATION",
              quantity: b.quantity,
              notes: "Opening traceability allocation",
            },
          });
        }
      } else if (input.trackingMode === "SERIAL") {
        const serials = alloc.serials || [];
        if (serials.length !== whStockQty) {
          throw new Error(
            `Serial count (${serials.length}) does not match warehouse stock quantity (${whStockQty}) for warehouse ${alloc.warehouseId}.`
          );
        }

        const seenSerials = new Set<string>();
        for (const sn of serials) {
          if (!sn || !sn.trim()) {
            throw new Error("Serial number cannot be empty.");
          }
          const normSn = sn.trim();
          if (seenSerials.has(normSn)) {
            throw new Error(`Duplicate serial number "${normSn}" in allocation.`);
          }
          seenSerials.add(normSn);

          // Check if serial already exists
          const existing = await tx.inventorySerial.findUnique({
            where: {
              productId_serialNumber: {
                productId: product.id,
                serialNumber: normSn,
              },
            },
          });

          if (existing) {
            throw new Error(
              `Serial number "${normSn}" already exists for product "${product.name}".`
            );
          }

          const createdSerial = await tx.inventorySerial.create({
            data: {
              businessId: product.businessId,
              productId: product.id,
              serialNumber: normSn,
              warehouseId: alloc.warehouseId,
              status: "Available",
            },
          });

          await tx.inventoryTrackingEvent.create({
            data: {
              businessId: product.businessId,
              productId: product.id,
              warehouseId: alloc.warehouseId,
              serialId: createdSerial.id,
              action: "OPENING_ALLOCATION",
              quantity: 1,
              notes: "Opening traceability allocation",
            },
          });
        }
      }
    }

    const updatedProduct = await tx.product.update({
      where: { id: product.id },
      data: {
        trackingMode: input.trackingMode,
        trackingAllocated: true,
      },
    });

    return {
      success: true,
      product: updatedProduct,
    };
  });
}

/**
 * Validates tracking consistency:
 * 1. Global Product.stockQuantity == SUM(WarehouseStock.quantity)
 * 2. If BATCH and trackingAllocated: WarehouseStock.quantity == SUM(WarehouseBatchStock.quantity) per warehouse
 * 3. If SERIAL and trackingAllocated: WarehouseStock.quantity == COUNT(Available serials) per warehouse
 */
export async function validateProductTrackingConsistency(
  productId: string,
  businessId: string,
  client?: PrismaClient | any
): Promise<TrackingConsistencyResult> {
  const db = getDb(client);

  const product = await db.product.findUnique({
    where: { id: productId },
    include: {
      warehouseStocks: {
        include: { warehouse: true },
      },
    },
  });

  if (!product || product.businessId !== businessId) {
    return {
      isConsistent: false,
      trackingMode: "NONE",
      trackingAllocated: false,
      globalStock: 0,
      warehouseSum: 0,
      warehouseBreakdown: [],
      errors: ["Product not found or belongs to a different business."],
    };
  }

  const globalStock = roundStock(Number(product.stockQuantity || 0));
  const warehouseSum = roundStock(
    (product.warehouseStocks || []).reduce(
      (sum: number, ws: any) => sum + Number(ws.quantity || 0),
      0
    )
  );

  const errors: string[] = [];
  if (Math.abs(globalStock - warehouseSum) > 0.0001) {
    errors.push(
      `Global stock (${globalStock} ${product.unit}) does not match warehouse stock sum (${warehouseSum} ${product.unit}).`
    );
  }

  const trackingMode = (product.trackingMode as TrackingMode) || "NONE";
  const trackingAllocated = Boolean(product.trackingAllocated);

  const breakdown: TrackingConsistencyResult["warehouseBreakdown"] = [];

  for (const ws of product.warehouseStocks || []) {
    const whStock = roundStock(Number(ws.quantity || 0));
    let trackedQty = whStock; // For NONE mode, trackedQty matches whStock

    if (trackingMode === "BATCH" && trackingAllocated) {
      const batchStocks = await db.warehouseBatchStock.findMany({
        where: {
          warehouseId: ws.warehouseId,
          batch: { productId },
        },
      });
      trackedQty = roundStock(
        batchStocks.reduce((sum: number, bs: any) => sum + Number(bs.quantity || 0), 0)
      );

      if (Math.abs(whStock - trackedQty) > 0.0001) {
        errors.push(
          `Warehouse "${ws.warehouse.name}": Warehouse stock (${whStock} ${product.unit}) does not match sum of batch stock (${trackedQty} ${product.unit}).`
        );
      }
    } else if (trackingMode === "SERIAL" && trackingAllocated) {
      const availableSerialsCount = await db.inventorySerial.count({
        where: {
          productId,
          warehouseId: ws.warehouseId,
          status: "Available",
        },
      });
      trackedQty = availableSerialsCount;

      if (whStock !== availableSerialsCount) {
        errors.push(
          `Warehouse "${ws.warehouse.name}": Warehouse stock (${whStock} ${product.unit}) does not match available serial count (${availableSerialsCount}).`
        );
      }
    }

    const diff = roundStock(whStock - trackedQty);
    breakdown.push({
      warehouseId: ws.warehouseId,
      warehouseName: ws.warehouse.name,
      warehouseStock: whStock,
      trackedQuantity: trackedQty,
      difference: diff,
      status: Math.abs(diff) < 0.0001 ? "IN_SYNC" : "DISCREPANCY",
    });
  }

  return {
    isConsistent: errors.length === 0,
    trackingMode,
    trackingAllocated,
    globalStock,
    warehouseSum,
    warehouseBreakdown: breakdown,
    errors,
  };
}

/**
 * Retrieves available batches for a product in a warehouse.
 */
export async function getAvailableBatches(
  productId: string,
  warehouseId: string,
  client?: PrismaClient | any,
  includeExpired: boolean = false
) {
  const db = getDb(client);

  const batchStocks = await db.warehouseBatchStock.findMany({
    where: {
      warehouseId,
      batch: { productId },
      quantity: { gt: 0 },
    },
    include: {
      batch: true,
    },
    orderBy: {
      batch: { expirationDate: "asc" }, // FEFO: First Expired, First Out
    },
  });

  const now = Date.now();
  return batchStocks.map((bs: any) => {
    const isExpired = bs.batch.expirationDate
      ? new Date(bs.batch.expirationDate).getTime() < now
      : false;
    const isExpiringSoon = isBatchExpiringSoon(bs.batch, 30);

    return {
      id: bs.batch.id,
      lotNumber: bs.batch.lotNumber,
      quantity: Number(bs.quantity),
      manufactureDate: bs.batch.manufactureDate,
      expirationDate: bs.batch.expirationDate,
      supplierReference: bs.batch.supplierReference,
      notes: bs.batch.notes,
      isExpired,
      isExpiringSoon,
      isEligible: includeExpired || !isExpired,
    };
  });
}

/**
 * Retrieves available serial numbers for a product in a warehouse.
 */
export async function getAvailableSerials(
  productId: string,
  warehouseId: string,
  client?: PrismaClient | any
) {
  const db = getDb(client);

  return await db.inventorySerial.findMany({
    where: {
      productId,
      warehouseId,
      status: "Available",
    },
    include: {
      batch: true,
    },
    orderBy: { serialNumber: "asc" },
  });
}

/**
 * Complete traceability audit event history for a batch.
 */
export async function getBatchTraceability(batchId: string, client?: PrismaClient | any) {
  const db = getDb(client);

  const batch = await db.inventoryBatch.findUnique({
    where: { id: batchId },
    include: {
      product: true,
      warehouseStocks: {
        include: { warehouse: true },
      },
      trackingEvents: {
        include: {
          warehouse: true,
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  return batch;
}

/**
 * Complete traceability audit event history for a serial.
 */
export async function getSerialTraceability(serialId: string, client?: PrismaClient | any) {
  const db = getDb(client);

  const serial = await db.inventorySerial.findUnique({
    where: { id: serialId },
    include: {
      product: true,
      warehouse: true,
      batch: true,
      trackingEvents: {
        include: {
          warehouse: true,
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  return serial;
}

/**
 * Search traceability across SKU, lot number, serial number, warehouse, and source documents.
 */
export async function searchTraceability(
  query: {
    businessId: string;
    search?: string;
    productId?: string;
    warehouseId?: string;
  },
  client?: PrismaClient | any
) {
  const db = getDb(client);
  const term = query.search?.trim();

  const whereEvent: any = {
    businessId: query.businessId,
  };
  if (query.productId) whereEvent.productId = query.productId;
  if (query.warehouseId) whereEvent.warehouseId = query.warehouseId;
  if (term) {
    whereEvent.OR = [
      { sourceRef: { contains: term } },
      { notes: { contains: term } },
      { batch: { lotNumber: { contains: term } } },
      { serial: { serialNumber: { contains: term } } },
      { product: { sku: { contains: term } } },
      { product: { name: { contains: term } } },
    ];
  }

  const events = await db.inventoryTrackingEvent.findMany({
    where: whereEvent,
    include: {
      product: true,
      warehouse: true,
      batch: true,
      serial: true,
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return events;
}

// ---------------------------------------------------------------------------
// Document Integration Handlers
// ---------------------------------------------------------------------------

/**
 * Goods Receiving (GRN) Traceability Integration
 */
export async function processGrnItemTracking(
  params: {
    businessId: string;
    productId: string;
    warehouseId: string;
    quantity: number;
    condition: "Good" | "Damaged" | "Defective";
    grnNumber: string;
    stockMovementId?: string;
    batch?: {
      lotNumber: string;
      manufactureDate?: Date | string | null;
      expirationDate?: Date | string | null;
      supplierReference?: string | null;
      notes?: string | null;
    };
    serials?: string[];
  },
  tx: any
) {
  const product = await tx.product.findUnique({ where: { id: params.productId } });
  if (!product || product.trackingMode === "NONE") return;

  const isSaleable = params.condition === "Good";

  if (product.trackingMode === "BATCH") {
    if (!params.batch || !params.batch.lotNumber?.trim()) {
      if (product.trackingAllocated) {
        throw new Error(
          `Cannot receive "${product.name}" (${product.sku}): Product is BATCH-tracked and requires a valid lot number.`
        );
      }
      return;
    }

    const normLot = params.batch.lotNumber.trim();
    let batch = await tx.inventoryBatch.findUnique({
      where: {
        productId_lotNumber: {
          productId: product.id,
          lotNumber: normLot,
        },
      },
    });

    if (!batch) {
      batch = await tx.inventoryBatch.create({
        data: {
          businessId: params.businessId,
          productId: product.id,
          lotNumber: normLot,
          manufactureDate: params.batch.manufactureDate ? new Date(params.batch.manufactureDate) : null,
          expirationDate: params.batch.expirationDate ? new Date(params.batch.expirationDate) : null,
          supplierReference: params.batch.supplierReference?.trim() || null,
          notes: params.batch.notes?.trim() || null,
        },
      });
    }

    if (isSaleable) {
      await tx.warehouseBatchStock.upsert({
        where: {
          warehouseId_batchId: {
            warehouseId: params.warehouseId,
            batchId: batch.id,
          },
        },
        create: {
          warehouseId: params.warehouseId,
          batchId: batch.id,
          quantity: params.quantity,
        },
        update: {
          quantity: { increment: params.quantity },
        },
      });
    }

    await tx.inventoryTrackingEvent.create({
      data: {
        businessId: params.businessId,
        productId: product.id,
        warehouseId: params.warehouseId,
        batchId: batch.id,
        action: isSaleable ? "RECEIVE" : "RECEIVE_DAMAGED",
        quantity: params.quantity,
        sourceRef: params.grnNumber,
        stockMovementId: params.stockMovementId,
        notes: `GRN ${params.grnNumber} receipt (${params.condition})`,
      },
    });
  } else if (product.trackingMode === "SERIAL") {
    const serialList = params.serials || [];
    if (serialList.length === 0 && !product.trackingAllocated) {
      return;
    }

    if (serialList.length !== params.quantity) {
      throw new Error(
        `Cannot receive "${product.name}" (${product.sku}): SERIAL tracking requires exactly ${params.quantity} serial numbers (received ${serialList.length}).`
      );
    }

    const seen = new Set<string>();
    for (const sn of serialList) {
      const normSn = sn.trim();
      if (!normSn) throw new Error("Serial number cannot be blank.");
      if (seen.has(normSn)) throw new Error(`Duplicate serial number "${normSn}" in GRN receipt.`);
      seen.add(normSn);

      const existing = await tx.inventorySerial.findUnique({
        where: {
          productId_serialNumber: {
            productId: product.id,
            serialNumber: normSn,
          },
        },
      });

      if (existing) {
        if (existing.status === "Available") {
          throw new Error(
            `Serial "${normSn}" already exists and is marked Available in warehouse.`
          );
        }
        // Update existing serial if previously returned/cancelled
        await tx.inventorySerial.update({
          where: { id: existing.id },
          data: {
            warehouseId: isSaleable ? params.warehouseId : null,
            status: isSaleable ? "Available" : "Damaged",
          },
        });

        await tx.inventoryTrackingEvent.create({
          data: {
            businessId: params.businessId,
            productId: product.id,
            warehouseId: params.warehouseId,
            serialId: existing.id,
            action: isSaleable ? "RECEIVE" : "RECEIVE_DAMAGED",
            quantity: 1,
            sourceRef: params.grnNumber,
            stockMovementId: params.stockMovementId,
            notes: `GRN ${params.grnNumber} receipt (${params.condition})`,
          },
        });
      } else {
        const createdSerial = await tx.inventorySerial.create({
          data: {
            businessId: params.businessId,
            productId: product.id,
            serialNumber: normSn,
            warehouseId: isSaleable ? params.warehouseId : null,
            status: isSaleable ? "Available" : "Damaged",
          },
        });

        await tx.inventoryTrackingEvent.create({
          data: {
            businessId: params.businessId,
            productId: product.id,
            warehouseId: params.warehouseId,
            serialId: createdSerial.id,
            action: isSaleable ? "RECEIVE" : "RECEIVE_DAMAGED",
            quantity: 1,
            sourceRef: params.grnNumber,
            stockMovementId: params.stockMovementId,
            notes: `GRN ${params.grnNumber} receipt (${params.condition})`,
          },
        });
      }
    }
  }
}

/**
 * Reverses GRN tracked items cleanly.
 */
export async function reverseGrnTracking(
  params: {
    businessId: string;
    grnNumber: string;
  },
  tx: any
) {
  const events = await tx.inventoryTrackingEvent.findMany({
    where: {
      businessId: params.businessId,
      sourceRef: params.grnNumber,
      action: "RECEIVE",
    },
    include: {
      batch: true,
      serial: true,
    },
  });

  for (const ev of events) {
    if (ev.batchId && ev.warehouseId) {
      const bs = await tx.warehouseBatchStock.findUnique({
        where: {
          warehouseId_batchId: {
            warehouseId: ev.warehouseId,
            batchId: ev.batchId,
          },
        },
      });

      if (bs) {
        const newQty = roundStock(Math.max(0, Number(bs.quantity) - ev.quantity));
        await tx.warehouseBatchStock.update({
          where: { id: bs.id },
          data: { quantity: newQty },
        });
      }

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: ev.productId,
          warehouseId: ev.warehouseId,
          batchId: ev.batchId,
          action: "REVERSAL",
          quantity: ev.quantity,
          sourceRef: `REV-${params.grnNumber}`,
          notes: `Reversal of GRN ${params.grnNumber} batch receipt`,
        },
      });
    } else if (ev.serialId) {
      await tx.inventorySerial.update({
        where: { id: ev.serialId },
        data: {
          warehouseId: null,
          status: "Cancelled",
        },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: ev.productId,
          warehouseId: ev.warehouseId,
          serialId: ev.serialId,
          action: "REVERSAL",
          quantity: 1,
          sourceRef: `REV-${params.grnNumber}`,
          notes: `Reversal of GRN ${params.grnNumber} serial receipt`,
        },
      });
    }
  }
}

/**
 * Sales Invoice Fulfillment Traceability Integration
 */
export async function processFulfillmentTracking(
  params: {
    businessId: string;
    productId: string;
    warehouseId: string;
    quantity: number;
    invoiceNumber: string;
    stockMovementId?: string;
    batchAllocations?: Array<{ batchId: string; quantity: number }>;
    serialNumbers?: string[];
    serialIds?: string[];
    allowExpired?: boolean;
  },
  tx: any
) {
  const product = await tx.product.findUnique({ where: { id: params.productId } });
  if (!product || product.trackingMode === "NONE" || !product.trackingAllocated) return;

  if (product.trackingMode === "BATCH") {
    const allocations = params.batchAllocations || [];
    if (allocations.length === 0) {
      throw new Error(
        `Cannot fulfill "${product.name}" (${product.sku}): Product is BATCH-tracked. Please select batch allocations.`
      );
    }

    let allocatedTotal = 0;
    for (const alloc of allocations) {
      const batch = await tx.inventoryBatch.findUnique({ where: { id: alloc.batchId } });
      if (!batch || batch.productId !== product.id) {
        throw new Error(`Invalid batch selected for fulfillment of "${product.name}".`);
      }

      if (!params.allowExpired && isBatchExpired(batch)) {
        throw new Error(
          `Cannot fulfill from batch "${batch.lotNumber}": Batch expired on ${new Date(
            batch.expirationDate!
          ).toISOString().slice(0, 10)}. Dispatch of expired stock is blocked.`
        );
      }

      const bs = await tx.warehouseBatchStock.findUnique({
        where: {
          warehouseId_batchId: {
            warehouseId: params.warehouseId,
            batchId: batch.id,
          },
        },
      });

      const availableInBatch = bs ? Number(bs.quantity) : 0;
      if (availableInBatch < alloc.quantity) {
        throw new Error(
          `Insufficient stock in batch "${batch.lotNumber}". Required: ${alloc.quantity}, Available: ${availableInBatch}.`
        );
      }

      const newBatchQty = roundStock(availableInBatch - alloc.quantity);
      await tx.warehouseBatchStock.update({
        where: { id: bs!.id },
        data: { quantity: newBatchQty },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: product.id,
          warehouseId: params.warehouseId,
          batchId: batch.id,
          action: "DISPATCH",
          quantity: alloc.quantity,
          sourceRef: `INV-${params.invoiceNumber}`,
          stockMovementId: params.stockMovementId,
          notes: `Sales fulfillment dispatch for Invoice ${params.invoiceNumber}`,
        },
      });

      allocatedTotal = roundStock(allocatedTotal + alloc.quantity);
    }

    if (Math.abs(allocatedTotal - params.quantity) > 0.0001) {
      throw new Error(
        `Total batch allocation (${allocatedTotal}) does not match line item required quantity (${params.quantity}).`
      );
    }
  } else if (product.trackingMode === "SERIAL") {
    let serialsToDispatch: any[] = [];
    if (params.serialIds && params.serialIds.length > 0) {
      serialsToDispatch = await tx.inventorySerial.findMany({
        where: {
          id: { in: params.serialIds },
          productId: product.id,
        },
      });
    } else if (params.serialNumbers && params.serialNumbers.length > 0) {
      serialsToDispatch = await tx.inventorySerial.findMany({
        where: {
          serialNumber: { in: params.serialNumbers },
          productId: product.id,
        },
      });
    }

    if (serialsToDispatch.length !== params.quantity) {
      throw new Error(
        `Cannot fulfill "${product.name}" (${product.sku}): SERIAL tracking requires selecting exactly ${params.quantity} serial numbers (got ${serialsToDispatch.length}).`
      );
    }

    for (const s of serialsToDispatch) {
      if (s.warehouseId !== params.warehouseId || s.status !== "Available") {
        throw new Error(
          `Serial "${s.serialNumber}" is not available in the selected warehouse.`
        );
      }

      await tx.inventorySerial.update({
        where: { id: s.id },
        data: {
          warehouseId: null,
          status: "Dispatched",
        },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: product.id,
          warehouseId: params.warehouseId,
          serialId: s.id,
          action: "DISPATCH",
          quantity: 1,
          sourceRef: `INV-${params.invoiceNumber}`,
          stockMovementId: params.stockMovementId,
          notes: `Sales fulfillment dispatch for Invoice ${params.invoiceNumber}`,
        },
      });
    }
  }
}

/**
 * Reverses Fulfillment Tracked Items
 */
export async function reverseFulfillmentTracking(
  params: {
    businessId: string;
    invoiceNumber: string;
    sourceWarehouseId: string;
  },
  tx: any
) {
  const invRef = `INV-${params.invoiceNumber}`;
  const events = await tx.inventoryTrackingEvent.findMany({
    where: {
      businessId: params.businessId,
      sourceRef: invRef,
      action: "DISPATCH",
    },
    include: {
      batch: true,
      serial: true,
    },
  });

  for (const ev of events) {
    const targetWhId = ev.warehouseId || params.sourceWarehouseId;

    if (ev.batchId) {
      await tx.warehouseBatchStock.upsert({
        where: {
          warehouseId_batchId: {
            warehouseId: targetWhId,
            batchId: ev.batchId,
          },
        },
        create: {
          warehouseId: targetWhId,
          batchId: ev.batchId,
          quantity: ev.quantity,
        },
        update: {
          quantity: { increment: ev.quantity },
        },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: ev.productId,
          warehouseId: targetWhId,
          batchId: ev.batchId,
          action: "REVERSAL",
          quantity: ev.quantity,
          sourceRef: `REV-${params.invoiceNumber}`,
          notes: `Reversal of Invoice ${params.invoiceNumber} batch dispatch`,
        },
      });
    } else if (ev.serialId) {
      // Check if serial was already returned/restocked
      const serial = await tx.inventorySerial.findUnique({ where: { id: ev.serialId } });
      if (serial && serial.status === "Dispatched") {
        await tx.inventorySerial.update({
          where: { id: ev.serialId },
          data: {
            warehouseId: targetWhId,
            status: "Available",
          },
        });

        await tx.inventoryTrackingEvent.create({
          data: {
            businessId: params.businessId,
            productId: ev.productId,
            warehouseId: targetWhId,
            serialId: ev.serialId,
            action: "REVERSAL",
            quantity: 1,
            sourceRef: `REV-${params.invoiceNumber}`,
            notes: `Reversal of Invoice ${params.invoiceNumber} serial dispatch`,
          },
        });
      }
    }
  }
}

/**
 * Sales Return Traceability Integration
 */
export async function processSalesReturnTracking(
  params: {
    businessId: string;
    productId: string;
    warehouseId: string;
    quantity: number;
    returnNumber: string;
    condition: "Resaleable" | "Damaged";
    restockAction: "RESTOCK" | "DISCARD" | "NONE";
    batchId?: string;
    serialNumbers?: string[];
    serialIds?: string[];
  },
  tx: any
) {
  const product = await tx.product.findUnique({ where: { id: params.productId } });
  if (!product || product.trackingMode === "NONE" || !product.trackingAllocated) return;

  const isRestock =
    params.restockAction === "RESTOCK" &&
    (params.condition === "Resaleable" || (params.condition as string) === "Good");

  if (product.trackingMode === "BATCH") {
    if (params.batchId) {
      if (isRestock) {
        await tx.warehouseBatchStock.upsert({
          where: {
            warehouseId_batchId: {
              warehouseId: params.warehouseId,
              batchId: params.batchId,
            },
          },
          create: {
            warehouseId: params.warehouseId,
            batchId: params.batchId,
            quantity: params.quantity,
          },
          update: {
            quantity: { increment: params.quantity },
          },
        });
      }

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: product.id,
          warehouseId: params.warehouseId,
          batchId: params.batchId,
          action: isRestock ? "RETURN_RESTOCK" : "RETURN_DISCARD",
          quantity: params.quantity,
          sourceRef: params.returnNumber,
          notes: `Sales return ${params.returnNumber} (${params.condition})`,
        },
      });
    }
  } else if (product.trackingMode === "SERIAL") {
    let serials: any[] = [];
    if (params.serialIds && params.serialIds.length > 0) {
      serials = await tx.inventorySerial.findMany({
        where: { id: { in: params.serialIds } },
      });
    } else if (params.serialNumbers && params.serialNumbers.length > 0) {
      serials = await tx.inventorySerial.findMany({
        where: {
          serialNumber: { in: params.serialNumbers },
          productId: product.id,
        },
      });
    }

    for (const s of serials) {
      await tx.inventorySerial.update({
        where: { id: s.id },
        data: {
          warehouseId: isRestock ? params.warehouseId : null,
          status: isRestock ? "Available" : "Damaged",
        },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: product.id,
          warehouseId: params.warehouseId,
          serialId: s.id,
          action: isRestock ? "RETURN_RESTOCK" : "RETURN_DISCARD",
          quantity: 1,
          sourceRef: params.returnNumber,
          notes: `Sales return ${params.returnNumber} (${params.condition})`,
        },
      });
    }
  }
}

/**
 * Warehouse Transfer Traceability Integration
 */
export async function processTransferTracking(
  params: {
    businessId: string;
    productId: string;
    sourceWarehouseId: string;
    destinationWarehouseId: string;
    quantity: number;
    transferNumber: string;
    batchAllocations?: Array<{ batchId: string; quantity: number }>;
    serialNumbers?: string[];
    serialIds?: string[];
  },
  tx: any
) {
  const product = await tx.product.findUnique({ where: { id: params.productId } });
  if (!product || product.trackingMode === "NONE" || !product.trackingAllocated) return;

  if (product.trackingMode === "BATCH") {
    const allocations = params.batchAllocations || [];
    if (allocations.length === 0) {
      throw new Error(
        `Cannot transfer BATCH-tracked product "${product.name}". Please specify batch allocations.`
      );
    }

    for (const alloc of allocations) {
      const srcStock = await tx.warehouseBatchStock.findUnique({
        where: {
          warehouseId_batchId: {
            warehouseId: params.sourceWarehouseId,
            batchId: alloc.batchId,
          },
        },
      });

      const srcQty = srcStock ? Number(srcStock.quantity) : 0;
      if (srcQty < alloc.quantity) {
        throw new Error(
          `Insufficient batch stock at source warehouse for transfer. Required: ${alloc.quantity}, Available: ${srcQty}.`
        );
      }

      await tx.warehouseBatchStock.update({
        where: { id: srcStock!.id },
        data: { quantity: roundStock(srcQty - alloc.quantity) },
      });

      await tx.warehouseBatchStock.upsert({
        where: {
          warehouseId_batchId: {
            warehouseId: params.destinationWarehouseId,
            batchId: alloc.batchId,
          },
        },
        create: {
          warehouseId: params.destinationWarehouseId,
          batchId: alloc.batchId,
          quantity: alloc.quantity,
        },
        update: {
          quantity: { increment: alloc.quantity },
        },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: product.id,
          warehouseId: params.sourceWarehouseId,
          batchId: alloc.batchId,
          action: "TRANSFER_OUT",
          quantity: alloc.quantity,
          sourceRef: params.transferNumber,
          notes: `Transfer to destination warehouse`,
        },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: product.id,
          warehouseId: params.destinationWarehouseId,
          batchId: alloc.batchId,
          action: "TRANSFER_IN",
          quantity: alloc.quantity,
          sourceRef: params.transferNumber,
          notes: `Transfer from source warehouse`,
        },
      });
    }
  } else if (product.trackingMode === "SERIAL") {
    let serials: any[] = [];
    if (params.serialIds && params.serialIds.length > 0) {
      serials = await tx.inventorySerial.findMany({
        where: { id: { in: params.serialIds }, productId: product.id },
      });
    } else if (params.serialNumbers && params.serialNumbers.length > 0) {
      serials = await tx.inventorySerial.findMany({
        where: { serialNumber: { in: params.serialNumbers }, productId: product.id },
      });
    }

    if (serials.length !== params.quantity) {
      throw new Error(
        `Cannot transfer SERIAL-tracked product "${product.name}". Required: ${params.quantity} serials, provided: ${serials.length}.`
      );
    }

    for (const s of serials) {
      if (s.warehouseId !== params.sourceWarehouseId || s.status !== "Available") {
        throw new Error(
          `Serial "${s.serialNumber}" is not available at source warehouse.`
        );
      }

      await tx.inventorySerial.update({
        where: { id: s.id },
        data: {
          warehouseId: params.destinationWarehouseId,
        },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: product.id,
          warehouseId: params.sourceWarehouseId,
          serialId: s.id,
          action: "TRANSFER_OUT",
          quantity: 1,
          sourceRef: params.transferNumber,
        },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: product.id,
          warehouseId: params.destinationWarehouseId,
          serialId: s.id,
          action: "TRANSFER_IN",
          quantity: 1,
          sourceRef: params.transferNumber,
        },
      });
    }
  }
}

/**
 * Reverses a Warehouse Transfer for tracked items
 */
export async function reverseTransferTracking(
  params: {
    businessId: string;
    transferNumber: string;
    sourceWarehouseId: string;
    destinationWarehouseId: string;
  },
  tx: any
) {
  const events = await tx.inventoryTrackingEvent.findMany({
    where: {
      businessId: params.businessId,
      sourceRef: params.transferNumber,
      action: "TRANSFER_IN",
    },
  });

  for (const ev of events) {
    if (ev.batchId) {
      const destBs = await tx.warehouseBatchStock.findUnique({
        where: {
          warehouseId_batchId: {
            warehouseId: params.destinationWarehouseId,
            batchId: ev.batchId,
          },
        },
      });

      const destQty = destBs ? Number(destBs.quantity) : 0;
      if (destQty < ev.quantity) {
        throw new Error(
          `Cannot reverse transfer ${params.transferNumber}: Destination warehouse no longer has sufficient batch stock.`
        );
      }

      await tx.warehouseBatchStock.update({
        where: { id: destBs!.id },
        data: { quantity: roundStock(destQty - ev.quantity) },
      });

      await tx.warehouseBatchStock.upsert({
        where: {
          warehouseId_batchId: {
            warehouseId: params.sourceWarehouseId,
            batchId: ev.batchId,
          },
        },
        create: {
          warehouseId: params.sourceWarehouseId,
          batchId: ev.batchId,
          quantity: ev.quantity,
        },
        update: {
          quantity: { increment: ev.quantity },
        },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: ev.productId,
          warehouseId: params.sourceWarehouseId,
          batchId: ev.batchId,
          action: "REVERSAL",
          quantity: ev.quantity,
          sourceRef: `REV-${params.transferNumber}`,
          notes: `Reversal of Transfer ${params.transferNumber}`,
        },
      });
    } else if (ev.serialId) {
      const s = await tx.inventorySerial.findUnique({ where: { id: ev.serialId } });
      if (!s || s.warehouseId !== params.destinationWarehouseId || s.status !== "Available") {
        throw new Error(
          `Cannot reverse transfer ${params.transferNumber}: Transferred serial is no longer available at destination warehouse.`
        );
      }

      await tx.inventorySerial.update({
        where: { id: ev.serialId },
        data: {
          warehouseId: params.sourceWarehouseId,
        },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: ev.productId,
          warehouseId: params.sourceWarehouseId,
          serialId: ev.serialId,
          action: "REVERSAL",
          quantity: 1,
          sourceRef: `REV-${params.transferNumber}`,
          notes: `Reversal of Transfer ${params.transferNumber}`,
        },
      });
    }
  }
}

/**
 * Warehouse Stock Adjustment Traceability Integration
 */
export async function processAdjustmentTracking(
  params: {
    businessId: string;
    productId: string;
    warehouseId: string;
    adjustmentType: "Increase" | "Decrease";
    quantity: number;
    adjustmentNumber: string;
    stockMovementId?: string;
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
  },
  tx: any
) {
  const product = await tx.product.findUnique({ where: { id: params.productId } });
  if (!product || product.trackingMode === "NONE" || !product.trackingAllocated) return;

  if (product.trackingMode === "BATCH") {
    let targetBatchId = params.batchId;

    if (params.adjustmentType === "Increase") {
      if (!targetBatchId && params.batch?.lotNumber) {
        const normLot = params.batch.lotNumber.trim();
        let b = await tx.inventoryBatch.findUnique({
          where: { productId_lotNumber: { productId: product.id, lotNumber: normLot } },
        });
        if (!b) {
          b = await tx.inventoryBatch.create({
            data: {
              businessId: params.businessId,
              productId: product.id,
              lotNumber: normLot,
              manufactureDate: params.batch.manufactureDate ? new Date(params.batch.manufactureDate) : null,
              expirationDate: params.batch.expirationDate ? new Date(params.batch.expirationDate) : null,
              supplierReference: params.batch.supplierReference?.trim() || null,
              notes: params.batch.notes?.trim() || null,
            },
          });
        }
        targetBatchId = b.id;
      }

      if (!targetBatchId) {
        throw new Error(
          `Cannot increase stock for BATCH product "${product.name}": Please specify or create a batch.`
        );
      }

      await tx.warehouseBatchStock.upsert({
        where: {
          warehouseId_batchId: {
            warehouseId: params.warehouseId,
            batchId: targetBatchId,
          },
        },
        create: {
          warehouseId: params.warehouseId,
          batchId: targetBatchId,
          quantity: params.quantity,
        },
        update: {
          quantity: { increment: params.quantity },
        },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: product.id,
          warehouseId: params.warehouseId,
          batchId: targetBatchId,
          action: "ADJUST_INCREASE",
          quantity: params.quantity,
          sourceRef: params.adjustmentNumber,
          stockMovementId: params.stockMovementId,
        },
      });
    } else {
      // Decrease
      if (!targetBatchId) {
        throw new Error(
          `Cannot decrease stock for BATCH product "${product.name}": Please select a batch to decrease.`
        );
      }

      const bs = await tx.warehouseBatchStock.findUnique({
        where: {
          warehouseId_batchId: {
            warehouseId: params.warehouseId,
            batchId: targetBatchId,
          },
        },
      });

      const curQty = bs ? Number(bs.quantity) : 0;
      if (curQty < params.quantity) {
        throw new Error(
          `Insufficient batch stock for decrease adjustment. Available: ${curQty}, Requested: ${params.quantity}.`
        );
      }

      await tx.warehouseBatchStock.update({
        where: { id: bs!.id },
        data: { quantity: roundStock(curQty - params.quantity) },
      });

      await tx.inventoryTrackingEvent.create({
        data: {
          businessId: params.businessId,
          productId: product.id,
          warehouseId: params.warehouseId,
          batchId: targetBatchId,
          action: "ADJUST_DECREASE",
          quantity: params.quantity,
          sourceRef: params.adjustmentNumber,
          stockMovementId: params.stockMovementId,
        },
      });
    }
  } else if (product.trackingMode === "SERIAL") {
    if (params.adjustmentType === "Increase") {
      const serials = params.serialNumbers || [];
      if (serials.length !== params.quantity) {
        throw new Error(
          `Increase adjustment for SERIAL product requires exactly ${params.quantity} serial numbers.`
        );
      }

      for (const sn of serials) {
        const normSn = sn.trim();
        const existing = await tx.inventorySerial.findUnique({
          where: { productId_serialNumber: { productId: product.id, serialNumber: normSn } },
        });

        if (existing && existing.status === "Available") {
          throw new Error(`Serial "${normSn}" already exists as Available.`);
        }

        let serialRecord = existing;
        if (!serialRecord) {
          serialRecord = await tx.inventorySerial.create({
            data: {
              businessId: params.businessId,
              productId: product.id,
              serialNumber: normSn,
              warehouseId: params.warehouseId,
              status: "Available",
            },
          });
        } else {
          serialRecord = await tx.inventorySerial.update({
            where: { id: serialRecord.id },
            data: {
              warehouseId: params.warehouseId,
              status: "Available",
            },
          });
        }

        await tx.inventoryTrackingEvent.create({
          data: {
            businessId: params.businessId,
            productId: product.id,
            warehouseId: params.warehouseId,
            serialId: serialRecord.id,
            action: "ADJUST_INCREASE",
            quantity: 1,
            sourceRef: params.adjustmentNumber,
            stockMovementId: params.stockMovementId,
          },
        });
      }
    } else {
      // Decrease
      let serials: any[] = [];
      if (params.serialIds && params.serialIds.length > 0) {
        serials = await tx.inventorySerial.findMany({
          where: { id: { in: params.serialIds } },
        });
      } else if (params.serialNumbers && params.serialNumbers.length > 0) {
        serials = await tx.inventorySerial.findMany({
          where: { serialNumber: { in: params.serialNumbers }, productId: product.id },
        });
      }

      if (serials.length !== params.quantity) {
        throw new Error(
          `Decrease adjustment for SERIAL product requires selecting exactly ${params.quantity} serial numbers.`
        );
      }

      for (const s of serials) {
        if (s.warehouseId !== params.warehouseId || s.status !== "Available") {
          throw new Error(`Serial "${s.serialNumber}" is not available in warehouse.`);
        }

        await tx.inventorySerial.update({
          where: { id: s.id },
          data: {
            warehouseId: null,
            status: "Damaged",
          },
        });

        await tx.inventoryTrackingEvent.create({
          data: {
            businessId: params.businessId,
            productId: product.id,
            warehouseId: params.warehouseId,
            serialId: s.id,
            action: "ADJUST_DECREASE",
            quantity: 1,
            sourceRef: params.adjustmentNumber,
            stockMovementId: params.stockMovementId,
          },
        });
      }
    }
  }
}

/**
 * Reverses a confirmed stock adjustment for tracked items.
 */
export async function reverseAdjustmentTracking(
  params: {
    businessId: string;
    adjustmentNumber: string;
    warehouseId: string;
  },
  tx: any
) {
  const events = await tx.inventoryTrackingEvent.findMany({
    where: {
      businessId: params.businessId,
      sourceRef: params.adjustmentNumber,
    },
  });

  for (const ev of events) {
    if (ev.action === "ADJUST_INCREASE") {
      if (ev.batchId) {
        const bs = await tx.warehouseBatchStock.findUnique({
          where: {
            warehouseId_batchId: {
              warehouseId: ev.warehouseId || params.warehouseId,
              batchId: ev.batchId,
            },
          },
        });
        if (bs) {
          await tx.warehouseBatchStock.update({
            where: { id: bs.id },
            data: { quantity: roundStock(Math.max(0, Number(bs.quantity) - ev.quantity)) },
          });
        }
      } else if (ev.serialId) {
        await tx.inventorySerial.update({
          where: { id: ev.serialId },
          data: {
            warehouseId: null,
            status: "Cancelled",
          },
        });
      }
    } else if (ev.action === "ADJUST_DECREASE") {
      if (ev.batchId) {
        await tx.warehouseBatchStock.upsert({
          where: {
            warehouseId_batchId: {
              warehouseId: ev.warehouseId || params.warehouseId,
              batchId: ev.batchId,
            },
          },
          create: {
            warehouseId: ev.warehouseId || params.warehouseId,
            batchId: ev.batchId,
            quantity: ev.quantity,
          },
          update: {
            quantity: { increment: ev.quantity },
          },
        });
      } else if (ev.serialId) {
        await tx.inventorySerial.update({
          where: { id: ev.serialId },
          data: {
            warehouseId: ev.warehouseId || params.warehouseId,
            status: "Available",
          },
        });
      }
    }

    await tx.inventoryTrackingEvent.create({
      data: {
        businessId: params.businessId,
        productId: ev.productId,
        warehouseId: ev.warehouseId || params.warehouseId,
        batchId: ev.batchId,
        serialId: ev.serialId,
        action: "REVERSAL",
        quantity: ev.quantity,
        sourceRef: `REV-${params.adjustmentNumber}`,
        notes: `Reversal of Adjustment ${params.adjustmentNumber}`,
      },
    });
  }
}
