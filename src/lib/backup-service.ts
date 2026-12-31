import { prisma } from "@/lib/prisma";
import type { PrismaClient } from "@prisma/client";
import { readFile, writeFile, mkdir, stat } from "fs/promises";
import path from "path";
import crypto from "crypto";
import JSZip from "jszip";

export const BACKUP_VERSION = "1.0.0";
export const BACKUP_APP = "refrens-reconstruction";

export interface AttachmentManifestItem {
  type: "logo" | "receipt";
  relativePath: string;
  sourceUrl: string;
  originalFilename: string;
  size: number;
  sha256: string;
}

export interface WorkspaceBackupManifest {
  version: string;
  application: string;
  exportedAt: string;
  checksum: string;
  counts: {
    business: number;
    clients: number;
    vendors: number;
    products: number;
    stockMovements: number;
    invoices: number;
    invoiceItems: number;
    quotations: number;
    quotationItems: number;
    expenses: number;
    paymentReceipts: number;
    payoutReceipts: number;
    salesReturns?: number;
    salesReturnItems?: number;
    creditNotes?: number;
    creditNoteItems?: number;
    customerRefunds?: number;
    purchaseOrders?: number;
    purchaseOrderItems?: number;
    goodsReceivingNotes?: number;
    goodsReceivingNoteItems?: number;
    warehouses?: number;
    warehouseStocks?: number;
    warehouseTransfers?: number;
    warehouseTransferItems?: number;
    warehouseStockAdjustments?: number;
    inventoryBatches?: number;
    warehouseBatchStocks?: number;
    inventorySerials?: number;
    inventoryTrackingEvents?: number;
    attachments: number;
  };
  attachments: AttachmentManifestItem[];
}

export interface WorkspaceBackupData {
  version: string;
  application: string;
  exportedAt: string;
  manifest: WorkspaceBackupManifest;
  data: {
    business: any | null;
    clients: any[];
    vendors: any[];
    products: any[];
    stockMovements: any[];
    invoices: any[];
    invoiceItems: any[];
    quotations: any[];
    quotationItems: any[];
    expenses: any[];
    paymentReceipts: any[];
    payoutReceipts: any[];
    salesReturns?: any[];
    salesReturnItems?: any[];
    creditNotes?: any[];
    creditNoteItems?: any[];
    customerRefunds?: any[];
    purchaseOrders?: any[];
    purchaseOrderItems?: any[];
    goodsReceivingNotes?: any[];
    goodsReceivingNoteItems?: any[];
    warehouses?: any[];
    warehouseStocks?: any[];
    warehouseTransfers?: any[];
    warehouseTransferItems?: any[];
    warehouseStockAdjustments?: any[];
    inventoryBatches?: any[];
    warehouseBatchStocks?: any[];
    inventorySerials?: any[];
    inventoryTrackingEvents?: any[];
  };
}

export interface AffectedRecordsComparison {
  current: number;
  backup: number;
  diff: number;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  backupInfo?: {
    version: string;
    application: string;
    exportedAt: string;
    businessName: string;
    currency: string;
    totalRecords: number;
    attachmentsCount: number;
  };
  affectedRecords?: Record<string, AffectedRecordsComparison>;
  attachments?: Array<{
    filename: string;
    targetPath: string;
    size: number;
    existsOnDisk: boolean;
  }>;
  payload?: WorkspaceBackupData;
}

/**
 * Safely resolves an upload URL to a local absolute file path strictly within public/uploads.
 * Throws an error or returns null if path traversal is detected.
 */
export function resolveSafeUploadPath(relativeUrl: string): string | null {
  if (!relativeUrl || typeof relativeUrl !== "string") return null;

  const normalized = relativeUrl.trim().replace(/\\/g, "/");
  if (
    normalized.includes("..") ||
    normalized.includes(":") ||
    normalized.startsWith("~")
  ) {
    return null;
  }

  // Must strictly point to /uploads/ or uploads/ or public/uploads/
  const trimmed = normalized.replace(/^\/+/, "");
  if (!trimmed.startsWith("uploads/") && !trimmed.startsWith("public/uploads/")) {
    return null;
  }

  const uploadsBase = path.resolve(process.cwd(), "public", "uploads");
  const subPath = trimmed.startsWith("public/uploads/")
    ? trimmed.slice("public/uploads/".length)
    : trimmed.slice("uploads/".length);

  const resolved = path.resolve(uploadsBase, subPath);

  if (!resolved.startsWith(uploadsBase)) {
    return null;
  }

  return resolved;
}

/**
 * Extracts and compiles complete workspace data including relationships and attachment metadata.
 */
export async function getWorkspaceBackupData(
  db: any = prisma
): Promise<WorkspaceBackupData> {
  const business = await db.business.findFirst();
  const clients = await db.client.findMany({ orderBy: { createdAt: "asc" } });
  const vendors = await db.vendor.findMany({ orderBy: { createdAt: "asc" } });
  const products = await db.product.findMany({ orderBy: { createdAt: "asc" } });
  const stockMovements = await db.stockMovement.findMany({ orderBy: { createdAt: "asc" } });
  const invoices = await db.invoice.findMany({ orderBy: { createdAt: "asc" } });
  const invoiceItems = await db.invoiceItem.findMany({ orderBy: { createdAt: "asc" } });
  const quotations = await db.quotation.findMany({ orderBy: { createdAt: "asc" } });
  const quotationItems = await db.quotationItem.findMany({ orderBy: { createdAt: "asc" } });
  let expenses: any[] = [];
  try {
    expenses = await db.expense.findMany({ orderBy: { createdAt: "asc" } });
  } catch (err: any) {
    if (err?.code === "P2022" && typeof db.$queryRawUnsafe === "function") {
      expenses = await db.$queryRawUnsafe("SELECT * FROM Expense ORDER BY createdAt ASC");
    } else {
      throw err;
    }
  }
  const paymentReceipts = await db.paymentReceipt.findMany({ orderBy: { createdAt: "asc" } });
  const payoutReceipts = await db.payoutReceipt.findMany({ orderBy: { createdAt: "asc" } });
  const salesReturns = db.salesReturn ? await db.salesReturn.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const salesReturnItems = db.salesReturnItem ? await db.salesReturnItem.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const creditNotes = db.creditNote ? await db.creditNote.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const creditNoteItems = db.creditNoteItem ? await db.creditNoteItem.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const customerRefunds = db.customerRefund ? await db.customerRefund.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const purchaseOrders = db.purchaseOrder ? await db.purchaseOrder.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const purchaseOrderItems = db.purchaseOrderItem ? await db.purchaseOrderItem.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const goodsReceivingNotes = db.goodsReceivingNote ? await db.goodsReceivingNote.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const goodsReceivingNoteItems = db.goodsReceivingNoteItem ? await db.goodsReceivingNoteItem.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const warehouses = db.warehouse ? await db.warehouse.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const warehouseStocks = db.warehouseStock ? await db.warehouseStock.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const warehouseTransfers = db.warehouseTransfer ? await db.warehouseTransfer.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const warehouseTransferItems = db.warehouseTransferItem ? await db.warehouseTransferItem.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const warehouseStockAdjustments = db.warehouseStockAdjustment ? await db.warehouseStockAdjustment.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const inventoryBatches = db.inventoryBatch ? await db.inventoryBatch.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const warehouseBatchStocks = db.warehouseBatchStock ? await db.warehouseBatchStock.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const inventorySerials = db.inventorySerial ? await db.inventorySerial.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];
  const inventoryTrackingEvents = db.inventoryTrackingEvent ? await db.inventoryTrackingEvent.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []) : [];

  // Locate and index valid attachment files
  const attachments: AttachmentManifestItem[] = [];

  if (business?.logoUrl) {
    const safeLogoPath = resolveSafeUploadPath(business.logoUrl);
    if (safeLogoPath) {
      try {
        const fileStat = await stat(safeLogoPath);
        if (fileStat.isFile()) {
          const fileBuf = await readFile(safeLogoPath);
          const hash = crypto.createHash("sha256").update(fileBuf).digest("hex");
          const filename = path.basename(safeLogoPath);
          attachments.push({
            type: "logo",
            relativePath: `attachments/logos/${filename}`,
            sourceUrl: business.logoUrl,
            originalFilename: filename,
            size: fileStat.size,
            sha256: hash,
          });
        }
      } catch {
        // file missing or unreadable, handled safely
      }
    }
  }

  for (const exp of expenses) {
    if (exp.receiptUrl) {
      const safeReceiptPath = resolveSafeUploadPath(exp.receiptUrl);
      if (safeReceiptPath) {
        try {
          const fileStat = await stat(safeReceiptPath);
          if (fileStat.isFile()) {
            const fileBuf = await readFile(safeReceiptPath);
            const hash = crypto.createHash("sha256").update(fileBuf).digest("hex");
            const filename = path.basename(safeReceiptPath);
            attachments.push({
              type: "receipt",
              relativePath: `attachments/receipts/${filename}`,
              sourceUrl: exp.receiptUrl,
              originalFilename: exp.receiptName || filename,
              size: fileStat.size,
              sha256: hash,
            });
          }
        } catch {
          // missing on disk, handled safely
        }
      }
    }
  }

  const rawDataPayload = {
    business,
    clients,
    vendors,
    products,
    stockMovements,
    invoices,
    invoiceItems,
    quotations,
    quotationItems,
    expenses,
    paymentReceipts,
    payoutReceipts,
    salesReturns,
    salesReturnItems,
    creditNotes,
    creditNoteItems,
    customerRefunds,
    purchaseOrders,
    purchaseOrderItems,
    goodsReceivingNotes,
    goodsReceivingNoteItems,
    warehouses,
    warehouseStocks,
    warehouseTransfers,
    warehouseTransferItems,
    warehouseStockAdjustments,
    inventoryBatches,
    warehouseBatchStocks,
    inventorySerials,
    inventoryTrackingEvents,
  };

  const checksum = crypto
    .createHash("sha256")
    .update(JSON.stringify(rawDataPayload))
    .digest("hex");

  const exportedAt = new Date().toISOString();

  const manifest: WorkspaceBackupManifest = {
    version: BACKUP_VERSION,
    application: BACKUP_APP,
    exportedAt,
    checksum,
    counts: {
      business: business ? 1 : 0,
      clients: clients.length,
      vendors: vendors.length,
      products: products.length,
      stockMovements: stockMovements.length,
      invoices: invoices.length,
      invoiceItems: invoiceItems.length,
      quotations: quotations.length,
      quotationItems: quotationItems.length,
      expenses: expenses.length,
      paymentReceipts: paymentReceipts.length,
      payoutReceipts: payoutReceipts.length,
      salesReturns: salesReturns.length,
      salesReturnItems: salesReturnItems.length,
      creditNotes: creditNotes.length,
      creditNoteItems: creditNoteItems.length,
      customerRefunds: customerRefunds.length,
      purchaseOrders: purchaseOrders.length,
      purchaseOrderItems: purchaseOrderItems.length,
      goodsReceivingNotes: goodsReceivingNotes.length,
      goodsReceivingNoteItems: goodsReceivingNoteItems.length,
      warehouses: warehouses.length,
      warehouseStocks: warehouseStocks.length,
      warehouseTransfers: warehouseTransfers.length,
      warehouseTransferItems: warehouseTransferItems.length,
      warehouseStockAdjustments: warehouseStockAdjustments.length,
      inventoryBatches: inventoryBatches.length,
      warehouseBatchStocks: warehouseBatchStocks.length,
      inventorySerials: inventorySerials.length,
      inventoryTrackingEvents: inventoryTrackingEvents.length,
      attachments: attachments.length,
    },
    attachments,
  };

  return {
    version: BACKUP_VERSION,
    application: BACKUP_APP,
    exportedAt,
    manifest,
    data: rawDataPayload,
  };
}

/**
 * Packs the workspace backup data and physical attachment files into a compressed ZIP.
 */
export async function generateWorkspaceZip(
  backupData: WorkspaceBackupData
): Promise<{ buffer: Buffer; filename: string }> {
  const zip = new JSZip();

  // 1. Add json manifest and full data
  zip.file("manifest.json", JSON.stringify(backupData.manifest, null, 2));
  zip.file("workspace-data.json", JSON.stringify(backupData, null, 2));

  // 2. Add attachments with path validation
  for (const att of backupData.manifest.attachments) {
    const safeDiskPath = resolveSafeUploadPath(att.sourceUrl);
    if (safeDiskPath) {
      try {
        const fileBuffer = await readFile(safeDiskPath);
        zip.file(att.relativePath, fileBuffer);
      } catch (err) {
        console.warn(`Could not include attachment in zip: ${att.sourceUrl}`, err);
      }
    }
  }

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  const dateStr = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const filename = `refrens-workspace-backup-${dateStr}.zip`;

  return { buffer, filename };
}

/**
 * Validates a backup JSON or ZIP archive without mutating any database records.
 * Compares incoming backup counts against current workspace to provide an accurate preview.
 */
export async function validateBackup(
  payloadOrRaw: any,
  zipBuffer?: Buffer,
  currentDb: any = prisma
): Promise<ValidationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  let parsedBackup: WorkspaceBackupData | null = null;
  let zipInstance: JSZip | null = null;

  // 1. Handle ZIP if buffer provided
  if (zipBuffer) {
    try {
      zipInstance = await JSZip.loadAsync(zipBuffer);
      const dataFile = zipInstance.file("workspace-data.json");
      if (!dataFile) {
        errors.push("ZIP archive missing required 'workspace-data.json' file.");
      } else {
        const text = await dataFile.async("string");
        parsedBackup = JSON.parse(text);
      }
    } catch (e: any) {
      errors.push(`Invalid or corrupted ZIP archive: ${e.message}`);
    }
  } else if (typeof payloadOrRaw === "string") {
    try {
      parsedBackup = JSON.parse(payloadOrRaw);
    } catch (e: any) {
      errors.push(`Invalid JSON format: ${e.message}`);
    }
  } else if (typeof payloadOrRaw === "object" && payloadOrRaw !== null) {
    parsedBackup = payloadOrRaw;
  } else {
    errors.push("Missing backup payload. Provide valid JSON or ZIP file.");
  }

  if (!parsedBackup) {
    return { valid: false, errors, warnings };
  }

  // 2. Validate structural version and schema
  if (!parsedBackup.version) {
    errors.push("Missing backup schema version.");
  } else if (parsedBackup.version !== BACKUP_VERSION) {
    warnings.push(`Backup version (${parsedBackup.version}) differs from current (${BACKUP_VERSION}).`);
  }

  if (parsedBackup.application && parsedBackup.application !== BACKUP_APP) {
    warnings.push(`Backup application identifier is '${parsedBackup.application}'.`);
  }

  if (!parsedBackup.data || typeof parsedBackup.data !== "object") {
    errors.push("Missing 'data' container in backup payload.");
    return { valid: false, errors, warnings };
  }

  const {
    business,
    clients = [],
    vendors = [],
    products = [],
    stockMovements = [],
    invoices = [],
    invoiceItems = [],
    quotations = [],
    quotationItems = [],
    expenses = [],
    paymentReceipts = [],
    payoutReceipts = [],
    salesReturns = [],
    salesReturnItems = [],
    creditNotes = [],
    creditNoteItems = [],
    customerRefunds = [],
    purchaseOrders = [],
    purchaseOrderItems = [],
    goodsReceivingNotes = [],
    goodsReceivingNoteItems = [],
    warehouses = [],
    warehouseStocks = [],
    warehouseTransfers = [],
    warehouseTransferItems = [],
    warehouseStockAdjustments = [],
    inventoryBatches = [],
    warehouseBatchStocks = [],
    inventorySerials = [],
    inventoryTrackingEvents = [],
  } = parsedBackup.data;

  // 3. Referential integrity verification
  const clientIds = new Set(clients.map((c: any) => c.id));
  const vendorIds = new Set(vendors.map((v: any) => v.id));
  const productIds = new Set(products.map((p: any) => p.id));
  const invoiceIds = new Set(invoices.map((i: any) => i.id));
  const quotationIds = new Set(quotations.map((q: any) => q.id));

  // Verify InvoiceItems
  for (const item of invoiceItems) {
    if (!item.invoiceId || !invoiceIds.has(item.invoiceId)) {
      errors.push(`Invoice item '${item.id || item.description}' references non-existent invoice '${item.invoiceId}'.`);
    }
  }

  // Verify QuotationItems
  for (const item of quotationItems) {
    if (!item.quotationId || !quotationIds.has(item.quotationId)) {
      errors.push(`Quotation item '${item.id || item.description}' references non-existent quotation '${item.quotationId}'.`);
    }
  }

  // Verify Stock Movements
  for (const sm of stockMovements) {
    if (!sm.productId || !productIds.has(sm.productId)) {
      errors.push(`Stock movement '${sm.id}' references non-existent product '${sm.productId}'.`);
    }
  }

  // Verify Invoices have valid clients
  for (const inv of invoices) {
    if (inv.clientId && !clientIds.has(inv.clientId)) {
      warnings.push(`Invoice '${inv.invoiceNumber}' references client ID '${inv.clientId}' not found in backup.`);
    }
  }

  // Verify Quotations have valid clients
  for (const q of quotations) {
    if (q.clientId && !clientIds.has(q.clientId)) {
      warnings.push(`Quotation '${q.quotationNumber}' references client ID '${q.clientId}' not found in backup.`);
    }
  }

  // Verify Warehouses and WarehouseStocks if present
  const warehouseIds = new Set(warehouses.map((w: any) => w.id));
  let defaultWarehouseCount = 0;
  for (const wh of warehouses) {
    if (!wh.name) {
      errors.push(`Warehouse '${wh.id || "unknown"}' is missing a name.`);
    }
    if (wh.isDefault) {
      defaultWarehouseCount++;
    }
  }
  if (defaultWarehouseCount > 1) {
    warnings.push(`Backup contains ${defaultWarehouseCount} warehouses marked as default. Only the first will be preserved as default.`);
  }

  for (const ws of warehouseStocks) {
    if (!ws.warehouseId || !warehouseIds.has(ws.warehouseId)) {
      errors.push(`Warehouse stock '${ws.id}' references non-existent warehouse '${ws.warehouseId}'.`);
    }
    if (!ws.productId || !productIds.has(ws.productId)) {
      errors.push(`Warehouse stock '${ws.id}' references non-existent product '${ws.productId}'.`);
    }
  }

  const transferIds = new Set(warehouseTransfers.map((t: any) => t.id));
  for (const wt of warehouseTransfers) {
    if (wt.sourceWarehouseId && !warehouseIds.has(wt.sourceWarehouseId)) {
      errors.push(`Warehouse transfer '${wt.transferNumber || wt.id}' references non-existent source warehouse '${wt.sourceWarehouseId}'.`);
    }
    if (wt.destinationWarehouseId && !warehouseIds.has(wt.destinationWarehouseId)) {
      errors.push(`Warehouse transfer '${wt.transferNumber || wt.id}' references non-existent destination warehouse '${wt.destinationWarehouseId}'.`);
    }
  }

  for (const wti of warehouseTransferItems) {
    if (wti.transferId && !transferIds.has(wti.transferId)) {
      errors.push(`Warehouse transfer item '${wti.id}' references non-existent transfer '${wti.transferId}'.`);
    }
    if (wti.productId && !productIds.has(wti.productId)) {
      errors.push(`Warehouse transfer item '${wti.id}' references non-existent product '${wti.productId}'.`);
    }
  }

  for (const wsa of warehouseStockAdjustments) {
    if (wsa.warehouseId && !warehouseIds.has(wsa.warehouseId)) {
      errors.push(`Stock adjustment '${wsa.adjustmentNumber || wsa.id}' references non-existent warehouse '${wsa.warehouseId}'.`);
    }
    if (wsa.productId && !productIds.has(wsa.productId)) {
      errors.push(`Stock adjustment '${wsa.adjustmentNumber || wsa.id}' references non-existent product '${wsa.productId}'.`);
    }
  }

  // Detect and reject dangling warehouse references in modern transaction records
  for (const sm of stockMovements) {
    if (sm.warehouseId && !warehouseIds.has(sm.warehouseId)) {
      errors.push(`Stock movement '${sm.id}' has dangling warehouse reference '${sm.warehouseId}'.`);
    }
  }

  for (const grn of goodsReceivingNotes) {
    if (grn.warehouseId && !warehouseIds.has(grn.warehouseId)) {
      errors.push(`Goods receiving note '${grn.grnNumber || grn.id}' has dangling warehouse reference '${grn.warehouseId}'.`);
    }
  }

  for (const sr of salesReturns) {
    if (sr.warehouseId && !warehouseIds.has(sr.warehouseId)) {
      errors.push(`Sales return '${sr.returnNumber || sr.id}' has dangling warehouse reference '${sr.warehouseId}'.`);
    }
  }

  // Verify Inventory Batches, Batch Stocks, Serials, and Events
  const batchIds = new Set(inventoryBatches.map((b: any) => b.id));
  for (const b of inventoryBatches) {
    if (!b.productId || !productIds.has(b.productId)) {
      errors.push(`Inventory batch '${b.lotNumber || b.id}' references non-existent product '${b.productId}'.`);
    }
  }

  for (const wbs of warehouseBatchStocks) {
    if (!wbs.warehouseId || !warehouseIds.has(wbs.warehouseId)) {
      errors.push(`Warehouse batch stock '${wbs.id}' references non-existent warehouse '${wbs.warehouseId}'.`);
    }
    if (!wbs.batchId || !batchIds.has(wbs.batchId)) {
      errors.push(`Warehouse batch stock '${wbs.id}' references non-existent batch '${wbs.batchId}'.`);
    }
  }

  for (const s of inventorySerials) {
    if (!s.productId || !productIds.has(s.productId)) {
      errors.push(`Inventory serial '${s.serialNumber || s.id}' references non-existent product '${s.productId}'.`);
    }
    if (s.warehouseId && !warehouseIds.has(s.warehouseId)) {
      errors.push(`Inventory serial '${s.serialNumber || s.id}' has dangling warehouse reference '${s.warehouseId}'.`);
    }
    if (s.batchId && !batchIds.has(s.batchId)) {
      errors.push(`Inventory serial '${s.serialNumber || s.id}' references non-existent batch '${s.batchId}'.`);
    }
  }

  for (const ev of inventoryTrackingEvents) {
    if (!ev.productId || !productIds.has(ev.productId)) {
      errors.push(`Tracking event '${ev.id}' references non-existent product '${ev.productId}'.`);
    }
    if (ev.warehouseId && !warehouseIds.has(ev.warehouseId)) {
      errors.push(`Tracking event '${ev.id}' has dangling warehouse reference '${ev.warehouseId}'.`);
    }
  }

  // 4. Validate ZIP attachments if present
  const attachmentsPreview: Array<{
    filename: string;
    targetPath: string;
    size: number;
    existsOnDisk: boolean;
  }> = [];

  if (zipInstance && parsedBackup.manifest?.attachments) {
    for (const att of parsedBackup.manifest.attachments) {
      // Check for path traversal in relativePath
      if (
        att.relativePath.includes("..") ||
        att.relativePath.startsWith("/") ||
        att.relativePath.startsWith("\\")
      ) {
        errors.push(`Security rejection: Unsafe relativePath '${att.relativePath}' in manifest.`);
        continue;
      }

      const zipEntry = zipInstance.file(att.relativePath);
      if (!zipEntry) {
        warnings.push(`Attachment '${att.originalFilename}' listed in manifest was not found in ZIP archive.`);
      } else {
        const safeDiskPath = resolveSafeUploadPath(att.sourceUrl);
        let existsOnDisk = false;
        if (safeDiskPath) {
          try {
            await stat(safeDiskPath);
            existsOnDisk = true;
          } catch {
            existsOnDisk = false;
          }
        }
        attachmentsPreview.push({
          filename: att.originalFilename || path.basename(att.relativePath),
          targetPath: att.sourceUrl,
          size: att.size || 0,
          existsOnDisk,
        });
      }
    }
  }

  // 5. Compare affected record counts against current database
  let affectedRecords: Record<string, AffectedRecordsComparison> = {};
  try {
    const curCounts = {
      clients: await currentDb.client.count(),
      vendors: await currentDb.vendor.count(),
      products: await currentDb.product.count(),
      stockMovements: await currentDb.stockMovement.count(),
      invoices: await currentDb.invoice.count(),
      invoiceItems: await currentDb.invoiceItem.count(),
      quotations: await currentDb.quotation.count(),
      quotationItems: await currentDb.quotationItem.count(),
      expenses: await currentDb.expense.count(),
      paymentReceipts: await currentDb.paymentReceipt.count(),
      payoutReceipts: await currentDb.payoutReceipt.count(),
      purchaseOrders: currentDb.purchaseOrder ? await currentDb.purchaseOrder.count().catch(() => 0) : 0,
      goodsReceivingNotes: currentDb.goodsReceivingNote ? await currentDb.goodsReceivingNote.count().catch(() => 0) : 0,
      warehouses: currentDb.warehouse ? await currentDb.warehouse.count().catch(() => 0) : 0,
      warehouseStocks: currentDb.warehouseStock ? await currentDb.warehouseStock.count().catch(() => 0) : 0,
      warehouseTransfers: currentDb.warehouseTransfer ? await currentDb.warehouseTransfer.count().catch(() => 0) : 0,
      warehouseStockAdjustments: currentDb.warehouseStockAdjustment ? await currentDb.warehouseStockAdjustment.count().catch(() => 0) : 0,
    };

    affectedRecords = {
      clients: { current: curCounts.clients, backup: clients.length, diff: clients.length - curCounts.clients },
      vendors: { current: curCounts.vendors, backup: vendors.length, diff: vendors.length - curCounts.vendors },
      products: { current: curCounts.products, backup: products.length, diff: products.length - curCounts.products },
      stockMovements: { current: curCounts.stockMovements, backup: stockMovements.length, diff: stockMovements.length - curCounts.stockMovements },
      invoices: { current: curCounts.invoices, backup: invoices.length, diff: invoices.length - curCounts.invoices },
      invoiceItems: { current: curCounts.invoiceItems, backup: invoiceItems.length, diff: invoiceItems.length - curCounts.invoiceItems },
      quotations: { current: curCounts.quotations, backup: quotations.length, diff: quotations.length - curCounts.quotations },
      quotationItems: { current: curCounts.quotationItems, backup: quotationItems.length, diff: quotationItems.length - curCounts.quotationItems },
      expenses: { current: curCounts.expenses, backup: expenses.length, diff: expenses.length - curCounts.expenses },
      paymentReceipts: { current: curCounts.paymentReceipts, backup: paymentReceipts.length, diff: paymentReceipts.length - curCounts.paymentReceipts },
      payoutReceipts: { current: curCounts.payoutReceipts, backup: payoutReceipts.length, diff: payoutReceipts.length - curCounts.payoutReceipts },
      purchaseOrders: { current: curCounts.purchaseOrders, backup: purchaseOrders.length, diff: purchaseOrders.length - curCounts.purchaseOrders },
      goodsReceivingNotes: { current: curCounts.goodsReceivingNotes, backup: goodsReceivingNotes.length, diff: goodsReceivingNotes.length - curCounts.goodsReceivingNotes },
      warehouses: { current: curCounts.warehouses, backup: warehouses.length, diff: warehouses.length - curCounts.warehouses },
      warehouseStocks: { current: curCounts.warehouseStocks, backup: warehouseStocks.length, diff: warehouseStocks.length - curCounts.warehouseStocks },
      warehouseTransfers: { current: curCounts.warehouseTransfers, backup: warehouseTransfers.length, diff: warehouseTransfers.length - curCounts.warehouseTransfers },
      warehouseStockAdjustments: { current: curCounts.warehouseStockAdjustments, backup: warehouseStockAdjustments.length, diff: warehouseStockAdjustments.length - curCounts.warehouseStockAdjustments },
    };
  } catch (err: any) {
    warnings.push(`Could not query current database counts for comparison: ${err.message}`);
  }

  const totalRecords =
    (business ? 1 : 0) +
    clients.length +
    vendors.length +
    products.length +
    stockMovements.length +
    invoices.length +
    invoiceItems.length +
    quotations.length +
    quotationItems.length +
    expenses.length +
    paymentReceipts.length +
    payoutReceipts.length +
    purchaseOrders.length +
    purchaseOrderItems.length +
    goodsReceivingNotes.length +
    goodsReceivingNoteItems.length +
    warehouses.length +
    warehouseStocks.length +
    warehouseTransfers.length +
    warehouseTransferItems.length +
    warehouseStockAdjustments.length;

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    backupInfo: {
      version: parsedBackup.version || "Unknown",
      application: parsedBackup.application || BACKUP_APP,
      exportedAt: parsedBackup.exportedAt || new Date().toISOString(),
      businessName: business?.name || "Workspace",
      currency: business?.currency || "MAD",
      totalRecords,
      attachmentsCount: parsedBackup.manifest?.attachments?.length || 0,
    },
    affectedRecords,
    attachments: attachmentsPreview,
    payload: parsedBackup,
  };
}

/**
 * Safely restores workspace records in a strict ACID transaction.
 * Preserves exact IDs, timestamps, and precision.
 * REQUIRES explicit options.confirm = true.
 */
export async function restoreWorkspace(
  backup: WorkspaceBackupData,
  options: {
    confirm: boolean;
    mode?: "replace" | "merge";
    zipBuffer?: Buffer;
    overwriteFiles?: boolean;
  },
  db: any = prisma
): Promise<{
  success: boolean;
  restoredCounts: Record<string, number>;
  attachmentsRestored: number;
}> {
  if (!options.confirm) {
    throw new Error(
      "Safety Check Failed: Explicit confirmation is strictly required to restore workspace data."
    );
  }

  if (!backup || !backup.data) {
    throw new Error("Invalid backup payload provided for restore.");
  }

  const {
    business,
    clients = [],
    vendors = [],
    products = [],
    stockMovements = [],
    invoices = [],
    invoiceItems = [],
    quotations = [],
    quotationItems = [],
    expenses = [],
    paymentReceipts = [],
    payoutReceipts = [],
    salesReturns = [],
    salesReturnItems = [],
    creditNotes = [],
    creditNoteItems = [],
    customerRefunds = [],
    purchaseOrders = [],
    purchaseOrderItems = [],
    goodsReceivingNotes = [],
    goodsReceivingNoteItems = [],
    warehouses = [],
    warehouseStocks = [],
    warehouseTransfers = [],
    warehouseTransferItems = [],
    warehouseStockAdjustments = [],
    inventoryBatches = [],
    warehouseBatchStocks = [],
    inventorySerials = [],
    inventoryTrackingEvents = [],
  } = backup.data;

  const validWarehouseIds = new Set(warehouses.map((w: any) => w.id));

  // Pre-flight check: Reject malformed backups with dangling warehouse references
  for (const sm of stockMovements) {
    if (sm.warehouseId && !validWarehouseIds.has(sm.warehouseId)) {
      throw new Error(
        `Cannot restore workspace: Stock movement '${sm.id}' references non-existent warehouse '${sm.warehouseId}'.`
      );
    }
  }
  for (const grn of goodsReceivingNotes) {
    if (grn.warehouseId && !validWarehouseIds.has(grn.warehouseId)) {
      throw new Error(
        `Cannot restore workspace: Goods receiving note '${grn.grnNumber || grn.id}' references non-existent warehouse '${grn.warehouseId}'.`
      );
    }
  }
  for (const sr of salesReturns) {
    if (sr.warehouseId && !validWarehouseIds.has(sr.warehouseId)) {
      throw new Error(
        `Cannot restore workspace: Sales return '${sr.returnNumber || sr.id}' references non-existent warehouse '${sr.warehouseId}'.`
      );
    }
  }

  const mode = options.mode || "replace";

  // Execute database mutation inside an atomic Prisma transaction
  await db.$transaction(async (tx: any) => {
    if (mode === "replace") {
      // Snapshot auth memberships & active session business links before Business deleteMany
      const snapshottedMemberships: Array<{ userId: string; role: string }> = tx.businessMembership
        ? await tx.businessMembership.findMany({
            select: { userId: true, role: true },
          })
        : [];
      const snapshottedSessionIds: string[] = tx.session
        ? (
            await tx.session.findMany({
              where: { activeBusinessId: { not: null } },
              select: { id: true },
            })
          ).map((s: { id: string }) => s.id)
        : [];

      // Delete in strict reverse dependency order to avoid foreign key violations
      if (tx.emailDeliveryRecord) await tx.emailDeliveryRecord.deleteMany({});
      if (tx.recurringInvoiceOccurrence) await tx.recurringInvoiceOccurrence.deleteMany({});
      if (tx.recurringInvoiceItem) await tx.recurringInvoiceItem.deleteMany({});
      if (tx.recurringInvoice) await tx.recurringInvoice.deleteMany({});
      if (tx.inventoryTrackingEvent) await tx.inventoryTrackingEvent.deleteMany({});
      if (tx.inventorySerial) await tx.inventorySerial.deleteMany({});
      if (tx.warehouseBatchStock) await tx.warehouseBatchStock.deleteMany({});
      if (tx.inventoryBatch) await tx.inventoryBatch.deleteMany({});
      if (tx.warehouseStockAdjustment) await tx.warehouseStockAdjustment.deleteMany({});
      if (tx.warehouseTransferItem) await tx.warehouseTransferItem.deleteMany({});
      if (tx.warehouseTransfer) await tx.warehouseTransfer.deleteMany({});
      if (tx.customerRefund) await tx.customerRefund.deleteMany({});
      if (tx.creditNoteItem) await tx.creditNoteItem.deleteMany({});
      if (tx.creditNote) await tx.creditNote.deleteMany({});
      if (tx.salesReturnItem) await tx.salesReturnItem.deleteMany({});
      if (tx.salesReturn) await tx.salesReturn.deleteMany({});
      if (tx.goodsReceivingNoteItem) await tx.goodsReceivingNoteItem.deleteMany({});
      if (tx.goodsReceivingNote) await tx.goodsReceivingNote.deleteMany({});
      if (tx.purchaseOrderItem) await tx.purchaseOrderItem.deleteMany({});
      await tx.payoutReceipt.deleteMany({});
      await tx.paymentReceipt.deleteMany({});
      await tx.invoiceItem.deleteMany({});
      await tx.quotationItem.deleteMany({});
      await tx.invoice.deleteMany({});
      await tx.quotation.deleteMany({});
      await tx.expense.deleteMany({});
      if (tx.purchaseOrder) await tx.purchaseOrder.deleteMany({});
      if (tx.warehouseStock) await tx.warehouseStock.deleteMany({});
      await tx.stockMovement.deleteMany({});
      if (tx.warehouse) await tx.warehouse.deleteMany({});
      await tx.product.deleteMany({});
      await tx.vendor.deleteMany({});
      await tx.client.deleteMany({});
      await tx.business.deleteMany({});

      // 1. Restore Business
      if (business) {
        const restoredBusiness = await tx.business.create({
          data: {
            id: business.id,
            name: business.name || "Amnay all",
            plan: business.plan || "Basic Plan",
            email: business.email || null,
            phone: business.phone || null,
            address: business.address || null,
            city: business.city || null,
            country: business.country || "Morocco",
            taxId: business.taxId || null,
            currency: business.currency || "MAD",
            logoUrl: business.logoUrl || null,
            bankDetails: business.bankDetails || null,
            taxLabel: business.taxLabel || "VAT",
            invoicePrefix: business.invoicePrefix || "A",
            quotePrefix: business.quotePrefix || "Q",
            defaultTerms: business.defaultTerms || null,
            defaultNotes: business.defaultNotes || null,
            paymentDueDays: business.paymentDueDays !== undefined ? business.paymentDueDays : 15,
            createdAt: business.createdAt ? new Date(business.createdAt) : new Date(),
            updatedAt: business.updatedAt ? new Date(business.updatedAt) : new Date(),
          },
        });

        // Reconnect preserved memberships and active sessions to restored Business
        if (tx.businessMembership && snapshottedMemberships.length > 0) {
          const seenUsers = new Set<string>();
          for (const m of snapshottedMemberships) {
            if (seenUsers.has(m.userId)) continue;
            seenUsers.add(m.userId);
            await tx.businessMembership.create({
              data: {
                userId: m.userId,
                businessId: restoredBusiness.id,
                role: m.role,
              },
            });
          }
        }
        if (tx.session && snapshottedSessionIds.length > 0) {
          await tx.session.updateMany({
            where: { id: { in: snapshottedSessionIds } },
            data: { activeBusinessId: restoredBusiness.id },
          });
        }
      }

      // 2. Restore Clients
      for (const c of clients) {
        await tx.client.create({
          data: {
            id: c.id,
            businessId: c.businessId || business?.id,
            name: c.name,
            contactPerson: c.contactPerson || null,
            email: c.email || null,
            phone: c.phone || null,
            industry: c.industry || null,
            country: c.country || "Morocco",
            city: c.city || null,
            address: c.address || null,
            currency: c.currency || "MAD",
            taxId: c.taxId || null,
            status: c.status || "Active",
            notes: c.notes || null,
            createdAt: c.createdAt ? new Date(c.createdAt) : new Date(),
            updatedAt: c.updatedAt ? new Date(c.updatedAt) : new Date(),
          },
        });
      }

      // 3. Restore Vendors
      for (const v of vendors) {
        await tx.vendor.create({
          data: {
            id: v.id,
            businessId: v.businessId || business?.id,
            name: v.name,
            contactPerson: v.contactPerson || null,
            email: v.email || null,
            phone: v.phone || null,
            category: v.category || null,
            country: v.country || "Morocco",
            city: v.city || null,
            address: v.address || null,
            currency: v.currency || "MAD",
            taxId: v.taxId || null,
            bankDetails: v.bankDetails || null,
            status: v.status || "Active",
            notes: v.notes || null,
            createdAt: v.createdAt ? new Date(v.createdAt) : new Date(),
            updatedAt: v.updatedAt ? new Date(v.updatedAt) : new Date(),
          },
        });
      }

      // 4. Restore Products
      for (const p of products) {
        await tx.product.create({
          data: {
            id: p.id,
            businessId: p.businessId || business?.id,
            name: p.name,
            sku: p.sku,
            description: p.description || null,
            category: p.category || "General",
            unit: p.unit || "Pcs",
            sellingPrice: Number(p.sellingPrice) || 0,
            purchaseCost: Number(p.purchaseCost) || 0,
            taxRate: Number(p.taxRate) || 0,
            stockQuantity: Number(p.stockQuantity) || 0,
            reorderThreshold: Number(p.reorderThreshold) || 5,
            status: p.status || "Active",
            createdAt: p.createdAt ? new Date(p.createdAt) : new Date(),
            updatedAt: p.updatedAt ? new Date(p.updatedAt) : new Date(),
          },
        });
      }

      // 4.5 Restore Warehouses
      if (tx.warehouse && warehouses.length > 0) {
        let hasDefault = false;
        for (const wh of warehouses) {
          const isDef = Boolean(wh.isDefault) && !hasDefault;
          if (isDef) hasDefault = true;
          await tx.warehouse.create({
            data: {
              id: wh.id,
              businessId: wh.businessId || business?.id,
              name: wh.name,
              code: wh.code || null,
              address: wh.address || null,
              city: wh.city || null,
              country: wh.country || "Morocco",
              status: wh.status || "Active",
              isDefault: isDef,
              notes: wh.notes || null,
              createdAt: wh.createdAt ? new Date(wh.createdAt) : new Date(),
              updatedAt: wh.updatedAt ? new Date(wh.updatedAt) : new Date(),
            },
          });
        }
      }

      // 5. Restore Stock Movements
      for (const sm of stockMovements) {
        await tx.stockMovement.create({
          data: {
            id: sm.id,
            productId: sm.productId,
            warehouseId: (sm.warehouseId && validWarehouseIds.has(sm.warehouseId)) ? sm.warehouseId : null,
            type: sm.type,
            quantity: Number(sm.quantity) || 0,
            previousStock: Number(sm.previousStock) || 0,
            newStock: Number(sm.newStock) || 0,
            reference: sm.reference || null,
            reason: sm.reason || null,
            createdAt: sm.createdAt ? new Date(sm.createdAt) : new Date(),
          },
        });
      }

      // 5.5 Restore WarehouseStocks
      if (tx.warehouseStock && warehouseStocks.length > 0) {
        for (const ws of warehouseStocks) {
          await tx.warehouseStock.create({
            data: {
              id: ws.id,
              warehouseId: ws.warehouseId,
              productId: ws.productId,
              quantity: Number(ws.quantity) || 0,
              createdAt: ws.createdAt ? new Date(ws.createdAt) : new Date(),
              updatedAt: ws.updatedAt ? new Date(ws.updatedAt) : new Date(),
            },
          });
        }
      }

      // 5.6 Restore Warehouse Transfers
      if (tx.warehouseTransfer && warehouseTransfers.length > 0) {
        for (const wt of warehouseTransfers) {
          await tx.warehouseTransfer.create({
            data: {
              id: wt.id,
              businessId: wt.businessId || business?.id,
              transferNumber: wt.transferNumber,
              sourceWarehouseId: wt.sourceWarehouseId,
              destinationWarehouseId: wt.destinationWarehouseId,
              status: wt.status || "Draft",
              notes: wt.notes || null,
              transferDate: wt.transferDate ? new Date(wt.transferDate) : new Date(),
              createdAt: wt.createdAt ? new Date(wt.createdAt) : new Date(),
              updatedAt: wt.updatedAt ? new Date(wt.updatedAt) : new Date(),
            },
          });
        }
      }

      // 5.7 Restore Warehouse Transfer Items
      if (tx.warehouseTransferItem && warehouseTransferItems.length > 0) {
        for (const wti of warehouseTransferItems) {
          await tx.warehouseTransferItem.create({
            data: {
              id: wti.id,
              transferId: wti.transferId,
              productId: wti.productId,
              quantity: Number(wti.quantity) || 0,
              unit: wti.unit || "Pcs",
              notes: wti.notes || null,
              createdAt: wti.createdAt ? new Date(wti.createdAt) : new Date(),
              updatedAt: wti.updatedAt ? new Date(wti.updatedAt) : new Date(),
            },
          });
        }
      }

      // 5.8 Restore Warehouse Stock Adjustments
      if (tx.warehouseStockAdjustment && warehouseStockAdjustments.length > 0) {
        for (const wsa of warehouseStockAdjustments) {
          await tx.warehouseStockAdjustment.create({
            data: {
              id: wsa.id,
              businessId: wsa.businessId || business?.id,
              adjustmentNumber: wsa.adjustmentNumber,
              warehouseId: wsa.warehouseId,
              productId: wsa.productId,
              adjustmentType: wsa.adjustmentType || wsa.type || "Increase",
              quantity: Number(wsa.quantity) || 0,
              unit: wsa.unit || "Pcs",
              reason: wsa.reason || "",
              notes: wsa.notes || null,
              status: wsa.status || "Draft",
              confirmedAt: wsa.confirmedAt ? new Date(wsa.confirmedAt) : null,
              reversedAt: wsa.reversedAt ? new Date(wsa.reversedAt) : null,
              adjustmentDate: wsa.adjustmentDate ? new Date(wsa.adjustmentDate) : new Date(),
              createdAt: wsa.createdAt ? new Date(wsa.createdAt) : new Date(),
              updatedAt: wsa.updatedAt ? new Date(wsa.updatedAt) : new Date(),
            },
          });
        }
      }

      // 5.9 Restore Inventory Batches
      if (tx.inventoryBatch && inventoryBatches.length > 0) {
        for (const b of inventoryBatches) {
          await tx.inventoryBatch.create({
            data: {
              id: b.id,
              businessId: b.businessId || business?.id,
              productId: b.productId,
              lotNumber: b.lotNumber,
              manufactureDate: b.manufactureDate ? new Date(b.manufactureDate) : null,
              expirationDate: b.expirationDate ? new Date(b.expirationDate) : null,
              supplierReference: b.supplierReference || null,
              notes: b.notes || null,
              createdAt: b.createdAt ? new Date(b.createdAt) : new Date(),
              updatedAt: b.updatedAt ? new Date(b.updatedAt) : new Date(),
            },
          });
        }
      }

      // 5.10 Restore Warehouse Batch Stocks
      if (tx.warehouseBatchStock && warehouseBatchStocks.length > 0) {
        for (const wbs of warehouseBatchStocks) {
          await tx.warehouseBatchStock.create({
            data: {
              id: wbs.id,
              warehouseId: wbs.warehouseId,
              batchId: wbs.batchId,
              quantity: Number(wbs.quantity) || 0,
              createdAt: wbs.createdAt ? new Date(wbs.createdAt) : new Date(),
              updatedAt: wbs.updatedAt ? new Date(wbs.updatedAt) : new Date(),
            },
          });
        }
      }

      // 5.11 Restore Inventory Serials
      if (tx.inventorySerial && inventorySerials.length > 0) {
        for (const s of inventorySerials) {
          await tx.inventorySerial.create({
            data: {
              id: s.id,
              businessId: s.businessId || business?.id,
              productId: s.productId,
              serialNumber: s.serialNumber,
              warehouseId: s.warehouseId || null,
              batchId: s.batchId || null,
              status: s.status || "Available",
              createdAt: s.createdAt ? new Date(s.createdAt) : new Date(),
              updatedAt: s.updatedAt ? new Date(s.updatedAt) : new Date(),
            },
          });
        }
      }

      // 5.12 Restore Inventory Tracking Events
      if (tx.inventoryTrackingEvent && inventoryTrackingEvents.length > 0) {
        for (const ev of inventoryTrackingEvents) {
          await tx.inventoryTrackingEvent.create({
            data: {
              id: ev.id,
              businessId: ev.businessId || business?.id,
              productId: ev.productId,
              warehouseId: ev.warehouseId || null,
              batchId: ev.batchId || null,
              serialId: ev.serialId || null,
              action: ev.action,
              quantity: Number(ev.quantity) || 1,
              sourceRef: ev.sourceRef || null,
              stockMovementId: ev.stockMovementId || null,
              notes: ev.notes || null,
              createdAt: ev.createdAt ? new Date(ev.createdAt) : new Date(),
            },
          });
        }
      }

      // 6. Restore Invoices
      for (const inv of invoices) {
        await tx.invoice.create({
          data: {
            id: inv.id,
            businessId: inv.businessId || business?.id,
            clientId: inv.clientId,
            invoiceNumber: inv.invoiceNumber,
            poNumber: inv.poNumber || null,
            invoiceDate: inv.invoiceDate ? new Date(inv.invoiceDate) : new Date(),
            dueDate: inv.dueDate ? new Date(inv.dueDate) : new Date(),
            status: inv.status || "Draft",
            subtotal: Number(inv.subtotal) || 0,
            discountType: inv.discountType || "PERCENT",
            discountValue: Number(inv.discountValue) || 0,
            discountTotal: Number(inv.discountTotal) || 0,
            taxTotal: Number(inv.taxTotal) || 0,
            total: Number(inv.total) || 0,
            paidAmount: Number(inv.paidAmount) || 0,
            currency: inv.currency || "MAD",
            notes: inv.notes || null,
            terms: inv.terms || null,
            createdAt: inv.createdAt ? new Date(inv.createdAt) : new Date(),
            updatedAt: inv.updatedAt ? new Date(inv.updatedAt) : new Date(),
          },
        });
      }

      // 7. Restore Invoice Items
      for (const item of invoiceItems) {
        await tx.invoiceItem.create({
          data: {
            id: item.id,
            invoiceId: item.invoiceId,
            productId: item.productId || null,
            description: item.description,
            quantity: Number(item.quantity) || 1,
            unit: item.unit || "Hours",
            rate: Number(item.rate) || 0,
            taxRate: Number(item.taxRate) || 0,
            discount: Number(item.discount) || 0,
            amount: Number(item.amount) || 0,
            createdAt: item.createdAt ? new Date(item.createdAt) : new Date(),
            updatedAt: item.updatedAt ? new Date(item.updatedAt) : new Date(),
          },
        });
      }

      // 8. Restore Quotations
      for (const q of quotations) {
        await tx.quotation.create({
          data: {
            id: q.id,
            businessId: q.businessId || business?.id,
            clientId: q.clientId,
            quotationNumber: q.quotationNumber,
            quotationDate: q.quotationDate ? new Date(q.quotationDate) : new Date(),
            validUntil: q.validUntil ? new Date(q.validUntil) : new Date(),
            status: q.status || "Draft",
            subtotal: Number(q.subtotal) || 0,
            discountType: q.discountType || "PERCENT",
            discountValue: Number(q.discountValue) || 0,
            discountTotal: Number(q.discountTotal) || 0,
            taxTotal: Number(q.taxTotal) || 0,
            total: Number(q.total) || 0,
            currency: q.currency || "MAD",
            notes: q.notes || null,
            terms: q.terms || null,
            convertedInvoiceId: q.convertedInvoiceId || null,
            createdAt: q.createdAt ? new Date(q.createdAt) : new Date(),
            updatedAt: q.updatedAt ? new Date(q.updatedAt) : new Date(),
          },
        });
      }

      // 9. Restore Quotation Items
      for (const item of quotationItems) {
        await tx.quotationItem.create({
          data: {
            id: item.id,
            quotationId: item.quotationId,
            productId: item.productId || null,
            description: item.description,
            quantity: Number(item.quantity) || 1,
            unit: item.unit || "Hours",
            rate: Number(item.rate) || 0,
            taxRate: Number(item.taxRate) || 0,
            discount: Number(item.discount) || 0,
            amount: Number(item.amount) || 0,
            createdAt: item.createdAt ? new Date(item.createdAt) : new Date(),
            updatedAt: item.updatedAt ? new Date(item.updatedAt) : new Date(),
          },
        });
      }

      // 9.5 Restore Purchase Orders & Goods Receiving Notes
      if (tx.purchaseOrder && purchaseOrders.length > 0) {
        for (const po of purchaseOrders) {
          await tx.purchaseOrder.create({
            data: {
              id: po.id,
              businessId: po.businessId || business?.id,
              vendorId: po.vendorId,
              orderNumber: po.orderNumber,
              supplierReference: po.supplierReference || null,
              orderDate: po.orderDate ? new Date(po.orderDate) : new Date(),
              expectedDeliveryDate: po.expectedDeliveryDate ? new Date(po.expectedDeliveryDate) : null,
              deliveryAddress: po.deliveryAddress || null,
              status: po.status || "Draft",
              subtotal: Number(po.subtotal) || 0,
              discountType: po.discountType || "PERCENT",
              discountValue: Number(po.discountValue) || 0,
              discountTotal: Number(po.discountTotal) || 0,
              taxTotal: Number(po.taxTotal) || 0,
              total: Number(po.total) || 0,
              currency: po.currency || "MAD",
              notes: po.notes || null,
              terms: po.terms || null,
              createdAt: po.createdAt ? new Date(po.createdAt) : new Date(),
              updatedAt: po.updatedAt ? new Date(po.updatedAt) : new Date(),
            },
          });
        }
      }

      if (tx.purchaseOrderItem && purchaseOrderItems.length > 0) {
        for (const poi of purchaseOrderItems) {
          await tx.purchaseOrderItem.create({
            data: {
              id: poi.id,
              purchaseOrderId: poi.purchaseOrderId,
              productId: poi.productId || null,
              description: poi.description,
              quantity: Number(poi.quantity) || 1,
              receivedQuantity: Number(poi.receivedQuantity) || 0,
              unit: poi.unit || "Pcs",
              unitPrice: Number(poi.unitPrice) || 0,
              taxRate: Number(poi.taxRate) || 0,
              discount: Number(poi.discount) || 0,
              amount: Number(poi.amount) || 0,
              createdAt: poi.createdAt ? new Date(poi.createdAt) : new Date(),
              updatedAt: poi.updatedAt ? new Date(poi.updatedAt) : new Date(),
            },
          });
        }
      }

      if (tx.goodsReceivingNote && goodsReceivingNotes.length > 0) {
        for (const grn of goodsReceivingNotes) {
          await tx.goodsReceivingNote.create({
            data: {
              id: grn.id,
              businessId: grn.businessId || business?.id,
              purchaseOrderId: grn.purchaseOrderId,
              vendorId: grn.vendorId,
              warehouseId: (grn.warehouseId && validWarehouseIds.has(grn.warehouseId)) ? grn.warehouseId : null,
              grnNumber: grn.grnNumber,
              receiptDate: grn.receiptDate ? new Date(grn.receiptDate) : new Date(),
              deliveryReference: grn.deliveryReference || null,
              status: grn.status || "Confirmed",
              notes: grn.notes || null,
              createdAt: grn.createdAt ? new Date(grn.createdAt) : new Date(),
              updatedAt: grn.updatedAt ? new Date(grn.updatedAt) : new Date(),
            },
          });
        }
      }

      if (tx.goodsReceivingNoteItem && goodsReceivingNoteItems.length > 0) {
        for (const grni of goodsReceivingNoteItems) {
          await tx.goodsReceivingNoteItem.create({
            data: {
              id: grni.id,
              goodsReceivingNoteId: grni.goodsReceivingNoteId,
              purchaseOrderItemId: grni.purchaseOrderItemId,
              productId: grni.productId || null,
              description: grni.description,
              quantityOrdered: Number(grni.quantityOrdered) || 0,
              quantityReceived: Number(grni.quantityReceived) || 0,
              unit: grni.unit || "Pcs",
              condition: grni.condition || "Good",
              notes: grni.notes || null,
              createdAt: grni.createdAt ? new Date(grni.createdAt) : new Date(),
              updatedAt: grni.updatedAt ? new Date(grni.updatedAt) : new Date(),
            },
          });
        }
      }

      // 10. Restore Expenses
      for (const exp of expenses) {
        await tx.expense.create({
          data: {
            id: exp.id,
            businessId: exp.businessId || business?.id,
            vendorId: exp.vendorId || null,
            purchaseOrderId: exp.purchaseOrderId || null,
            expenseNumber: exp.expenseNumber || null,
            category: exp.category,
            vendorName: exp.vendorName || null,
            expenseDate: exp.expenseDate ? new Date(exp.expenseDate) : new Date(),
            amount: Number(exp.amount) || 0,
            taxRate: Number(exp.taxRate) || 0,
            taxAmount: Number(exp.taxAmount) || 0,
            totalAmount: Number(exp.totalAmount) || 0,
            paidAmount: Number(exp.paidAmount) || 0,
            currency: exp.currency || "MAD",
            paymentMode: exp.paymentMode || "Bank Transfer",
            status: exp.status || "Paid",
            reference: exp.reference || null,
            notes: exp.notes || null,
            receiptUrl: exp.receiptUrl || null,
            receiptName: exp.receiptName || null,
            createdAt: exp.createdAt ? new Date(exp.createdAt) : new Date(),
            updatedAt: exp.updatedAt ? new Date(exp.updatedAt) : new Date(),
          },
        });
      }

      // 11. Restore Payment Receipts
      for (const pr of paymentReceipts) {
        await tx.paymentReceipt.create({
          data: {
            id: pr.id,
            businessId: pr.businessId || business?.id,
            receiptNumber: pr.receiptNumber,
            clientId: pr.clientId,
            invoiceId: pr.invoiceId || null,
            paymentDate: pr.paymentDate ? new Date(pr.paymentDate) : new Date(),
            amount: Number(pr.amount) || 0,
            currency: pr.currency || "MAD",
            paymentMethod: pr.paymentMethod || "Bank Transfer",
            reference: pr.reference || null,
            notes: pr.notes || null,
            createdAt: pr.createdAt ? new Date(pr.createdAt) : new Date(),
            updatedAt: pr.updatedAt ? new Date(pr.updatedAt) : new Date(),
          },
        });
      }

      // 12. Restore Payout Receipts
      for (const po of payoutReceipts) {
        await tx.payoutReceipt.create({
          data: {
            id: po.id,
            businessId: po.businessId || business?.id,
            receiptNumber: po.receiptNumber,
            vendorId: po.vendorId || null,
            vendorName: po.vendorName || null,
            expenseId: po.expenseId || null,
            paymentDate: po.paymentDate ? new Date(po.paymentDate) : new Date(),
            amount: Number(po.amount) || 0,
            currency: po.currency || "MAD",
            paymentMethod: po.paymentMethod || "Bank Transfer",
            reference: po.reference || null,
            notes: po.notes || null,
            createdAt: po.createdAt ? new Date(po.createdAt) : new Date(),
            updatedAt: po.updatedAt ? new Date(po.updatedAt) : new Date(),
          },
        });
      }

      // 13. Restore Sales Returns
      if (tx.salesReturn && salesReturns.length > 0) {
        for (const sr of salesReturns) {
          await tx.salesReturn.create({
            data: {
              id: sr.id,
              businessId: sr.businessId || business?.id,
              clientId: sr.clientId,
              invoiceId: sr.invoiceId,
              warehouseId: (sr.warehouseId && validWarehouseIds.has(sr.warehouseId)) ? sr.warehouseId : null,
              returnNumber: sr.returnNumber,
              returnDate: sr.returnDate ? new Date(sr.returnDate) : new Date(),
              status: sr.status || "Draft",
              reason: sr.reason || null,
              notes: sr.notes || null,
              createdAt: sr.createdAt ? new Date(sr.createdAt) : new Date(),
              updatedAt: sr.updatedAt ? new Date(sr.updatedAt) : new Date(),
            },
          });
        }
      }

      // 14. Restore Sales Return Items
      if (tx.salesReturnItem && salesReturnItems.length > 0) {
        for (const sri of salesReturnItems) {
          await tx.salesReturnItem.create({
            data: {
              id: sri.id,
              salesReturnId: sri.salesReturnId,
              invoiceItemId: sri.invoiceItemId || null,
              productId: sri.productId || null,
              description: sri.description,
              quantity: Number(sri.quantity) || 1,
              unit: sri.unit || "Pcs",
              rate: Number(sri.rate) || 0,
              condition: sri.condition || "Resaleable",
              restockAction: sri.restockAction || "RESTOCK",
              restocked: Boolean(sri.restocked),
              createdAt: sri.createdAt ? new Date(sri.createdAt) : new Date(),
              updatedAt: sri.updatedAt ? new Date(sri.updatedAt) : new Date(),
            },
          });
        }
      }

      // 15. Restore Credit Notes
      if (tx.creditNote && creditNotes.length > 0) {
        for (const cn of creditNotes) {
          await tx.creditNote.create({
            data: {
              id: cn.id,
              businessId: cn.businessId || business?.id,
              clientId: cn.clientId,
              invoiceId: cn.invoiceId,
              salesReturnId: cn.salesReturnId || null,
              creditNoteNumber: cn.creditNoteNumber,
              creditNoteDate: cn.creditNoteDate ? new Date(cn.creditNoteDate) : new Date(),
              status: cn.status || "Issued",
              subtotal: Number(cn.subtotal) || 0,
              discountTotal: Number(cn.discountTotal) || 0,
              taxTotal: Number(cn.taxTotal) || 0,
              total: Number(cn.total) || 0,
              refundedAmount: Number(cn.refundedAmount) || 0,
              currency: cn.currency || "MAD",
              reason: cn.reason || null,
              notes: cn.notes || null,
              createdAt: cn.createdAt ? new Date(cn.createdAt) : new Date(),
              updatedAt: cn.updatedAt ? new Date(cn.updatedAt) : new Date(),
            },
          });
        }
      }

      // 16. Restore Credit Note Items
      if (tx.creditNoteItem && creditNoteItems.length > 0) {
        for (const cni of creditNoteItems) {
          await tx.creditNoteItem.create({
            data: {
              id: cni.id,
              creditNoteId: cni.creditNoteId,
              invoiceItemId: cni.invoiceItemId || null,
              productId: cni.productId || null,
              description: cni.description,
              quantity: Number(cni.quantity) || 1,
              unit: cni.unit || "Pcs",
              rate: Number(cni.rate) || 0,
              taxRate: Number(cni.taxRate) || 0,
              discount: Number(cni.discount) || 0,
              amount: Number(cni.amount) || 0,
              createdAt: cni.createdAt ? new Date(cni.createdAt) : new Date(),
              updatedAt: cni.updatedAt ? new Date(cni.updatedAt) : new Date(),
            },
          });
        }
      }

      // 17. Restore Customer Refunds
      if (tx.customerRefund && customerRefunds.length > 0) {
        for (const rf of customerRefunds) {
          await tx.customerRefund.create({
            data: {
              id: rf.id,
              businessId: rf.businessId || business?.id,
              clientId: rf.clientId,
              creditNoteId: rf.creditNoteId,
              invoiceId: rf.invoiceId || null,
              refundNumber: rf.refundNumber,
              refundDate: rf.refundDate ? new Date(rf.refundDate) : new Date(),
              amount: Number(rf.amount) || 0,
              currency: rf.currency || "MAD",
              paymentMethod: rf.paymentMethod || "Bank Transfer",
              reference: rf.reference || null,
              notes: rf.notes || null,
              createdAt: rf.createdAt ? new Date(rf.createdAt) : new Date(),
              updatedAt: rf.updatedAt ? new Date(rf.updatedAt) : new Date(),
            },
          });
        }
      }
    } else {
      // Merge mode: Upsert records
      if (business) {
        await tx.business.upsert({
          where: { id: business.id },
          create: { ...business, createdAt: new Date(business.createdAt), updatedAt: new Date() },
          update: { ...business, updatedAt: new Date() },
        });
      }
      for (const c of clients) {
        await tx.client.upsert({
          where: { id: c.id },
          create: { ...c, createdAt: new Date(c.createdAt), updatedAt: new Date() },
          update: { ...c, updatedAt: new Date() },
        });
      }
      for (const v of vendors) {
        await tx.vendor.upsert({
          where: { id: v.id },
          create: { ...v, createdAt: new Date(v.createdAt), updatedAt: new Date() },
          update: { ...v, updatedAt: new Date() },
        });
      }
      for (const p of products) {
        await tx.product.upsert({
          where: { id: p.id },
          create: { ...p, createdAt: new Date(p.createdAt), updatedAt: new Date() },
          update: { ...p, updatedAt: new Date() },
        });
      }
      for (const inv of invoices) {
        await tx.invoice.upsert({
          where: { id: inv.id },
          create: { ...inv, invoiceDate: new Date(inv.invoiceDate), dueDate: new Date(inv.dueDate), createdAt: new Date(inv.createdAt), updatedAt: new Date() },
          update: { ...inv, invoiceDate: new Date(inv.invoiceDate), dueDate: new Date(inv.dueDate), updatedAt: new Date() },
        });
      }
      for (const item of invoiceItems) {
        await tx.invoiceItem.upsert({
          where: { id: item.id },
          create: { ...item, createdAt: new Date(item.createdAt), updatedAt: new Date() },
          update: { ...item, updatedAt: new Date() },
        });
      }
    }
  });

  // Extract attachments safely if ZIP buffer provided
  let attachmentsRestored = 0;
  if (options.zipBuffer && backup.manifest?.attachments) {
    try {
      const zipInstance = await JSZip.loadAsync(options.zipBuffer);
      for (const att of backup.manifest.attachments) {
        const safeDiskPath = resolveSafeUploadPath(att.sourceUrl);
        if (!safeDiskPath) continue;

        // Path safety verification: must be within public/uploads
        const uploadsBase = path.resolve(process.cwd(), "public", "uploads");
        if (!safeDiskPath.startsWith(uploadsBase)) continue;

        // Check if file exists and overwrite safety rule
        let exists = false;
        try {
          await stat(safeDiskPath);
          exists = true;
        } catch {
          exists = false;
        }

        if (exists && !options.overwriteFiles) {
          // Do not overwrite existing files without explicit authorization
          continue;
        }

        const zipEntry = zipInstance.file(att.relativePath);
        if (zipEntry) {
          const buf = await zipEntry.async("nodebuffer");
          await mkdir(path.dirname(safeDiskPath), { recursive: true });
          await writeFile(safeDiskPath, buf);
          attachmentsRestored++;
        }
      }
    } catch (e) {
      console.warn("Could not unpack attachments from ZIP during restore:", e);
    }
  }

  return {
    success: true,
    restoredCounts: {
      business: business ? 1 : 0,
      clients: clients.length,
      vendors: vendors.length,
      products: products.length,
      stockMovements: stockMovements.length,
      invoices: invoices.length,
      invoiceItems: invoiceItems.length,
      quotations: quotations.length,
      quotationItems: quotationItems.length,
      expenses: expenses.length,
      paymentReceipts: paymentReceipts.length,
      payoutReceipts: payoutReceipts.length,
      warehouses: warehouses.length,
      warehouseStocks: warehouseStocks.length,
      warehouseTransfers: warehouseTransfers.length,
      warehouseTransferItems: warehouseTransferItems.length,
      warehouseStockAdjustments: warehouseStockAdjustments.length,
      inventoryBatches: inventoryBatches.length,
      warehouseBatchStocks: warehouseBatchStocks.length,
      inventorySerials: inventorySerials.length,
      inventoryTrackingEvents: inventoryTrackingEvents.length,
    },
    attachmentsRestored,
  };
}

/**
 * Generates RFC 4180 compliant CSV exports for individual modules.
 */
export async function generateModuleCSV(
  moduleName: string,
  db: any = prisma
): Promise<{ csv: string; filename: string }> {
  const sanitize = (val: any) => {
    if (val === null || val === undefined) return '""';
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
  };

  const toCSV = (headers: string[], rows: any[][]) => {
    return [
      headers.map(sanitize).join(","),
      ...rows.map((row) => row.map(sanitize).join(",")),
    ].join("\r\n");
  };

  const dateStr = new Date().toISOString().slice(0, 10);

  switch (moduleName.toLowerCase()) {
    case "clients": {
      const records = await db.client.findMany({
        include: { _count: { select: { invoices: true } } },
        orderBy: { name: "asc" },
      });
      const headers = [
        "Client ID",
        "Company Name",
        "Contact Person",
        "Email",
        "Phone",
        "Tax ID",
        "City",
        "Country",
        "Address",
        "Currency",
        "Status",
        "Invoices Count",
      ];
      const rows = records.map((c: any) => [
        c.id,
        c.name,
        c.contactPerson,
        c.email,
        c.phone,
        c.taxId,
        c.city,
        c.country,
        c.address,
        c.currency,
        c.status,
        c._count.invoices,
      ]);
      return { csv: toCSV(headers, rows), filename: `clients-export-${dateStr}.csv` };
    }

    case "vendors": {
      const records = await db.vendor.findMany({
        include: { _count: { select: { expenses: true } } },
        orderBy: { name: "asc" },
      });
      const headers = [
        "Vendor ID",
        "Vendor Name",
        "Contact Person",
        "Email",
        "Phone",
        "Category",
        "Tax ID",
        "Bank Details",
        "City",
        "Country",
        "Currency",
        "Status",
        "Expenses Count",
      ];
      const rows = records.map((v: any) => [
        v.id,
        v.name,
        v.contactPerson,
        v.email,
        v.phone,
        v.category,
        v.taxId,
        v.bankDetails,
        v.city,
        v.country,
        v.currency,
        v.status,
        v._count.expenses,
      ]);
      return { csv: toCSV(headers, rows), filename: `vendors-export-${dateStr}.csv` };
    }

    case "products": {
      const records = await db.product.findMany({ orderBy: { name: "asc" } });
      const headers = [
        "Product ID",
        "SKU",
        "Name",
        "Category",
        "Unit",
        "Selling Price",
        "Purchase Cost",
        "Tax Rate (%)",
        "Stock Quantity",
        "Reorder Threshold",
        "Status",
        "Description",
      ];
      const rows = records.map((p: any) => [
        p.id,
        p.sku,
        p.name,
        p.category,
        p.unit,
        p.sellingPrice.toFixed(2),
        p.purchaseCost.toFixed(2),
        p.taxRate,
        p.stockQuantity,
        p.reorderThreshold,
        p.status,
        p.description,
      ]);
      return { csv: toCSV(headers, rows), filename: `products-inventory-export-${dateStr}.csv` };
    }

    case "invoices": {
      const records = await db.invoice.findMany({
        include: { client: true },
        orderBy: { invoiceDate: "desc" },
      });
      const headers = [
        "Invoice ID",
        "Invoice Number",
        "Date",
        "Due Date",
        "Client Name",
        "Client Email",
        "Client Tax ID",
        "Status",
        "Subtotal",
        "Discount Type",
        "Discount Value",
        "Discount Total",
        "Tax Total",
        "Total",
        "Paid Amount",
        "Balance Due",
        "Currency",
        "Notes",
      ];
      const rows = records.map((inv: any) => {
        const balance = Math.max(0, inv.total - inv.paidAmount);
        return [
          inv.id,
          inv.invoiceNumber,
          inv.invoiceDate ? new Date(inv.invoiceDate).toISOString().slice(0, 10) : "",
          inv.dueDate ? new Date(inv.dueDate).toISOString().slice(0, 10) : "",
          inv.client?.name || "",
          inv.client?.email || "",
          inv.client?.taxId || "",
          inv.status,
          inv.subtotal.toFixed(2),
          inv.discountType,
          inv.discountValue,
          inv.discountTotal.toFixed(2),
          inv.taxTotal.toFixed(2),
          inv.total.toFixed(2),
          inv.paidAmount.toFixed(2),
          balance.toFixed(2),
          inv.currency,
          inv.notes,
        ];
      });
      return { csv: toCSV(headers, rows), filename: `invoices-export-${dateStr}.csv` };
    }

    case "invoice-items": {
      const records = await db.invoiceItem.findMany({
        include: { invoice: { include: { client: true } }, product: true },
        orderBy: { createdAt: "desc" },
      });
      const headers = [
        "Item ID",
        "Invoice Number",
        "Invoice Date",
        "Client Name",
        "Product SKU",
        "Description",
        "Quantity",
        "Unit",
        "Rate",
        "Tax Rate (%)",
        "Discount",
        "Line Total",
        "Currency",
      ];
      const rows = records.map((item: any) => [
        item.id,
        item.invoice?.invoiceNumber || "",
        item.invoice?.invoiceDate ? new Date(item.invoice.invoiceDate).toISOString().slice(0, 10) : "",
        item.invoice?.client?.name || "",
        item.product?.sku || "",
        item.description,
        item.quantity,
        item.unit,
        item.rate.toFixed(2),
        item.taxRate,
        item.discount,
        item.amount.toFixed(2),
        item.invoice?.currency || "MAD",
      ]);
      return { csv: toCSV(headers, rows), filename: `invoice-items-export-${dateStr}.csv` };
    }

    case "quotations": {
      const records = await db.quotation.findMany({
        include: { client: true },
        orderBy: { quotationDate: "desc" },
      });
      const headers = [
        "Quotation ID",
        "Quotation Number",
        "Date",
        "Valid Until",
        "Client Name",
        "Status",
        "Subtotal",
        "Discount Total",
        "Tax Total",
        "Total",
        "Currency",
        "Converted Invoice ID",
        "Notes",
      ];
      const rows = records.map((q: any) => [
        q.id,
        q.quotationNumber,
        q.quotationDate ? new Date(q.quotationDate).toISOString().slice(0, 10) : "",
        q.validUntil ? new Date(q.validUntil).toISOString().slice(0, 10) : "",
        q.client?.name || "",
        q.status,
        q.subtotal.toFixed(2),
        q.discountTotal.toFixed(2),
        q.taxTotal.toFixed(2),
        q.total.toFixed(2),
        q.currency,
        q.convertedInvoiceId || "",
        q.notes,
      ]);
      return { csv: toCSV(headers, rows), filename: `quotations-export-${dateStr}.csv` };
    }

    case "expenses": {
      const records = await db.expense.findMany({
        include: { vendor: true },
        orderBy: { expenseDate: "desc" },
      });
      const headers = [
        "Expense ID",
        "Expense Number",
        "Date",
        "Category",
        "Vendor Name",
        "Payment Mode",
        "Status",
        "Amount (Pre-Tax)",
        "Tax Rate (%)",
        "Tax Amount",
        "Total Amount",
        "Paid Amount",
        "Currency",
        "Reference",
        "Receipt File",
      ];
      const rows = records.map((exp: any) => [
        exp.id,
        exp.expenseNumber || "",
        exp.expenseDate ? new Date(exp.expenseDate).toISOString().slice(0, 10) : "",
        exp.category,
        exp.vendor?.name || exp.vendorName || "",
        exp.paymentMode,
        exp.status,
        exp.amount.toFixed(2),
        exp.taxRate,
        exp.taxAmount.toFixed(2),
        exp.totalAmount.toFixed(2),
        exp.paidAmount.toFixed(2),
        exp.currency,
        exp.reference || "",
        exp.receiptName || exp.receiptUrl || "",
      ]);
      return { csv: toCSV(headers, rows), filename: `expenses-export-${dateStr}.csv` };
    }

    case "payment-receipts": {
      const records = await db.paymentReceipt.findMany({
        include: { client: true, invoice: true },
        orderBy: { paymentDate: "desc" },
      });
      const headers = [
        "Receipt ID",
        "Receipt Number",
        "Date",
        "Client Name",
        "Invoice Number",
        "Payment Method",
        "Reference",
        "Amount Received",
        "Currency",
        "Notes",
      ];
      const rows = records.map((pr: any) => [
        pr.id,
        pr.receiptNumber,
        pr.paymentDate ? new Date(pr.paymentDate).toISOString().slice(0, 10) : "",
        pr.client?.name || "",
        pr.invoice?.invoiceNumber || "",
        pr.paymentMethod,
        pr.reference || "",
        pr.amount.toFixed(2),
        pr.currency,
        pr.notes || "",
      ]);
      return { csv: toCSV(headers, rows), filename: `payment-receipts-export-${dateStr}.csv` };
    }

    case "payout-receipts": {
      const records = await db.payoutReceipt.findMany({
        include: { vendor: true, expense: true },
        orderBy: { paymentDate: "desc" },
      });
      const headers = [
        "Payout ID",
        "Receipt Number",
        "Date",
        "Vendor Name",
        "Expense Reference",
        "Payment Method",
        "Reference",
        "Amount Paid",
        "Currency",
        "Notes",
      ];
      const rows = records.map((po: any) => [
        po.id,
        po.receiptNumber,
        po.paymentDate ? new Date(po.paymentDate).toISOString().slice(0, 10) : "",
        po.vendor?.name || po.vendorName || "",
        po.expense?.reference || po.expense?.expenseNumber || "",
        po.paymentMethod,
        po.reference || "",
        po.amount.toFixed(2),
        po.currency,
        po.notes || "",
      ]);
      return { csv: toCSV(headers, rows), filename: `payout-receipts-export-${dateStr}.csv` };
    }

    case "purchase-orders": {
      const records = db.purchaseOrder
        ? await db.purchaseOrder.findMany({
            include: { vendor: true },
            orderBy: { orderDate: "desc" },
          })
        : [];
      const headers = [
        "PO ID",
        "Order Number",
        "Date",
        "Expected Delivery",
        "Vendor Name",
        "Vendor Email",
        "Supplier Ref",
        "Status",
        "Subtotal",
        "Discount Total",
        "Tax Total",
        "Total",
        "Currency",
        "Notes",
      ];
      const rows = records.map((po: any) => [
        po.id,
        po.orderNumber,
        po.orderDate ? new Date(po.orderDate).toISOString().slice(0, 10) : "",
        po.expectedDeliveryDate ? new Date(po.expectedDeliveryDate).toISOString().slice(0, 10) : "",
        po.vendor?.name || "",
        po.vendor?.email || "",
        po.supplierReference || "",
        po.status,
        Number(po.subtotal).toFixed(2),
        Number(po.discountTotal).toFixed(2),
        Number(po.taxTotal).toFixed(2),
        Number(po.total).toFixed(2),
        po.currency || "MAD",
        po.notes || "",
      ]);
      return { csv: toCSV(headers, rows), filename: `purchase-orders-export-${dateStr}.csv` };
    }

    case "goods-receiving": {
      const records = db.goodsReceivingNote
        ? await db.goodsReceivingNote.findMany({
            include: { vendor: true, purchaseOrder: true, warehouse: true },
            orderBy: { receiptDate: "desc" },
          })
        : [];
      const headers = [
        "GRN ID",
        "GRN Number",
        "Date",
        "PO Number",
        "Vendor Name",
        "Warehouse",
        "Delivery Ref",
        "Status",
        "Notes",
      ];
      const rows = records.map((grn: any) => [
        grn.id,
        grn.grnNumber,
        grn.receiptDate ? new Date(grn.receiptDate).toISOString().slice(0, 10) : "",
        grn.purchaseOrder?.orderNumber || "",
        grn.vendor?.name || "",
        grn.warehouse?.name || "Default Warehouse",
        grn.deliveryReference || "",
        grn.status,
        grn.notes || "",
      ]);
      return { csv: toCSV(headers, rows), filename: `goods-receiving-export-${dateStr}.csv` };
    }

    case "warehouses": {
      const records = db.warehouse
        ? await db.warehouse.findMany({
            include: { stocks: true },
            orderBy: [{ isDefault: "desc" }, { name: "asc" }],
          })
        : [];
      const headers = [
        "Warehouse ID",
        "Warehouse Name",
        "Code",
        "Address",
        "City",
        "Country",
        "Status",
        "Is Default",
        "Stocked Items Count",
        "Total Quantity",
      ];
      const rows = records.map((wh: any) => {
        const totalQty = (wh.stocks || []).reduce(
          (sum: number, s: any) => sum + Number(s.quantity || 0),
          0
        );
        return [
          wh.id,
          wh.name,
          wh.code || "",
          wh.address || "",
          wh.city || "",
          wh.country || "Morocco",
          wh.status,
          wh.isDefault ? "YES" : "NO",
          wh.stocks?.length || 0,
          totalQty,
        ];
      });
      return { csv: toCSV(headers, rows), filename: `warehouses-export-${dateStr}.csv` };
    }

    case "warehouse-transfers": {
      const records = db.warehouseTransfer
        ? await db.warehouseTransfer.findMany({
            include: {
              sourceWarehouse: true,
              destinationWarehouse: true,
              items: {
                include: {
                  product: true,
                },
              },
            },
            orderBy: { createdAt: "desc" },
          })
        : [];
      const headers = [
        "Transfer Number",
        "Transfer Date",
        "Status",
        "Source Warehouse",
        "Destination Warehouse",
        "Line Items Count",
        "Total Quantity",
        "Notes",
      ];
      const rows = records.map((t: any) => {
        const totalQty = (t.items || []).reduce(
          (sum: number, item: any) => sum + Number(item.quantity || 0),
          0
        );
        return [
          t.transferNumber,
          t.transferDate ? new Date(t.transferDate).toISOString().split("T")[0] : "",
          t.status,
          t.sourceWarehouse?.name || "",
          t.destinationWarehouse?.name || "",
          t.items?.length || 0,
          totalQty,
          t.notes || "",
        ];
      });
      return { csv: toCSV(headers, rows), filename: `warehouse-transfers-export-${dateStr}.csv` };
    }

    case "stock-adjustments": {
      const records = db.warehouseStockAdjustment
        ? await db.warehouseStockAdjustment.findMany({
            include: {
              warehouse: true,
              product: true,
            },
            orderBy: { createdAt: "desc" },
          })
        : [];
      const headers = [
        "Adjustment Number",
        "Adjustment Date",
        "Status",
        "Warehouse",
        "Product Name",
        "Product SKU",
        "Type",
        "Quantity",
        "Unit",
        "Reason",
        "Notes",
      ];
      const rows = records.map((a: any) => [
        a.adjustmentNumber,
        a.adjustmentDate ? new Date(a.adjustmentDate).toISOString().split("T")[0] : "",
        a.status,
        a.warehouse?.name || "",
        a.product?.name || "",
        a.product?.sku || "",
        a.adjustmentType || a.type || "",
        Number(a.quantity || 0),
        a.unit || "Pcs",
        a.reason || "",
        a.notes || "",
      ]);
      return { csv: toCSV(headers, rows), filename: `stock-adjustments-export-${dateStr}.csv` };
    }

    case "batches": {
      const records = db.inventoryBatch
        ? await db.inventoryBatch.findMany({
            include: { product: true },
            orderBy: { createdAt: "desc" },
          })
        : [];
      const headers = [
        "Batch ID",
        "Product SKU",
        "Product Name",
        "Lot Number",
        "Manufacture Date",
        "Expiration Date",
        "Supplier Ref",
        "Notes",
      ];
      const rows = records.map((b: any) => [
        b.id,
        b.product?.sku || "",
        b.product?.name || "",
        b.lotNumber,
        b.manufactureDate ? new Date(b.manufactureDate).toISOString().slice(0, 10) : "",
        b.expirationDate ? new Date(b.expirationDate).toISOString().slice(0, 10) : "",
        b.supplierReference || "",
        b.notes || "",
      ]);
      return { csv: toCSV(headers, rows), filename: `inventory-batches-export-${dateStr}.csv` };
    }

    case "serials": {
      const records = db.inventorySerial
        ? await db.inventorySerial.findMany({
            include: { product: true, warehouse: true, batch: true },
            orderBy: { createdAt: "desc" },
          })
        : [];
      const headers = [
        "Serial ID",
        "Product SKU",
        "Product Name",
        "Serial Number",
        "Warehouse",
        "Status",
        "Batch Lot",
      ];
      const rows = records.map((s: any) => [
        s.id,
        s.product?.sku || "",
        s.product?.name || "",
        s.serialNumber,
        s.warehouse?.name || "Unassigned",
        s.status,
        s.batch?.lotNumber || "",
      ]);
      return { csv: toCSV(headers, rows), filename: `inventory-serials-export-${dateStr}.csv` };
    }

    default:
      throw new Error(`Unknown module '${moduleName}' for CSV export.`);
  }
}
