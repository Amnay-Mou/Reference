"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Building2,
  Plus,
  Search,
  Filter,
  Eye,
  Edit2,
  Trash2,
  Star,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Download,
  Package,
  Layers,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  X,
  Boxes,
  HelpCircle,
  ExternalLink,
  ShieldCheck,
  Check,
  AlertCircle,
  Info,
  SlidersHorizontal,
  RotateCcw,
  Ban,
  FileText,
  Calendar,
  Barcode,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { isCountBasedUnit, validateQuantityForUnit } from "@/lib/invoice-utils";

// ================= TYPES =================

interface WarehouseListItem {
  id: string;
  businessId: string;
  name: string;
  code: string | null;
  address: string | null;
  city: string | null;
  country: string;
  status: "Active" | "Inactive";
  isDefault: boolean;
  notes: string | null;
  totalItems: number;
  totalQuantity: number;
  createdAt: string;
  updatedAt: string;
}

interface WarehouseStockItem {
  id: string;
  warehouseId: string;
  productId: string;
  quantity: number;
  product: {
    id: string;
    name: string;
    sku: string;
    category: string;
    unit: string;
    sellingPrice: number;
    purchaseCost: number;
    stockQuantity: number;
    status: string;
  };
}

interface WarehouseDetail extends WarehouseListItem {
  stocks: WarehouseStockItem[];
  totalValue: number;
}

interface ReconciliationItem {
  productId: string;
  productName: string;
  sku: string;
  unit: string;
  globalStock: number;
  warehouseStockSum: number;
  difference: number;
  status: "IN_SYNC" | "DISCREPANCY";
  breakdown: Array<{
    warehouseId: string;
    warehouseName: string;
    warehouseCode: string | null;
    quantity: number;
  }>;
}

interface ReconciliationData {
  isSynchronized: boolean;
  totalProducts: number;
  synchronizedCount: number;
  discrepancyCount: number;
  totalGlobalUnits: number;
  totalWarehouseUnits: number;
  items: ReconciliationItem[];
}

interface TransferItem {
  id: string;
  transferId: string;
  productId: string;
  quantity: number;
  unit: string;
  notes: string | null;
  tracking?: {
    batchAllocations?: Array<{ batchId: string; quantity: number }>;
    serialNumbers?: string[];
    serialIds?: string[];
  } | null;
  product: {
    id: string;
    name: string;
    sku: string;
    unit: string;
    trackingMode?: "NONE" | "BATCH" | "SERIAL";
    trackingAllocated?: boolean;
  };
}

interface WarehouseTransfer {
  id: string;
  businessId: string;
  transferNumber: string;
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  status: "Draft" | "Confirmed" | "Reversed" | "Cancelled";
  notes: string | null;
  transferDate: string;
  createdAt: string;
  updatedAt: string;
  sourceWarehouse?: { id: string; name: string; code: string | null };
  destinationWarehouse?: { id: string; name: string; code: string | null };
  items?: TransferItem[];
}

interface WarehouseStockAdjustment {
  id: string;
  businessId: string;
  adjustmentNumber: string;
  warehouseId: string;
  productId: string;
  type?: "Increase" | "Decrease";
  adjustmentType?: "Increase" | "Decrease";
  quantity: number;
  unit: string;
  reason: string;
  notes: string | null;
  status: "Draft" | "Confirmed" | "Reversed" | "Cancelled";
  stockMovementId: string | null;
  adjustmentDate: string;
  createdAt: string;
  updatedAt: string;
  warehouse?: { id: string; name: string; code: string | null };
  product?: {
    id: string;
    name: string;
    sku: string;
    unit: string;
    stockQuantity: number;
    trackingMode?: "NONE" | "BATCH" | "SERIAL";
    trackingAllocated?: boolean;
  };
  tracking?: {
    batchId?: string;
    batch?: { lotNumber: string; expirationDate?: string | null; supplierReference?: string | null };
    serialNumbers?: string[];
    serialIds?: string[];
  } | null;
}

interface ProductOption {
  id: string;
  name: string;
  sku: string;
  unit: string;
  stockQuantity: number;
  trackingMode?: "NONE" | "BATCH" | "SERIAL";
  trackingAllocated?: boolean;
}

interface TraceBatch {
  id: string;
  lotNumber: string;
  batchNumber?: string;
  productId: string;
  manufactureDate?: string | null;
  expirationDate?: string | null;
  manufacturingDate?: string | null;
  expiryDate?: string | null;
  supplierReference?: string | null;
  initialQuantity?: number;
  currentQuantity?: number;
  status?: string;
  notes?: string | null;
  createdAt: string;
  product?: { id: string; name: string; sku: string; unit: string };
  warehouseStocks?: Array<{
    id: string;
    warehouseId: string;
    quantity: number;
    warehouse: { id: string; name: string; code: string | null };
  }>;
}

interface TraceSerial {
  id: string;
  serialNumber: string;
  productId: string;
  warehouseId?: string | null;
  batchId?: string | null;
  status: string;
  notes?: string | null;
  createdAt: string;
  product?: { id: string; name: string; sku: string; unit: string };
  warehouse?: { id: string; name: string; code: string | null } | null;
  batch?: { id: string; lotNumber?: string; batchNumber?: string } | null;
}

interface TraceEvent {
  id: string;
  action?: string;
  eventType?: string;
  quantity: number;
  sourceType?: string;
  sourceRef?: string | null;
  notes?: string | null;
  createdAt: string;
  warehouse?: { id: string; name: string; code: string | null } | null;
}

// ================= MAIN COMPONENT =================

export default function WarehousesPage() {
  const [activeTab, setActiveTab] = useState<"facilities" | "transfers" | "adjustments" | "traceability">("facilities");
  const [warehouses, setWarehouses] = useState<WarehouseListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [currency, setCurrency] = useState("MAD");

  // Notifications
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Common catalog products for dropdowns
  const [products, setProducts] = useState<ProductOption[]>([]);

  // Drawers & Modals for Warehouses
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState<WarehouseListItem | null>(null);
  const [viewWarehouse, setViewWarehouse] = useState<WarehouseDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [isReconcileDrawerOpen, setIsReconcileDrawerOpen] = useState(false);
  const [reconciliation, setReconciliation] = useState<ReconciliationData | null>(null);
  const [loadingReconcile, setLoadingReconcile] = useState(false);
  const [isInitModalOpen, setIsInitModalOpen] = useState(false);
  const [initializing, setInitializing] = useState(false);

  // Form State for Warehouse
  const [formData, setFormData] = useState({
    name: "",
    code: "",
    address: "",
    city: "",
    country: "Morocco",
    status: "Active" as "Active" | "Inactive",
    isDefault: false,
    notes: "",
  });
  const [submitting, setSubmitting] = useState(false);

  // ================= STATE FOR TRANSFERS =================
  const [transfers, setTransfers] = useState<WarehouseTransfer[]>([]);
  const [loadingTransfers, setLoadingTransfers] = useState(false);
  const [transferSearch, setTransferSearch] = useState("");
  const [transferStatusFilter, setTransferStatusFilter] = useState("ALL");
  const [isCreateTransferOpen, setIsCreateTransferOpen] = useState(false);
  const [transferDetail, setTransferDetail] = useState<WarehouseTransfer | null>(null);
  const [loadingTransferDetail, setLoadingTransferDetail] = useState(false);
  const [isReverseTransferModalOpen, setIsReverseTransferModalOpen] = useState(false);
  const [transferToReverse, setTransferToReverse] = useState<WarehouseTransfer | null>(null);
  const [transferReverseReason, setTransferReverseReason] = useState("");
  const [actionInProgress, setActionInProgress] = useState(false);

  // New Transfer form state
  interface TransferItemRow {
    productId: string;
    quantity: number | string;
    unit: string;
    notes: string;
    batchAllocations: Array<{ batchId: string; quantity: number }>;
    serialIds: string[];
  }

  const [newTransferData, setNewTransferData] = useState<{
    sourceWarehouseId: string;
    destinationWarehouseId: string;
    transferDate: string;
    notes: string;
    items: TransferItemRow[];
    confirmImmediately: boolean;
  }>({
    sourceWarehouseId: "",
    destinationWarehouseId: "",
    transferDate: new Date().toISOString().split("T")[0],
    notes: "",
    items: [{ productId: "", quantity: 1, unit: "Pcs", notes: "", batchAllocations: [], serialIds: [] }],
    confirmImmediately: false,
  });

  const [transferAvailableBatches, setTransferAvailableBatches] = useState<Record<string, any[]>>({});
  const [transferAvailableSerials, setTransferAvailableSerials] = useState<Record<string, any[]>>({});

  // Drawer tracking allocations state for drafts
  const [drawerTrackingAllocations, setDrawerTrackingAllocations] = useState<
    Record<string, { batchAllocations: Array<{ batchId: string; quantity: number }>; serialIds: string[] }>
  >({});
  const [drawerAvailableBatches, setDrawerAvailableBatches] = useState<Record<string, any[]>>({});
  const [drawerAvailableSerials, setDrawerAvailableSerials] = useState<Record<string, any[]>>({});
  const [drawerSavingTracking, setDrawerSavingTracking] = useState(false);

  // ================= STATE FOR ADJUSTMENTS =================
  const [adjustments, setAdjustments] = useState<WarehouseStockAdjustment[]>([]);
  const [loadingAdjustments, setLoadingAdjustments] = useState(false);
  const [adjustmentSearch, setAdjustmentSearch] = useState("");
  const [adjustmentStatusFilter, setAdjustmentStatusFilter] = useState("ALL");
  const [adjustmentTypeFilter, setAdjustmentTypeFilter] = useState("ALL");
  const [isCreateAdjustmentOpen, setIsCreateAdjustmentOpen] = useState(false);
  const [adjustmentDetail, setAdjustmentDetail] = useState<WarehouseStockAdjustment | null>(null);
  const [loadingAdjustmentDetail, setLoadingAdjustmentDetail] = useState(false);
  const [isReverseAdjustmentModalOpen, setIsReverseAdjustmentModalOpen] = useState(false);
  const [adjustmentToReverse, setAdjustmentToReverse] = useState<WarehouseStockAdjustment | null>(null);
  const [adjustmentReverseReason, setAdjustmentReverseReason] = useState("");

  // New Adjustment form state
  const [newAdjustmentData, setNewAdjustmentData] = useState({
    warehouseId: "",
    productId: "",
    type: "Increase" as "Increase" | "Decrease",
    quantity: 1,
    unit: "Pcs",
    reason: "Inventory Count / Correction",
    notes: "",
    adjustmentDate: new Date().toISOString().split("T")[0],
    confirmImmediately: false,
    batchId: "",
    isNewBatch: false,
    newBatch: { lotNumber: "", expirationDate: "", supplierReference: "" },
    serialNumbersText: "",
    serialIds: [] as string[],
  });
  const [adjAvailableBatches, setAdjAvailableBatches] = useState<any[]>([]);
  const [adjAvailableSerials, setAdjAvailableSerials] = useState<any[]>([]);

  // ================= STATE FOR TRACEABILITY =================
  const [traceSubTab, setTraceSubTab] = useState<"batches" | "serials">("batches");
  const [traceSearch, setTraceSearch] = useState("");
  const [traceProductFilter, setTraceProductFilter] = useState("ALL");
  const [traceWarehouseFilter, setTraceWarehouseFilter] = useState("ALL");
  const [traceStatusFilter, setTraceStatusFilter] = useState("ALL");
  const [traceBatches, setTraceBatches] = useState<TraceBatch[]>([]);
  const [traceSerials, setTraceSerials] = useState<TraceSerial[]>([]);
  const [loadingTraceability, setLoadingTraceability] = useState(false);
  const [selectedTraceItem, setSelectedTraceItem] = useState<{
    type: "batch" | "serial";
    data: any;
    events: TraceEvent[];
  } | null>(null);
  const [isTraceDrawerOpen, setIsTraceDrawerOpen] = useState(false);
  const [loadingTraceDetail, setLoadingTraceDetail] = useState(false);

  // ================= DATA FETCHING =================

  // Fetch Warehouses & Business Currency
  const fetchWarehouses = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (searchQuery) params.set("search", searchQuery);
      if (statusFilter !== "ALL") params.set("status", statusFilter);

      const [whRes, bizRes] = await Promise.all([
        fetch(`/api/warehouses?${params.toString()}`),
        fetch("/api/business"),
      ]);

      const whJson = await whRes.json();
      const bizJson = await bizRes.json();

      if (whJson.success) {
        setWarehouses(whJson.data || []);
      } else {
        setErrorMsg(whJson.error || "Failed to load warehouses.");
      }

      if (bizJson.success && bizJson.data?.currency) {
        setCurrency(bizJson.data.currency);
      }
    } catch (err: any) {
      console.error("Error fetching warehouses:", err);
      setErrorMsg("Failed to connect to server.");
    } finally {
      setLoading(false);
    }
  };

  // Fetch Products for dropdowns
  const fetchProducts = async () => {
    try {
      const res = await fetch("/api/products");
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setProducts(
          json.data.map((p: any) => ({
            id: p.id,
            name: p.name,
            sku: p.sku || "",
            unit: p.unit || "Pcs",
            stockQuantity: Number(p.stockQuantity) || 0,
            trackingMode: p.trackingMode || "NONE",
            trackingAllocated: Boolean(p.trackingAllocated),
          }))
        );
      }
    } catch (err) {
      console.error("Error fetching products:", err);
    }
  };

  // Fetch Transfers
  const fetchTransfers = async () => {
    try {
      setLoadingTransfers(true);
      const params = new URLSearchParams();
      if (transferSearch) params.set("search", transferSearch);
      if (transferStatusFilter !== "ALL") params.set("status", transferStatusFilter);

      const res = await fetch(`/api/warehouses/transfers?${params.toString()}`);
      const json = await res.json();
      if (json.success) {
        setTransfers(json.data || []);
      } else {
        setErrorMsg(json.error || "Failed to load transfers.");
      }
    } catch (err) {
      console.error("Error fetching transfers:", err);
      setErrorMsg("Failed to connect to transfers endpoint.");
    } finally {
      setLoadingTransfers(false);
    }
  };

  // Fetch Adjustments
  const fetchAdjustments = async () => {
    try {
      setLoadingAdjustments(true);
      const params = new URLSearchParams();
      if (adjustmentSearch) params.set("search", adjustmentSearch);
      if (adjustmentStatusFilter !== "ALL") params.set("status", adjustmentStatusFilter);
      if (adjustmentTypeFilter !== "ALL") params.set("type", adjustmentTypeFilter);

      const res = await fetch(`/api/warehouses/adjustments?${params.toString()}`);
      const json = await res.json();
      if (json.success) {
        const normalized = (json.data || []).map((a: any) => ({
          ...a,
          type: a.adjustmentType || a.type || "Increase",
          adjustmentType: a.adjustmentType || a.type || "Increase",
        }));
        setAdjustments(normalized);
      } else {
        setErrorMsg(json.error || "Failed to load stock adjustments.");
      }
    } catch (err) {
      console.error("Error fetching adjustments:", err);
      setErrorMsg("Failed to connect to adjustments endpoint.");
    } finally {
      setLoadingAdjustments(false);
    }
  };

  // Fetch Traceability Batches and Serials
  const fetchTraceability = async () => {
    try {
      setLoadingTraceability(true);
      const res = await fetch("/api/tracking");
      const json = await res.json();
      if (json.success) {
        setTraceBatches(json.batches || []);
        setTraceSerials(json.serials || []);
      } else {
        setErrorMsg(json.error || "Failed to load traceability inventory.");
      }
    } catch (err) {
      console.error("Error fetching traceability data:", err);
      setErrorMsg("Failed to connect to tracking endpoint.");
    } finally {
      setLoadingTraceability(false);
    }
  };

  // Open Traceability Drawer
  const handleOpenTraceDetail = async (type: "batch" | "serial", id: string) => {
    try {
      setLoadingTraceDetail(true);
      setIsTraceDrawerOpen(true);
      const action = type === "batch" ? "batch-traceability" : "serial-traceability";
      const param = type === "batch" ? `batchId=${id}` : `serialId=${id}`;
      const res = await fetch(`/api/tracking?action=${action}&${param}`);
      const json = await res.json();
      if (json.success) {
        const itemData = type === "batch" ? json.batch : json.serial;
        setSelectedTraceItem({
          type,
          data: itemData,
          events: itemData?.trackingEvents || itemData?.events || [],
        });
      } else {
        setErrorMsg(json.error || "Failed to load lifecycle events.");
      }
    } catch (err) {
      console.error("Error loading trace detail:", err);
      setErrorMsg("Failed to load item audit history.");
    } finally {
      setLoadingTraceDetail(false);
    }
  };

  useEffect(() => {
    fetchWarehouses();
    fetchProducts();

    // Check for deep-link URL parameters (e.g. ?tab=traceability&product=...)
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      const productParam = params.get("product");
      const warehouseParam = params.get("warehouse");
      if (tabParam === "traceability" || tabParam === "transfers" || tabParam === "adjustments" || tabParam === "facilities") {
        setActiveTab(tabParam as any);
      }
      if (productParam) {
        setTraceProductFilter(productParam);
      }
      if (warehouseParam) {
        setTraceWarehouseFilter(warehouseParam);
      }
    }
  }, [searchQuery, statusFilter]);

  useEffect(() => {
    if (activeTab === "transfers") {
      fetchTransfers();
    } else if (activeTab === "adjustments") {
      fetchAdjustments();
    } else if (activeTab === "traceability") {
      fetchTraceability();
    }
  }, [activeTab, transferSearch, transferStatusFilter, adjustmentSearch, adjustmentStatusFilter, adjustmentTypeFilter]);

  // Load Warehouse Detail
  const handleOpenDetail = async (id: string) => {
    try {
      setLoadingDetail(true);
      const res = await fetch(`/api/warehouses?id=${id}`);
      const json = await res.json();
      if (json.success) {
        setViewWarehouse(json.data);
      } else {
        setErrorMsg(json.error || "Failed to load warehouse details.");
      }
    } catch (err) {
      setErrorMsg("Error loading warehouse details.");
    } finally {
      setLoadingDetail(false);
    }
  };

  // Load Reconciliation
  const handleOpenReconciliation = async () => {
    try {
      setLoadingReconcile(true);
      setIsReconcileDrawerOpen(true);
      const res = await fetch("/api/warehouses?action=reconcile");
      const json = await res.json();
      if (json.success) {
        setReconciliation(json.data);
      } else {
        setErrorMsg(json.error || "Failed to execute inventory reconciliation.");
      }
    } catch (err) {
      setErrorMsg("Error communicating with reconciliation service.");
    } finally {
      setLoadingReconcile(false);
    }
  };

  // Open Warehouse Create Form
  const handleOpenCreate = () => {
    setEditingWarehouse(null);
    setFormData({
      name: "",
      code: "",
      address: "",
      city: "",
      country: "Morocco",
      status: "Active",
      isDefault: warehouses.length === 0,
      notes: "",
    });
    setIsFormOpen(true);
  };

  // Open Warehouse Edit Form
  const handleOpenEdit = (wh: WarehouseListItem) => {
    setEditingWarehouse(wh);
    setFormData({
      name: wh.name,
      code: wh.code || "",
      address: wh.address || "",
      city: wh.city || "",
      country: wh.country || "Morocco",
      status: wh.status,
      isDefault: wh.isDefault,
      notes: wh.notes || "",
    });
    setIsFormOpen(true);
  };

  // Submit Warehouse Form
  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setErrorMsg("Warehouse name is required.");
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg(null);

      const url = "/api/warehouses";
      const method = editingWarehouse ? "PUT" : "POST";
      const payload = editingWarehouse
        ? { id: editingWarehouse.id, ...formData }
        : formData;

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (json.success) {
        setSuccessMsg(
          editingWarehouse
            ? `Warehouse "${formData.name}" updated successfully.`
            : `Warehouse "${formData.name}" created successfully.`
        );
        setTimeout(() => setSuccessMsg(null), 3000);
        setIsFormOpen(false);
        fetchWarehouses();
        if (viewWarehouse && editingWarehouse && viewWarehouse.id === editingWarehouse.id) {
          handleOpenDetail(editingWarehouse.id);
        }
      } else {
        setErrorMsg(json.error || "Failed to save warehouse.");
      }
    } catch (err) {
      setErrorMsg("Error submitting warehouse form.");
    } finally {
      setSubmitting(false);
    }
  };

  // Set Default Warehouse
  const handleSetDefault = async (wh: WarehouseListItem) => {
    if (wh.isDefault) return;
    try {
      setErrorMsg(null);
      const res = await fetch("/api/warehouses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set-default", warehouseId: wh.id }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || `Warehouse "${wh.name}" is now the default location.`);
        setTimeout(() => setSuccessMsg(null), 3000);
        fetchWarehouses();
      } else {
        setErrorMsg(json.error || "Failed to set default warehouse.");
      }
    } catch (err) {
      setErrorMsg("Error designating default warehouse.");
    }
  };

  // Delete Warehouse
  const handleDeleteWarehouse = async (wh: WarehouseListItem) => {
    if (!confirm(`Are you sure you want to delete warehouse "${wh.name}"? This action cannot be undone.`)) {
      return;
    }
    try {
      setErrorMsg(null);
      const res = await fetch(`/api/warehouses?id=${wh.id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Warehouse deleted successfully.");
        setTimeout(() => setSuccessMsg(null), 3000);
        fetchWarehouses();
        if (viewWarehouse?.id === wh.id) {
          setViewWarehouse(null);
        }
      } else {
        setErrorMsg(json.error || "Failed to delete warehouse.");
      }
    } catch (err) {
      setErrorMsg("Error deleting warehouse.");
    }
  };

  // Run Non-Destructive Stock Initialization
  const handleInitializeStock = async () => {
    try {
      setInitializing(true);
      setErrorMsg(null);
      const res = await fetch("/api/warehouses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "initialize" }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Opening balances populated successfully.");
        setTimeout(() => setSuccessMsg(null), 4000);
        setIsInitModalOpen(false);
        fetchWarehouses();
        if (isReconcileDrawerOpen) {
          handleOpenReconciliation();
        }
      } else {
        setErrorMsg(json.error || "Stock initialization failed.");
      }
    } catch (err) {
      setErrorMsg("Error executing warehouse initialization.");
    } finally {
      setInitializing(false);
    }
  };

  // ================= TRANSFER ACTIONS =================

  const fetchBatchesForWarehouse = async (productId: string, warehouseId: string) => {
    if (!productId || !warehouseId) return [];
    try {
      const res = await fetch(`/api/tracking?action=batches&productId=${productId}&warehouseId=${warehouseId}`);
      const json = await res.json();
      return json.success ? (json.batches || []) : [];
    } catch {
      return [];
    }
  };

  const fetchSerialsForWarehouse = async (productId: string, warehouseId: string) => {
    if (!productId || !warehouseId) return [];
    try {
      const res = await fetch(`/api/tracking?action=serials&productId=${productId}&warehouseId=${warehouseId}`);
      const json = await res.json();
      return json.success ? (json.serials || []) : [];
    } catch {
      return [];
    }
  };

  const loadTransferTrackingOptions = async (warehouseId: string, productId: string) => {
    if (!warehouseId || !productId) return;
    const prod = products.find((p) => p.id === productId);
    if (!prod || prod.trackingMode === "NONE") return;

    const key = `${warehouseId}_${productId}`;
    if (prod.trackingMode === "BATCH") {
      const batches = await fetchBatchesForWarehouse(productId, warehouseId);
      setTransferAvailableBatches((prev) => ({ ...prev, [key]: batches }));
    } else if (prod.trackingMode === "SERIAL") {
      const serials = await fetchSerialsForWarehouse(productId, warehouseId);
      setTransferAvailableSerials((prev) => ({ ...prev, [key]: serials }));
    }
  };

  const handleOpenTransferDetail = async (id: string) => {
    try {
      setLoadingTransferDetail(true);
      const res = await fetch(`/api/warehouses/transfers?id=${id}`);
      const json = await res.json();
      if (json.success && json.data) {
        setTransferDetail(json.data);
        const t = json.data;
        const initialAlloc: Record<string, { batchAllocations: Array<{ batchId: string; quantity: number }>; serialIds: string[] }> = {};
        for (const it of t.items || []) {
          const prodMode = it.product?.trackingMode;
          let batches: Array<{ batchId: string; quantity: number }> = [];
          let serials: string[] = [];
          if (it.tracking) {
            batches = it.tracking.batchAllocations || [];
            serials = it.tracking.serialIds || [];
          }
          initialAlloc[it.productId] = {
            batchAllocations: batches,
            serialIds: serials,
          };
          if (t.sourceWarehouseId && (prodMode === "BATCH" || prodMode === "SERIAL")) {
            if (prodMode === "BATCH") {
              fetchBatchesForWarehouse(it.productId, t.sourceWarehouseId).then((bList) => {
                setDrawerAvailableBatches((prev) => ({ ...prev, [it.productId]: bList }));
              });
            } else if (prodMode === "SERIAL") {
              fetchSerialsForWarehouse(it.productId, t.sourceWarehouseId).then((sList) => {
                setDrawerAvailableSerials((prev) => ({ ...prev, [it.productId]: sList }));
              });
            }
          }
        }
        setDrawerTrackingAllocations(initialAlloc);
      } else {
        setErrorMsg(json.error || "Failed to load transfer detail.");
      }
    } catch (err) {
      setErrorMsg("Error loading transfer detail.");
    } finally {
      setLoadingTransferDetail(false);
    }
  };

  const handleSaveTransferTracking = async (transferId: string) => {
    try {
      setDrawerSavingTracking(true);
      setErrorMsg(null);
      const res = await fetch("/api/warehouses/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-tracking",
          id: transferId,
          itemTracking: drawerTrackingAllocations,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg("Tracking allocations saved to draft transfer.");
        setTimeout(() => setSuccessMsg(null), 3000);
        handleOpenTransferDetail(transferId);
      } else {
        setErrorMsg(json.error || "Failed to save tracking allocations.");
      }
    } catch (err) {
      setErrorMsg("Error saving tracking allocations.");
    } finally {
      setDrawerSavingTracking(false);
    }
  };

  const handleOpenCreateTransfer = () => {
    const defaultSource = warehouses.find((w) => w.isDefault)?.id || warehouses[0]?.id || "";
    const defaultDest = warehouses.find((w) => w.id !== defaultSource)?.id || "";
    const firstProd = products[0];
    setNewTransferData({
      sourceWarehouseId: defaultSource,
      destinationWarehouseId: defaultDest,
      transferDate: new Date().toISOString().split("T")[0],
      notes: "",
      items: [
        {
          productId: firstProd?.id || "",
          quantity: 1,
          unit: firstProd?.unit || "Pcs",
          notes: "",
          batchAllocations: [],
          serialIds: [],
        },
      ],
      confirmImmediately: false,
    });
    if (defaultSource && firstProd?.id) {
      loadTransferTrackingOptions(defaultSource, firstProd.id);
    }
    setIsCreateTransferOpen(true);
  };

  const handleSourceWarehouseChange = (newSourceWhId: string) => {
    setNewTransferData((prev) => {
      const resetItems = prev.items.map((it) => ({
        ...it,
        batchAllocations: [],
        serialIds: [],
      }));
      return {
        ...prev,
        sourceWarehouseId: newSourceWhId,
        items: resetItems,
      };
    });
    // Load tracking options for all products in the form
    newTransferData.items.forEach((it) => {
      if (it.productId) {
        loadTransferTrackingOptions(newSourceWhId, it.productId);
      }
    });
  };

  const handleAddTransferItem = () => {
    const firstProd = products[0];
    setNewTransferData((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          productId: firstProd?.id || "",
          quantity: 1,
          unit: firstProd?.unit || "Pcs",
          notes: "",
          batchAllocations: [],
          serialIds: [],
        },
      ],
    }));
    if (newTransferData.sourceWarehouseId && firstProd?.id) {
      loadTransferTrackingOptions(newTransferData.sourceWarehouseId, firstProd.id);
    }
  };

  const handleRemoveTransferItem = (index: number) => {
    if (newTransferData.items.length <= 1) return;
    setNewTransferData((prev) => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== index),
    }));
  };

  const handleUpdateTransferItem = (index: number, field: string, val: any) => {
    setNewTransferData((prev) => {
      const updated = [...prev.items];
      if (field === "productId") {
        const prod = products.find((p) => p.id === val);
        updated[index] = {
          ...updated[index],
          productId: val,
          unit: prod?.unit || "Pcs",
          batchAllocations: [],
          serialIds: [],
        };
        if (prev.sourceWarehouseId && val) {
          loadTransferTrackingOptions(prev.sourceWarehouseId, val);
        }
      } else {
        updated[index] = { ...updated[index], [field]: val };
      }
      return { ...prev, items: updated };
    });
  };

  const handleSubmitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTransferData.sourceWarehouseId || !newTransferData.destinationWarehouseId) {
      setErrorMsg("Both source and destination warehouses are required.");
      return;
    }
    if (newTransferData.sourceWarehouseId === newTransferData.destinationWarehouseId) {
      setErrorMsg("Source and destination warehouses must be different.");
      return;
    }
    if (newTransferData.items.length === 0) {
      setErrorMsg("At least one line item is required.");
      return;
    }

    const itemTracking: Record<string, any> = {};

    for (const item of newTransferData.items) {
      if (!item.productId) {
        setErrorMsg("Please select a valid product for every line item.");
        return;
      }
      const qtyNum = Number(item.quantity);
      const valRes = validateQuantityForUnit(qtyNum, item.unit);
      if (!valRes.valid) {
        setErrorMsg(valRes.error || "Invalid item quantity.");
        return;
      }

      const prod = products.find((p) => p.id === item.productId);
      if (prod?.trackingMode === "BATCH") {
        const allocatedQty = (item.batchAllocations || []).reduce((acc, b) => acc + (Number(b.quantity) || 0), 0);
        if (allocatedQty !== qtyNum) {
          setErrorMsg(
            `For BATCH product "${prod.name}", allocated batch total (${allocatedQty} ${item.unit}) must match transfer quantity (${qtyNum} ${item.unit}).`
          );
          return;
        }
        itemTracking[item.productId] = {
          batchAllocations: item.batchAllocations.filter((b) => Number(b.quantity) > 0),
        };
      } else if (prod?.trackingMode === "SERIAL") {
        const selectedCount = (item.serialIds || []).length;
        if (selectedCount !== qtyNum) {
          setErrorMsg(
            `For SERIAL product "${prod.name}", selected serial count (${selectedCount}) must match transfer quantity (${qtyNum}).`
          );
          return;
        }
        itemTracking[item.productId] = {
          serialIds: item.serialIds,
        };
      }
    }

    try {
      setActionInProgress(true);
      setErrorMsg(null);
      const res = await fetch("/api/warehouses/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          sourceWarehouseId: newTransferData.sourceWarehouseId,
          destinationWarehouseId: newTransferData.destinationWarehouseId,
          transferDate: newTransferData.transferDate,
          notes: newTransferData.notes,
          items: newTransferData.items.map((it) => ({
            productId: it.productId,
            quantity: Number(it.quantity),
            unit: it.unit,
            notes: it.notes,
          })),
          itemTracking: Object.keys(itemTracking).length > 0 ? itemTracking : undefined,
          confirmImmediately: newTransferData.confirmImmediately,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Transfer created successfully.");
        setTimeout(() => setSuccessMsg(null), 3000);
        setIsCreateTransferOpen(false);
        fetchTransfers();
        fetchWarehouses();
      } else {
        setErrorMsg(json.error || "Failed to create transfer.");
      }
    } catch (err: any) {
      setErrorMsg("Error creating transfer.");
    } finally {
      setActionInProgress(false);
    }
  };

  const handleConfirmTransfer = async (transferId: string, customItemTracking?: any) => {
    try {
      setActionInProgress(true);
      setErrorMsg(null);

      let trackingToSend = customItemTracking;
      if (!trackingToSend && transferDetail?.id === transferId) {
        trackingToSend = drawerTrackingAllocations;
      }

      // If drawer is open, check validation before confirming
      if (transferDetail?.id === transferId && transferDetail.status === "Draft") {
        for (const it of transferDetail.items || []) {
          const mode = it.product?.trackingMode;
          const alloc = (trackingToSend && trackingToSend[it.productId]) || {};
          const qty = Number(it.quantity);

          if (mode === "BATCH") {
            const batchSum = (alloc.batchAllocations || []).reduce(
              (acc: number, b: any) => acc + (Number(b.quantity) || 0),
              0
            );
            if (batchSum !== qty) {
              setErrorMsg(
                `Cannot confirm transfer: Batch allocation total (${batchSum} ${it.unit}) must equal transfer quantity (${qty} ${it.unit}) for "${it.product.name}".`
              );
              setActionInProgress(false);
              return;
            }
          } else if (mode === "SERIAL") {
            const serialCount = (alloc.serialIds || []).length;
            if (serialCount !== qty) {
              setErrorMsg(
                `Cannot confirm transfer: Please select exactly ${qty} serial number(s) for "${it.product.name}". Currently selected: ${serialCount}.`
              );
              setActionInProgress(false);
              return;
            }
          }
        }
      }

      const body: any = { action: "confirm", id: transferId };
      if (trackingToSend && Object.keys(trackingToSend).length > 0) {
        body.itemTracking = trackingToSend;
      }

      const res = await fetch("/api/warehouses/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Transfer confirmed successfully.");
        setTimeout(() => setSuccessMsg(null), 3000);
        fetchTransfers();
        fetchWarehouses();
        if (transferDetail?.id === transferId) {
          handleOpenTransferDetail(transferId);
        }
      } else {
        setErrorMsg(json.error || "Failed to confirm transfer.");
        if (json.error?.includes("batch allocations") || json.error?.includes("serial")) {
          // Open detail drawer automatically so user can complete allocations
          handleOpenTransferDetail(transferId);
        }
      }
    } catch (err) {
      setErrorMsg("Error confirming transfer.");
    } finally {
      setActionInProgress(false);
    }
  };

  const handleCancelTransfer = async (transferId: string) => {
    try {
      setActionInProgress(true);
      setErrorMsg(null);
      const res = await fetch("/api/warehouses/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", id: transferId }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Transfer cancelled.");
        setTimeout(() => setSuccessMsg(null), 3000);
        fetchTransfers();
        if (transferDetail?.id === transferId) {
          handleOpenTransferDetail(transferId);
        }
      } else {
        setErrorMsg(json.error || "Failed to cancel transfer.");
      }
    } catch (err) {
      setErrorMsg("Error cancelling transfer.");
    } finally {
      setActionInProgress(false);
    }
  };

  const handleDeleteTransfer = async (transferId: string) => {
    if (!confirm("Are you sure you want to delete this draft transfer?")) return;
    try {
      setActionInProgress(true);
      setErrorMsg(null);
      const res = await fetch(`/api/warehouses/transfers?id=${transferId}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Draft transfer deleted.");
        setTimeout(() => setSuccessMsg(null), 3000);
        fetchTransfers();
        if (transferDetail?.id === transferId) {
          setTransferDetail(null);
        }
      } else {
        setErrorMsg(json.error || "Failed to delete transfer.");
      }
    } catch (err) {
      setErrorMsg("Error deleting draft transfer.");
    } finally {
      setActionInProgress(false);
    }
  };

  const handleReverseTransferConfirm = async () => {
    if (!transferToReverse) return;
    try {
      setActionInProgress(true);
      setErrorMsg(null);
      const res = await fetch("/api/warehouses/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reverse",
          id: transferToReverse.id,
          reason: transferReverseReason || "Transfer reversal",
        }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Transfer reversed successfully.");
        setTimeout(() => setSuccessMsg(null), 3000);
        setIsReverseTransferModalOpen(false);
        setTransferToReverse(null);
        setTransferReverseReason("");
        fetchTransfers();
        fetchWarehouses();
        if (transferDetail?.id === transferToReverse.id) {
          handleOpenTransferDetail(transferToReverse.id);
        }
      } else {
        setErrorMsg(json.error || "Failed to reverse transfer.");
      }
    } catch (err) {
      setErrorMsg("Error reversing transfer.");
    } finally {
      setActionInProgress(false);
    }
  };

  // ================= ADJUSTMENT ACTIONS =================

  const handleOpenAdjustmentDetail = async (id: string) => {
    try {
      setLoadingAdjustmentDetail(true);
      const res = await fetch(`/api/warehouses/adjustments?id=${id}`);
      const json = await res.json();
      if (json.success && json.data) {
        const normalized = {
          ...json.data,
          type: json.data.adjustmentType || json.data.type || "Increase",
          adjustmentType: json.data.adjustmentType || json.data.type || "Increase",
        };
        setAdjustmentDetail(normalized);
      } else {
        setErrorMsg(json.error || "Failed to load stock adjustment.");
      }
    } catch (err) {
      setErrorMsg("Error loading adjustment detail.");
    } finally {
      setLoadingAdjustmentDetail(false);
    }
  };

  const loadAdjTrackingOptions = async (warehouseId: string, productId: string) => {
    if (!warehouseId || !productId) return;
    const prod = products.find((p) => p.id === productId);
    if (!prod || prod.trackingMode === "NONE") return;

    if (prod.trackingMode === "BATCH") {
      const batches = await fetchBatchesForWarehouse(productId, warehouseId);
      setAdjAvailableBatches(batches);
    } else if (prod.trackingMode === "SERIAL") {
      const serials = await fetchSerialsForWarehouse(productId, warehouseId);
      setAdjAvailableSerials(serials);
    }
  };

  const handleOpenCreateAdjustment = () => {
    const defaultWh = warehouses.find((w) => w.isDefault)?.id || warehouses[0]?.id || "";
    const firstProd = products[0];
    setNewAdjustmentData({
      warehouseId: defaultWh,
      productId: firstProd?.id || "",
      type: "Increase",
      quantity: 1,
      unit: firstProd?.unit || "Pcs",
      reason: "Inventory Count / Correction",
      notes: "",
      adjustmentDate: new Date().toISOString().split("T")[0],
      confirmImmediately: false,
      batchId: "",
      isNewBatch: false,
      newBatch: { lotNumber: "", expirationDate: "", supplierReference: "" },
      serialNumbersText: "",
      serialIds: [],
    });
    if (defaultWh && firstProd?.id) {
      loadAdjTrackingOptions(defaultWh, firstProd.id);
    }
    setIsCreateAdjustmentOpen(true);
  };

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdjustmentData.warehouseId) {
      setErrorMsg("Please select a warehouse location.");
      return;
    }
    if (!newAdjustmentData.productId) {
      setErrorMsg("Please select a product.");
      return;
    }
    const adjQtyNum = Number(newAdjustmentData.quantity);
    const adjValRes = validateQuantityForUnit(adjQtyNum, newAdjustmentData.unit);
    if (!adjValRes.valid) {
      setErrorMsg(adjValRes.error || "Invalid adjustment quantity.");
      return;
    }

    const prod = products.find((p) => p.id === newAdjustmentData.productId);
    let trackingOptions: any = undefined;

    if (prod?.trackingMode === "BATCH") {
      if (newAdjustmentData.type === "Increase") {
        if (newAdjustmentData.isNewBatch) {
          const lotNum = newAdjustmentData.newBatch.lotNumber.trim();
          if (!lotNum) {
            setErrorMsg("Please enter a lot number for the new batch.");
            return;
          }
          trackingOptions = {
            batch: {
              lotNumber: lotNum,
              expirationDate: newAdjustmentData.newBatch.expirationDate || undefined,
              supplierReference: newAdjustmentData.newBatch.supplierReference || undefined,
            },
          };
        } else {
          if (!newAdjustmentData.batchId) {
            setErrorMsg("Please select an existing batch to increase.");
            return;
          }
          trackingOptions = { batchId: newAdjustmentData.batchId };
        }
      } else {
        // Decrease
        if (!newAdjustmentData.batchId) {
          setErrorMsg("Please select a batch to decrease stock from.");
          return;
        }
        trackingOptions = { batchId: newAdjustmentData.batchId };
      }
    } else if (prod?.trackingMode === "SERIAL") {
      if (newAdjustmentData.type === "Increase") {
        const rawLines = newAdjustmentData.serialNumbersText
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
        const uniqueSerials = Array.from(new Set(rawLines));
        if (uniqueSerials.length !== rawLines.length) {
          setErrorMsg("Duplicate serial numbers detected. Each serial number must be unique.");
          return;
        }
        if (uniqueSerials.length !== adjQtyNum) {
          setErrorMsg(
            `For count-based SERIAL product "${prod.name}", please enter exactly ${adjQtyNum} serial numbers (one per unit). Currently entered: ${uniqueSerials.length}.`
          );
          return;
        }
        trackingOptions = { serialNumbers: uniqueSerials };
      } else {
        // Decrease
        if (newAdjustmentData.serialIds.length !== adjQtyNum) {
          setErrorMsg(
            `Please select exactly ${adjQtyNum} serial number(s) to decrease. Currently selected: ${newAdjustmentData.serialIds.length}.`
          );
          return;
        }
        trackingOptions = { serialIds: newAdjustmentData.serialIds };
      }
    }

    try {
      setActionInProgress(true);
      setErrorMsg(null);
      const res = await fetch("/api/warehouses/adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          warehouseId: newAdjustmentData.warehouseId,
          productId: newAdjustmentData.productId,
          type: newAdjustmentData.type,
          quantity: Number(newAdjustmentData.quantity),
          unit: newAdjustmentData.unit,
          reason: newAdjustmentData.reason,
          notes: newAdjustmentData.notes,
          adjustmentDate: newAdjustmentData.adjustmentDate,
          trackingOptions,
          confirmImmediately: newAdjustmentData.confirmImmediately,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Stock adjustment created successfully.");
        setTimeout(() => setSuccessMsg(null), 3000);
        setIsCreateAdjustmentOpen(false);
        fetchAdjustments();
        fetchWarehouses();
        fetchProducts();
      } else {
        setErrorMsg(json.error || "Failed to create stock adjustment.");
      }
    } catch (err) {
      setErrorMsg("Error submitting stock adjustment.");
    } finally {
      setActionInProgress(false);
    }
  };

  const handleConfirmAdjustment = async (adjId: string) => {
    try {
      setActionInProgress(true);
      setErrorMsg(null);
      const res = await fetch("/api/warehouses/adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm", id: adjId }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Stock adjustment confirmed and inventory updated.");
        setTimeout(() => setSuccessMsg(null), 3000);
        fetchAdjustments();
        fetchWarehouses();
        fetchProducts();
        if (adjustmentDetail?.id === adjId) {
          handleOpenAdjustmentDetail(adjId);
        }
      } else {
        setErrorMsg(json.error || "Failed to confirm adjustment.");
      }
    } catch (err) {
      setErrorMsg("Error confirming adjustment.");
    } finally {
      setActionInProgress(false);
    }
  };

  const handleCancelAdjustment = async (adjId: string) => {
    try {
      setActionInProgress(true);
      setErrorMsg(null);
      const res = await fetch("/api/warehouses/adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", id: adjId }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Stock adjustment cancelled.");
        setTimeout(() => setSuccessMsg(null), 3000);
        fetchAdjustments();
        if (adjustmentDetail?.id === adjId) {
          handleOpenAdjustmentDetail(adjId);
        }
      } else {
        setErrorMsg(json.error || "Failed to cancel adjustment.");
      }
    } catch (err) {
      setErrorMsg("Error cancelling adjustment.");
    } finally {
      setActionInProgress(false);
    }
  };

  const handleDeleteAdjustment = async (adjId: string) => {
    if (!confirm("Are you sure you want to delete this draft adjustment?")) return;
    try {
      setActionInProgress(true);
      setErrorMsg(null);
      const res = await fetch(`/api/warehouses/adjustments?id=${adjId}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Draft adjustment deleted.");
        setTimeout(() => setSuccessMsg(null), 3000);
        fetchAdjustments();
        if (adjustmentDetail?.id === adjId) {
          setAdjustmentDetail(null);
        }
      } else {
        setErrorMsg(json.error || "Failed to delete adjustment.");
      }
    } catch (err) {
      setErrorMsg("Error deleting draft adjustment.");
    } finally {
      setActionInProgress(false);
    }
  };

  const handleReverseAdjustmentConfirm = async () => {
    if (!adjustmentToReverse) return;
    try {
      setActionInProgress(true);
      setErrorMsg(null);
      const res = await fetch("/api/warehouses/adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reverse",
          id: adjustmentToReverse.id,
          reason: adjustmentReverseReason || "Adjustment reversal",
        }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Stock adjustment reversed successfully.");
        setTimeout(() => setSuccessMsg(null), 3000);
        setIsReverseAdjustmentModalOpen(false);
        setAdjustmentToReverse(null);
        setAdjustmentReverseReason("");
        fetchAdjustments();
        fetchWarehouses();
        fetchProducts();
        if (adjustmentDetail?.id === adjustmentToReverse.id) {
          handleOpenAdjustmentDetail(adjustmentToReverse.id);
        }
      } else {
        setErrorMsg(json.error || "Failed to reverse adjustment.");
      }
    } catch (err) {
      setErrorMsg("Error reversing adjustment.");
    } finally {
      setActionInProgress(false);
    }
  };

  // Aggregated metrics for facilities
  const totalWarehouses = warehouses.length;
  const activeWarehouses = warehouses.filter((w) => w.status === "Active").length;
  const consolidatedUnits = warehouses.reduce((sum, w) => sum + (w.totalQuantity || 0), 0);
  const defaultWh = warehouses.find((w) => w.isDefault);

  return (
    <div className="space-y-6 pb-12">
      {/* Notifications */}
      {successMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Link
              href="/inventory"
              className="p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-md transition"
              title="Back to Products & Inventory"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-xl font-bold text-gray-900">Warehouses & Multi-Location Inventory</h1>
            <Badge variant="brand">Phase 8 Step 4.2</Badge>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Manage multi-warehouse facilities, inter-warehouse stock transfers, and location-based inventory adjustments.
          </p>
        </div>

        <div className="flex items-center flex-wrap sm:flex-nowrap gap-2">
          {activeTab === "facilities" && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleOpenReconciliation}
                className="text-xs shrink-0 whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5 mr-1 text-blue-600" />
                <span>Stock Reconciliation</span>
              </Button>

              <a href="/api/backup/export/csv?module=warehouses" target="_blank" rel="noreferrer">
                <Button type="button" variant="secondary" size="sm" className="text-xs shrink-0 whitespace-nowrap">
                  <Download className="w-3.5 h-3.5 mr-1" />
                  <span>Export CSV</span>
                </Button>
              </a>

              <Button
                type="button"
                size="sm"
                onClick={handleOpenCreate}
                className="text-xs shrink-0 whitespace-nowrap bg-blue-600 hover:bg-blue-700 text-white"
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                <span>Add Warehouse</span>
              </Button>
            </>
          )}

          {activeTab === "transfers" && (
            <>
              <a href="/api/backup/export/csv?module=warehouse-transfers" target="_blank" rel="noreferrer">
                <Button type="button" variant="secondary" size="sm" className="text-xs shrink-0 whitespace-nowrap">
                  <Download className="w-3.5 h-3.5 mr-1" />
                  <span>Export Transfers</span>
                </Button>
              </a>

              <Button
                type="button"
                size="sm"
                onClick={handleOpenCreateTransfer}
                className="text-xs shrink-0 whitespace-nowrap bg-blue-600 hover:bg-blue-700 text-white"
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                <span>New Transfer</span>
              </Button>
            </>
          )}

          {activeTab === "adjustments" && (
            <>
              <a href="/api/backup/export/csv?module=stock-adjustments" target="_blank" rel="noreferrer">
                <Button type="button" variant="secondary" size="sm" className="text-xs shrink-0 whitespace-nowrap">
                  <Download className="w-3.5 h-3.5 mr-1" />
                  <span>Export Adjustments</span>
                </Button>
              </a>

              <Button
                type="button"
                size="sm"
                onClick={handleOpenCreateAdjustment}
                className="text-xs shrink-0 whitespace-nowrap bg-blue-600 hover:bg-blue-700 text-white"
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                <span>New Adjustment</span>
              </Button>
            </>
          )}

          {activeTab === "traceability" && (
            <div className="flex items-center gap-2">
              <a href="/api/backup/export/csv?module=batches" target="_blank" rel="noreferrer">
                <Button type="button" variant="secondary" size="sm" className="text-xs shrink-0 whitespace-nowrap">
                  <Download className="w-3.5 h-3.5 mr-1" />
                  <span>Export Batches CSV</span>
                </Button>
              </a>
              <a href="/api/backup/export/csv?module=serials" target="_blank" rel="noreferrer">
                <Button type="button" variant="secondary" size="sm" className="text-xs shrink-0 whitespace-nowrap">
                  <Download className="w-3.5 h-3.5 mr-1" />
                  <span>Export Serials CSV</span>
                </Button>
              </a>
            </div>
          )}
        </div>
      </div>

      {/* TAB NAVIGATION BAR */}
      <div className="flex border-b border-gray-200 space-x-6 text-xs font-medium">
        <button
          onClick={() => setActiveTab("facilities")}
          className={`pb-3 border-b-2 flex items-center gap-2 transition ${
            activeTab === "facilities"
              ? "border-blue-600 text-blue-600 font-bold"
              : "border-transparent text-gray-500 hover:text-gray-800"
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Facilities & Overview</span>
          <span className="ml-1 px-1.5 py-0.5 rounded-full bg-gray-100 text-[10px] text-gray-600 font-mono">
            {warehouses.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab("transfers")}
          className={`pb-3 border-b-2 flex items-center gap-2 transition ${
            activeTab === "transfers"
              ? "border-blue-600 text-blue-600 font-bold"
              : "border-transparent text-gray-500 hover:text-gray-800"
          }`}
        >
          <ArrowRightLeft className="w-4 h-4" />
          <span>Warehouse Transfers</span>
          <span className="ml-1 px-1.5 py-0.5 rounded-full bg-blue-50 text-[10px] text-blue-600 font-mono">
            {transfers.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab("adjustments")}
          className={`pb-3 border-b-2 flex items-center gap-2 transition ${
            activeTab === "adjustments"
              ? "border-blue-600 text-blue-600 font-bold"
              : "border-transparent text-gray-500 hover:text-gray-800"
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span>Stock Adjustments</span>
          <span className="ml-1 px-1.5 py-0.5 rounded-full bg-purple-50 text-[10px] text-purple-600 font-mono">
            {adjustments.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab("traceability")}
          className={`pb-3 border-b-2 flex items-center gap-2 transition ${
            activeTab === "traceability"
              ? "border-blue-600 text-blue-600 font-bold"
              : "border-transparent text-gray-500 hover:text-gray-800"
          }`}
        >
          <Barcode className="w-4 h-4" />
          <span>Batch & Serial Traceability</span>
          <span className="ml-1 px-1.5 py-0.5 rounded-full bg-emerald-50 text-[10px] text-emerald-600 font-mono">
            {traceBatches.length + traceSerials.length}
          </span>
        </button>
      </div>

      {/* ================= TAB 1: FACILITIES & OVERVIEW ================= */}
      {activeTab === "facilities" && (
        <div className="space-y-6">
          {/* Architecture Explanatory Banner */}
          <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-start gap-3">
            <Info className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold text-blue-950">
                Phase 8 Step 4.2 — Multi-Location Inventory & Stock Operations
              </p>
              <p className="text-[11px] text-blue-800 leading-relaxed">
                Inter-warehouse transfers move inventory between locations without altering global stock. Location stock adjustments atomically modify both local and global stock with full audit tracking. Global and location sums are verified before every transaction.
              </p>
            </div>
          </div>

          {/* Metric Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card className="p-4 border-gray-200 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-medium text-gray-500 uppercase tracking-wider">
                    Total Facilities
                  </p>
                  <p className="text-xl font-bold text-gray-900 mt-1">{totalWarehouses}</p>
                </div>
                <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Building2 className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2 text-[10px] text-gray-400">
                {activeWarehouses} active & operational
              </div>
            </Card>

            <Card className="p-4 border-gray-200 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-medium text-gray-500 uppercase tracking-wider">
                    Default Facility
                  </p>
                  <p className="text-sm font-bold text-gray-900 mt-1 truncate max-w-[120px]">
                    {defaultWh ? defaultWh.name : "None Designated"}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                </div>
              </div>
              <div className="mt-2 text-[10px] text-gray-400">
                {defaultWh?.code ? `Code: ${defaultWh.code}` : "Automatic primary location"}
              </div>
            </Card>

            <Card className="p-4 border-gray-200 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-medium text-gray-500 uppercase tracking-wider">
                    Stocked Units
                  </p>
                  <p className="text-xl font-bold text-gray-900 mt-1">
                    {consolidatedUnits.toLocaleString()}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Package className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2 text-[10px] text-gray-400">Across all active facilities</div>
            </Card>

            <Card className="p-4 border-gray-200 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-medium text-gray-500 uppercase tracking-wider">
                    Sync Status
                  </p>
                  <p className="text-sm font-bold text-emerald-600 mt-1 flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" />
                    Audited
                  </p>
                </div>
                <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Layers className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2 text-[10px] text-gray-400">
                Pre-flight consistency checks active
              </div>
            </Card>
          </div>

          {/* Filters & Search */}
          <div className="flex flex-col sm:flex-row gap-3 items-center justify-between bg-white p-3 border border-gray-200 rounded-xl">
            <div className="relative w-full sm:w-80">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search facility name, code, or city..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 border border-gray-300 rounded-lg text-xs focus:ring-1 focus:ring-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <Filter className="w-3.5 h-3.5 text-gray-400" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="border border-gray-300 rounded-lg text-xs px-2.5 py-1.5 focus:ring-1 focus:ring-blue-500 focus:outline-none bg-white"
              >
                <option value="ALL">All Statuses</option>
                <option value="Active">Active Only</option>
                <option value="Inactive">Inactive Only</option>
              </select>
            </div>
          </div>

          {/* Facilities Table */}
          <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
            {loading ? (
              <div className="p-8 text-center text-xs text-gray-500">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto text-blue-600 mb-2" />
                Loading warehouses...
              </div>
            ) : warehouses.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                  <Building2 className="w-6 h-6" />
                </div>
                <h3 className="font-bold text-gray-800 text-sm">No Warehouses Found</h3>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  Initialize a default warehouse to automatically anchor your inventory, or add your first location manually.
                </p>
                <div className="flex justify-center gap-2 pt-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setIsInitModalOpen(true)}
                    className="text-xs text-blue-600 border-blue-200 hover:bg-blue-50"
                  >
                    <Boxes className="w-3.5 h-3.5 mr-1" />
                    <span>Initialize Default Warehouse</span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleOpenCreate}
                    className="text-xs bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    <span>Add First Warehouse</span>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-50 text-gray-500 font-semibold border-b border-gray-200 uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="p-3.5">Facility Name</th>
                      <th className="p-3.5">Code</th>
                      <th className="p-3.5">Location</th>
                      <th className="p-3.5 text-center">Status</th>
                      <th className="p-3.5 text-right">Unique Items</th>
                      <th className="p-3.5 text-right">Total Units</th>
                      <th className="p-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {warehouses.map((wh) => (
                      <tr key={wh.id} className="hover:bg-gray-50/70 transition">
                        <td className="p-3.5">
                          <div className="flex items-center gap-2">
                            <span
                              onClick={() => handleOpenDetail(wh.id)}
                              className="font-bold text-gray-900 hover:text-blue-600 cursor-pointer"
                            >
                              {wh.name}
                            </span>
                            {wh.isDefault && (
                              <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold">
                                <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                                Default
                              </span>
                            )}
                          </div>
                          {wh.notes && (
                            <p className="text-[11px] text-gray-400 truncate max-w-xs mt-0.5">
                              {wh.notes}
                            </p>
                          )}
                        </td>

                        <td className="p-3.5 font-mono text-gray-600">
                          {wh.code || <span className="text-gray-300">—</span>}
                        </td>

                        <td className="p-3.5 text-gray-600">
                          {wh.city ? (
                            <span>
                              {wh.city}, {wh.country}
                            </span>
                          ) : (
                            <span>{wh.country}</span>
                          )}
                        </td>

                        <td className="p-3.5 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              wh.status === "Active"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-gray-100 text-gray-600 border border-gray-200"
                            }`}
                          >
                            {wh.status}
                          </span>
                        </td>

                        <td className="p-3.5 text-right font-medium text-gray-700">
                          {wh.totalItems} SKUs
                        </td>

                        <td className="p-3.5 text-right font-bold text-gray-900">
                          {wh.totalQuantity.toLocaleString()}
                        </td>

                        <td className="p-3.5 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenDetail(wh.id)}
                              className="p-1 text-gray-500 hover:text-blue-600"
                              title="View Stock Breakdown"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </Button>

                            {!wh.isDefault && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleSetDefault(wh)}
                                className="p-1 text-gray-400 hover:text-amber-600"
                                title="Designate as Default Facility"
                              >
                                <Star className="w-3.5 h-3.5" />
                              </Button>
                            )}

                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenEdit(wh)}
                              className="p-1 text-gray-500 hover:text-blue-600"
                              title="Edit Warehouse"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </Button>

                            {!wh.isDefault && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleDeleteWarehouse(wh)}
                                className="p-1 text-gray-400 hover:text-rose-600"
                                title="Delete Warehouse"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 2: WAREHOUSE TRANSFERS ================= */}
      {activeTab === "transfers" && (
        <div className="space-y-6">
          {/* Header Banner */}
          <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-start gap-3">
            <Info className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold text-blue-950">
                Inter-Warehouse Stock Transfers
              </p>
              <p className="text-[11px] text-blue-800 leading-relaxed">
                Transfers redistribute physical inventory between warehouses. Global stock balances are unchanged (net zero change). Confirmed transfers can be reversed with a single click, perfectly restoring source and destination stocks.
              </p>
            </div>
          </div>

          {/* Transfers Filter & Search */}
          <div className="flex flex-col sm:flex-row gap-3 items-center justify-between bg-white p-3 border border-gray-200 rounded-xl">
            <div className="relative w-full sm:w-80">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search transfer # or notes..."
                value={transferSearch}
                onChange={(e) => setTransferSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 border border-gray-300 rounded-lg text-xs focus:ring-1 focus:ring-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <Filter className="w-3.5 h-3.5 text-gray-400" />
              <select
                value={transferStatusFilter}
                onChange={(e) => setTransferStatusFilter(e.target.value)}
                className="border border-gray-300 rounded-lg text-xs px-2.5 py-1.5 focus:ring-1 focus:ring-blue-500 focus:outline-none bg-white"
              >
                <option value="ALL">All Statuses</option>
                <option value="Draft">Draft</option>
                <option value="Confirmed">Confirmed</option>
                <option value="Reversed">Reversed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          {/* Transfers Table */}
          <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
            {loadingTransfers ? (
              <div className="p-8 text-center text-xs text-gray-500">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto text-blue-600 mb-2" />
                Loading warehouse transfers...
              </div>
            ) : transfers.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                  <ArrowRightLeft className="w-6 h-6" />
                </div>
                <h3 className="font-bold text-gray-800 text-sm">No Transfers Found</h3>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  Create an inter-warehouse transfer to relocate inventory between your facilities.
                </p>
                <div className="pt-2">
                  <Button
                    size="sm"
                    onClick={handleOpenCreateTransfer}
                    className="text-xs bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    <span>Create First Transfer</span>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-50 text-gray-500 font-semibold border-b border-gray-200 uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="p-3.5">Transfer #</th>
                      <th className="p-3.5">Date</th>
                      <th className="p-3.5">Source Facility</th>
                      <th className="p-3.5 text-center">Route</th>
                      <th className="p-3.5">Destination Facility</th>
                      <th className="p-3.5 text-center">Status</th>
                      <th className="p-3.5 text-right">Items / Qty</th>
                      <th className="p-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {transfers.map((t) => {
                      const totalQty = (t.items || []).reduce(
                        (sum, it) => sum + Number(it.quantity || 0),
                        0
                      );
                      return (
                        <tr key={t.id} className="hover:bg-gray-50/70 transition">
                          <td className="p-3.5 font-bold font-mono text-gray-900">
                            <span
                              onClick={() => handleOpenTransferDetail(t.id)}
                              className="hover:text-blue-600 cursor-pointer"
                            >
                              {t.transferNumber}
                            </span>
                          </td>

                          <td className="p-3.5 text-gray-600">
                            {new Date(t.transferDate).toLocaleDateString()}
                          </td>

                          <td className="p-3.5 font-medium text-gray-800">
                            {t.sourceWarehouse?.name || "Unknown"}
                          </td>

                          <td className="p-3.5 text-center text-gray-400">
                            <ArrowRight className="w-3.5 h-3.5 mx-auto text-blue-500" />
                          </td>

                          <td className="p-3.5 font-medium text-gray-800">
                            {t.destinationWarehouse?.name || "Unknown"}
                          </td>

                          <td className="p-3.5 text-center">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                t.status === "Confirmed"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : t.status === "Draft"
                                  ? "bg-amber-50 text-amber-700 border border-amber-200"
                                  : t.status === "Reversed"
                                  ? "bg-purple-50 text-purple-700 border border-purple-200"
                                  : "bg-gray-100 text-gray-600 border border-gray-200"
                              }`}
                            >
                              {t.status}
                            </span>
                          </td>

                          <td className="p-3.5 text-right font-medium text-gray-700">
                            {t.items?.length || 0} SKUs ({totalQty.toLocaleString()} units)
                          </td>

                          <td className="p-3.5 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleOpenTransferDetail(t.id)}
                                className="p-1 text-gray-500 hover:text-blue-600"
                                title="Quick View"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </Button>

                              {t.status === "Draft" && (
                                <>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleConfirmTransfer(t.id)}
                                    disabled={actionInProgress}
                                    className="p-1 text-emerald-600 hover:bg-emerald-50"
                                    title="Confirm Transfer"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </Button>

                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleCancelTransfer(t.id)}
                                    disabled={actionInProgress}
                                    className="p-1 text-gray-400 hover:text-gray-700"
                                    title="Cancel Transfer"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                  </Button>

                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleDeleteTransfer(t.id)}
                                    disabled={actionInProgress}
                                    className="p-1 text-rose-500 hover:bg-rose-50"
                                    title="Delete Draft"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </Button>
                                </>
                              )}

                              {t.status === "Confirmed" && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setTransferToReverse(t);
                                    setTransferReverseReason("");
                                    setIsReverseTransferModalOpen(true);
                                  }}
                                  disabled={actionInProgress}
                                  className="p-1 text-purple-600 hover:bg-purple-50"
                                  title="Reverse Transfer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 3: STOCK ADJUSTMENTS ================= */}
      {activeTab === "adjustments" && (
        <div className="space-y-6">
          {/* Header Banner */}
          <div className="p-3.5 bg-purple-50/70 border border-purple-200 rounded-xl text-xs text-purple-900 flex items-start gap-3">
            <Info className="w-4 h-4 text-purple-600 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold text-purple-950">
                Location-Based Stock Adjustments
              </p>
              <p className="text-[11px] text-purple-800 leading-relaxed">
                Record shrinkage, cycle count corrections, or damaged goods. Confirmed adjustments atomically update both the warehouse stock and the global product stock, creating an auditable global Stock Movement reference.
              </p>
            </div>
          </div>

          {/* Adjustments Filter & Search */}
          <div className="flex flex-col sm:flex-row gap-3 items-center justify-between bg-white p-3 border border-gray-200 rounded-xl">
            <div className="relative w-full sm:w-80">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search adjustment #, reason, or notes..."
                value={adjustmentSearch}
                onChange={(e) => setAdjustmentSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 border border-gray-300 rounded-lg text-xs focus:ring-1 focus:ring-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <Filter className="w-3.5 h-3.5 text-gray-400" />
              <select
                value={adjustmentTypeFilter}
                onChange={(e) => setAdjustmentTypeFilter(e.target.value)}
                className="border border-gray-300 rounded-lg text-xs px-2.5 py-1.5 focus:ring-1 focus:ring-blue-500 focus:outline-none bg-white"
              >
                <option value="ALL">All Types</option>
                <option value="Increase">Increase</option>
                <option value="Decrease">Decrease</option>
              </select>

              <select
                value={adjustmentStatusFilter}
                onChange={(e) => setAdjustmentStatusFilter(e.target.value)}
                className="border border-gray-300 rounded-lg text-xs px-2.5 py-1.5 focus:ring-1 focus:ring-blue-500 focus:outline-none bg-white"
              >
                <option value="ALL">All Statuses</option>
                <option value="Draft">Draft</option>
                <option value="Confirmed">Confirmed</option>
                <option value="Reversed">Reversed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          {/* Adjustments Table */}
          <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
            {loadingAdjustments ? (
              <div className="p-8 text-center text-xs text-gray-500">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto text-blue-600 mb-2" />
                Loading stock adjustments...
              </div>
            ) : adjustments.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <div className="w-12 h-12 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center mx-auto">
                  <SlidersHorizontal className="w-6 h-6" />
                </div>
                <h3 className="font-bold text-gray-800 text-sm">No Stock Adjustments</h3>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  Record cycle count corrections, damages, or shrinkage for any warehouse location.
                </p>
                <div className="pt-2">
                  <Button
                    size="sm"
                    onClick={handleOpenCreateAdjustment}
                    className="text-xs bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    <span>Create First Adjustment</span>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-50 text-gray-500 font-semibold border-b border-gray-200 uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="p-3.5">Adjustment #</th>
                      <th className="p-3.5">Date</th>
                      <th className="p-3.5">Warehouse</th>
                      <th className="p-3.5">Product SKU</th>
                      <th className="p-3.5">Product Name</th>
                      <th className="p-3.5 text-center">Type</th>
                      <th className="p-3.5 text-right">Adjustment</th>
                      <th className="p-3.5">Reason</th>
                      <th className="p-3.5 text-center">Status</th>
                      <th className="p-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {adjustments.map((a) => {
                      const adjType = a.adjustmentType || a.type || "Increase";
                      const isIncrease = adjType === "Increase";
                      return (
                      <tr key={a.id} className="hover:bg-gray-50/70 transition">
                        <td className="p-3.5 font-bold font-mono text-gray-900">
                          <span
                            onClick={() => handleOpenAdjustmentDetail(a.id)}
                            className="hover:text-blue-600 cursor-pointer"
                          >
                            {a.adjustmentNumber}
                          </span>
                        </td>

                        <td className="p-3.5 text-gray-600">
                          {new Date(a.adjustmentDate).toLocaleDateString()}
                        </td>

                        <td className="p-3.5 font-medium text-gray-800">
                          {a.warehouse?.name || "Unknown"}
                        </td>

                        <td className="p-3.5 font-mono text-gray-500">
                          {a.product?.sku || "—"}
                        </td>

                        <td className="p-3.5 font-semibold text-gray-900">
                          {a.product?.name || "Unknown Product"}
                        </td>

                        <td className="p-3.5 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              isIncrease
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-rose-50 text-rose-700 border border-rose-200"
                            }`}
                          >
                            {adjType}
                          </span>
                        </td>

                        <td className="p-3.5 text-right font-bold">
                          <span className={isIncrease ? "text-emerald-600" : "text-rose-600"}>
                            {isIncrease ? "+" : "-"}
                            {Number(a.quantity).toLocaleString()} {a.unit}
                          </span>
                        </td>

                        <td className="p-3.5 text-gray-600 truncate max-w-xs">
                          {a.reason}
                        </td>

                        <td className="p-3.5 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              a.status === "Confirmed"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : a.status === "Draft"
                                ? "bg-amber-50 text-amber-700 border border-amber-200"
                                : a.status === "Reversed"
                                ? "bg-purple-50 text-purple-700 border border-purple-200"
                                : "bg-gray-100 text-gray-600 border border-gray-200"
                            }`}
                          >
                            {a.status}
                          </span>
                        </td>

                        <td className="p-3.5 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenAdjustmentDetail(a.id)}
                              className="p-1 text-gray-500 hover:text-blue-600"
                              title="Quick View"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </Button>

                            {a.status === "Draft" && (
                              <>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleConfirmAdjustment(a.id)}
                                  disabled={actionInProgress}
                                  className="p-1 text-emerald-600 hover:bg-emerald-50"
                                  title="Confirm Adjustment"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </Button>

                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleCancelAdjustment(a.id)}
                                  disabled={actionInProgress}
                                  className="p-1 text-gray-400 hover:text-gray-700"
                                  title="Cancel Adjustment"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                </Button>

                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleDeleteAdjustment(a.id)}
                                  disabled={actionInProgress}
                                  className="p-1 text-rose-500 hover:bg-rose-50"
                                  title="Delete Draft"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </>
                            )}

                            {a.status === "Confirmed" && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setAdjustmentToReverse(a);
                                  setAdjustmentReverseReason("");
                                  setIsReverseAdjustmentModalOpen(true);
                                }}
                                disabled={actionInProgress}
                                className="p-1 text-purple-600 hover:bg-purple-50"
                                title="Reverse Adjustment"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 4: BATCH & SERIAL TRACEABILITY ================= */}
      {activeTab === "traceability" && (
        <div className="space-y-6">
          {/* Architecture Explanatory Banner */}
          <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-start gap-3">
            <ShieldCheck className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold text-emerald-950">
                Phase 8 Step 4.4 — Batch/Lot & Serial Number Traceability & FEFO Compliance
              </p>
              <p className="text-[11px] text-emerald-800 leading-relaxed">
                Granular traceability tracks inventory by Batch/Lot and individual Serial Numbers across every warehouse event.
                Under FEFO rules, expired batches are strictly prevented from fulfillment. Click any item to inspect its complete immutable audit lifecycle trail.
              </p>
            </div>
          </div>

          {/* Subtabs for Batches vs Serials */}
          <div className="flex border-b border-gray-200 space-x-6 text-xs font-medium">
            <button
              onClick={() => setTraceSubTab("batches")}
              className={`pb-2.5 border-b-2 flex items-center gap-1.5 transition ${
                traceSubTab === "batches"
                  ? "border-emerald-600 text-emerald-700 font-bold"
                  : "border-transparent text-gray-500 hover:text-gray-800"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Inventory Batches / Lots</span>
              <span className="ml-1 px-1.5 py-0.5 rounded-full bg-emerald-100 text-[10px] text-emerald-800 font-mono">
                {traceBatches.length}
              </span>
            </button>

            <button
              onClick={() => setTraceSubTab("serials")}
              className={`pb-2.5 border-b-2 flex items-center gap-1.5 transition ${
                traceSubTab === "serials"
                  ? "border-emerald-600 text-emerald-700 font-bold"
                  : "border-transparent text-gray-500 hover:text-gray-800"
              }`}
            >
              <Barcode className="w-3.5 h-3.5" />
              <span>Serialized Units</span>
              <span className="ml-1 px-1.5 py-0.5 rounded-full bg-blue-100 text-[10px] text-blue-800 font-mono">
                {traceSerials.length}
              </span>
            </button>
          </div>

          {/* Search & Filters */}
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
              <input
                type="text"
                placeholder={traceSubTab === "batches" ? "Search by batch # or product name..." : "Search by serial # or product name..."}
                value={traceSearch}
                onChange={(e) => setTraceSearch(e.target.value)}
                className="w-full pl-9 pr-4 py-2 border rounded-lg text-xs bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <select
                value={traceProductFilter}
                onChange={(e) => setTraceProductFilter(e.target.value)}
                className="border rounded-lg px-2.5 py-2 text-xs bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="ALL">All Products</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))}
              </select>

              <select
                value={traceWarehouseFilter}
                onChange={(e) => setTraceWarehouseFilter(e.target.value)}
                className="border rounded-lg px-2.5 py-2 text-xs bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="ALL">All Warehouses</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} {w.code ? `(${w.code})` : ""}
                  </option>
                ))}
              </select>

              <select
                value={traceStatusFilter}
                onChange={(e) => setTraceStatusFilter(e.target.value)}
                className="border rounded-lg px-2.5 py-2 text-xs bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="ALL">All Statuses</option>
                {traceSubTab === "batches" ? (
                  <>
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="EXHAUSTED">EXHAUSTED</option>
                    <option value="EXPIRED">EXPIRED</option>
                    <option value="QUARANTINED">QUARANTINED</option>
                  </>
                ) : (
                  <>
                    <option value="IN_STOCK">IN_STOCK</option>
                    <option value="FULFILLED">FULFILLED</option>
                    <option value="TRANSFERRED">TRANSFERRED</option>
                    <option value="RETURNED">RETURNED</option>
                    <option value="DISCARDED">DISCARDED</option>
                    <option value="ADJUSTED_OUT">ADJUSTED_OUT</option>
                  </>
                )}
              </select>
            </div>
          </div>

          {/* Batches View */}
          {traceSubTab === "batches" && (
            <div className="bg-white border rounded-xl shadow-sm overflow-hidden text-xs">
              {loadingTraceability ? (
                <div className="p-8 text-center text-gray-400">Loading batch records...</div>
              ) : traceBatches.filter((b) => {
                const lot = b.lotNumber || b.batchNumber || "";
                if (traceSearch) {
                  const q = traceSearch.toLowerCase();
                  if (!lot.toLowerCase().includes(q) && !b.product?.name.toLowerCase().includes(q) && !b.product?.sku.toLowerCase().includes(q)) return false;
                }
                if (traceProductFilter !== "ALL" && b.productId !== traceProductFilter) return false;
                if (traceWarehouseFilter !== "ALL" && !b.warehouseStocks?.some((ws) => ws.warehouseId === traceWarehouseFilter && ws.quantity > 0)) return false;
                if (traceStatusFilter !== "ALL" && b.status !== traceStatusFilter) return false;
                return true;
              }).length === 0 ? (
                <div className="p-8 text-center text-gray-400">
                  <Layers className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                  <p>No inventory batches found matching the filters.</p>
                  <p className="text-[11px] text-gray-500 mt-1">
                    Configure products as BATCH-tracked and record receipts via Goods Receiving (GRN) or Stock Adjustments.
                  </p>
                  <a
                    href="/inventory"
                    className="inline-flex items-center gap-1.5 mt-3 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition"
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>Configure Tracked Products in Inventory</span>
                  </a>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b bg-gray-50/50 text-gray-500 font-semibold text-[11px] uppercase tracking-wider">
                        <th className="p-3.5">Batch / Lot #</th>
                        <th className="p-3.5">Product</th>
                        <th className="p-3.5">Mfg / Expiry Date</th>
                        <th className="p-3.5 text-right">Available Qty</th>
                        <th className="p-3.5">Warehouse Allocation</th>
                        <th className="p-3.5 text-center">Status</th>
                        <th className="p-3.5 text-right">Lifecycle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {traceBatches.filter((b) => {
                        const lot = b.lotNumber || b.batchNumber || "";
                        if (traceSearch) {
                          const q = traceSearch.toLowerCase();
                          if (!lot.toLowerCase().includes(q) && !b.product?.name.toLowerCase().includes(q) && !b.product?.sku.toLowerCase().includes(q)) return false;
                        }
                        if (traceProductFilter !== "ALL" && b.productId !== traceProductFilter) return false;
                        if (traceWarehouseFilter !== "ALL" && !b.warehouseStocks?.some((ws) => ws.warehouseId === traceWarehouseFilter && ws.quantity > 0)) return false;
                        if (traceStatusFilter !== "ALL" && b.status !== traceStatusFilter) return false;
                        return true;
                      }).map((batch) => {
                        const lot = batch.lotNumber || batch.batchNumber || "LOT";
                        const expDate = batch.expirationDate || batch.expiryDate;
                        const mfgDate = batch.manufactureDate || batch.manufacturingDate;
                        const expired = expDate && new Date(expDate) < new Date();
                        const expiringSoon = expDate && !expired && new Date(expDate).getTime() - Date.now() < 30 * 24 * 60 * 60 * 1000;
                        const currentStock = (batch.warehouseStocks || []).reduce((sum, ws) => sum + (Number(ws.quantity) || 0), 0);
                        return (
                          <tr key={batch.id} className="hover:bg-gray-50/70 transition">
                            <td className="p-3.5 font-mono font-bold text-gray-900">
                              <span className="bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded border border-emerald-200">
                                {lot}
                              </span>
                            </td>
                            <td className="p-3.5">
                              <div className="font-semibold text-gray-900">{batch.product?.name || "Product"}</div>
                              <div className="text-[10px] text-gray-500 font-mono">SKU: {batch.product?.sku || "N/A"}</div>
                            </td>
                            <td className="p-3.5">
                              <div className="text-[11px] text-gray-700">
                                {expDate ? (
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono">{new Date(expDate).toISOString().split("T")[0]}</span>
                                    {expired ? (
                                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                        EXPIRED (FEFO Blocked)
                                      </span>
                                    ) : expiringSoon ? (
                                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                        Expiring Soon
                                      </span>
                                    ) : null}
                                  </div>
                                ) : (
                                  <span className="text-gray-400">No Expiry Date</span>
                                )}
                              </div>
                              {mfgDate && (
                                <div className="text-[10px] text-gray-400">
                                  Mfg: {new Date(mfgDate).toISOString().split("T")[0]}
                                </div>
                              )}
                            </td>
                            <td className="p-3.5 text-right font-bold text-gray-900">
                              {Number(currentStock).toLocaleString()} {batch.product?.unit || "Units"}
                            </td>
                            <td className="p-3.5">
                              <div className="flex flex-wrap gap-1">
                                {(batch.warehouseStocks || []).filter((ws) => ws.quantity > 0).map((ws) => (
                                  <span key={ws.id} className="inline-flex items-center gap-1 bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded text-[10px] font-mono">
                                    <Building2 className="w-2.5 h-2.5 text-gray-400" />
                                    <span>{ws.warehouse?.code || ws.warehouse?.name}: <strong>{ws.quantity}</strong></span>
                                  </span>
                                ))}
                                {(batch.warehouseStocks || []).filter((ws) => ws.quantity > 0).length === 0 && (
                                  <span className="text-gray-400 italic text-[11px]">Depleted</span>
                                )}
                              </div>
                            </td>
                            <td className="p-3.5 text-center">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  batch.status === "ACTIVE" || (!batch.status && currentStock > 0)
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                    : batch.status === "EXHAUSTED" || currentStock === 0
                                    ? "bg-gray-100 text-gray-600 border border-gray-200"
                                    : batch.status === "EXPIRED" || expired
                                    ? "bg-rose-50 text-rose-700 border border-rose-200"
                                    : "bg-amber-50 text-amber-700 border border-amber-200"
                                }`}
                              >
                                {batch.status || (currentStock > 0 ? "ACTIVE" : "EXHAUSTED")}
                              </span>
                            </td>
                            <td className="p-3.5 text-right">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleOpenTraceDetail("batch", batch.id)}
                                className="p-1 text-emerald-600 hover:bg-emerald-50"
                                title="View Audit Trail"
                              >
                                <Eye className="w-3.5 h-3.5 mr-1" />
                                <span className="text-[11px]">Audit Trail</span>
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Serials View */}
          {traceSubTab === "serials" && (
            <div className="bg-white border rounded-xl shadow-sm overflow-hidden text-xs">
              {loadingTraceability ? (
                <div className="p-8 text-center text-gray-400">Loading serial numbers...</div>
              ) : traceSerials.filter((s) => {
                if (traceSearch) {
                  const q = traceSearch.toLowerCase();
                  if (!s.serialNumber.toLowerCase().includes(q) && !s.product?.name.toLowerCase().includes(q) && !s.product?.sku.toLowerCase().includes(q)) return false;
                }
                if (traceProductFilter !== "ALL" && s.productId !== traceProductFilter) return false;
                if (traceWarehouseFilter !== "ALL" && s.warehouseId !== traceWarehouseFilter) return false;
                if (traceStatusFilter !== "ALL" && s.status !== traceStatusFilter) return false;
                return true;
              }).length === 0 ? (
                <div className="p-8 text-center text-gray-400">
                  <Barcode className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                  <p>No serial numbers found matching the filters.</p>
                  <p className="text-[11px] text-gray-500 mt-1">
                    Configure products as SERIAL-tracked and register units via Goods Receiving (GRN) or Stock Adjustments.
                  </p>
                  <a
                    href="/inventory"
                    className="inline-flex items-center gap-1.5 mt-3 px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-50 text-purple-700 hover:bg-purple-100 border border-purple-200 transition"
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>Configure Tracked Products in Inventory</span>
                  </a>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b bg-gray-50/50 text-gray-500 font-semibold text-[11px] uppercase tracking-wider">
                        <th className="p-3.5">Serial Number</th>
                        <th className="p-3.5">Product</th>
                        <th className="p-3.5">Linked Batch</th>
                        <th className="p-3.5">Current Warehouse</th>
                        <th className="p-3.5 text-center">Status</th>
                        <th className="p-3.5">Registered</th>
                        <th className="p-3.5 text-right">Lifecycle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {traceSerials.filter((s) => {
                        if (traceSearch) {
                          const q = traceSearch.toLowerCase();
                          if (!s.serialNumber.toLowerCase().includes(q) && !s.product?.name.toLowerCase().includes(q) && !s.product?.sku.toLowerCase().includes(q)) return false;
                        }
                        if (traceProductFilter !== "ALL" && s.productId !== traceProductFilter) return false;
                        if (traceWarehouseFilter !== "ALL" && s.warehouseId !== traceWarehouseFilter) return false;
                        if (traceStatusFilter !== "ALL" && s.status !== traceStatusFilter) return false;
                        return true;
                      }).map((serial) => (
                        <tr key={serial.id} className="hover:bg-gray-50/70 transition">
                          <td className="p-3.5 font-mono font-bold text-gray-900">
                            <span className="bg-blue-50 text-blue-800 px-2 py-0.5 rounded border border-blue-200">
                              {serial.serialNumber}
                            </span>
                          </td>
                          <td className="p-3.5">
                            <div className="font-semibold text-gray-900">{serial.product?.name || "Product"}</div>
                            <div className="text-[10px] text-gray-500 font-mono">SKU: {serial.product?.sku || "N/A"}</div>
                          </td>
                          <td className="p-3.5 text-gray-600 font-mono">
                            {serial.batch?.lotNumber || serial.batch?.batchNumber ? (
                              <span className="bg-gray-100 px-1.5 py-0.5 rounded text-[10px] text-gray-700">
                                {serial.batch.lotNumber || serial.batch.batchNumber}
                              </span>
                            ) : (
                              <span className="text-gray-400 italic">None</span>
                            )}
                          </td>
                          <td className="p-3.5">
                            {serial.warehouse ? (
                              <div className="flex items-center gap-1.5">
                                <Building2 className="w-3.5 h-3.5 text-gray-400" />
                                <span className="font-medium text-gray-900">{serial.warehouse.name}</span>
                                {serial.warehouse.code && (
                                  <span className="text-[10px] text-gray-500 font-mono">({serial.warehouse.code})</span>
                                )}
                              </div>
                            ) : (
                              <span className="text-gray-400 italic">Dispatched / None</span>
                            )}
                          </td>
                          <td className="p-3.5 text-center">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                serial.status === "Available" || serial.status === "IN_STOCK"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : serial.status === "Dispatched" || serial.status === "FULFILLED"
                                  ? "bg-blue-50 text-blue-700 border border-blue-200"
                                  : serial.status === "Transferred" || serial.status === "TRANSFERRED"
                                  ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                                  : serial.status === "Returned" || serial.status === "RETURNED"
                                  ? "bg-purple-50 text-purple-700 border border-purple-200"
                                  : serial.status === "Damaged" || serial.status === "DISCARDED"
                                  ? "bg-rose-50 text-rose-700 border border-rose-200"
                                  : "bg-gray-100 text-gray-600 border border-gray-200"
                              }`}
                            >
                              {serial.status}
                            </span>
                          </td>
                          <td className="p-3.5 text-gray-500 font-mono text-[11px]">
                            {new Date(serial.createdAt).toISOString().split("T")[0]}
                          </td>
                          <td className="p-3.5 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenTraceDetail("serial", serial.id)}
                              className="p-1 text-blue-600 hover:bg-blue-50"
                              title="View Audit Trail"
                            >
                              <Eye className="w-3.5 h-3.5 mr-1" />
                              <span className="text-[11px]">Audit Trail</span>
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================= MODAL / DRAWER: TRACEABILITY LIFECYCLE AUDIT ================= */}
      {isTraceDrawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="bg-white w-full max-w-xl h-full shadow-2xl flex flex-col text-xs overflow-hidden animate-in slide-in-from-right">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b bg-gray-50">
              <div className="flex items-center gap-2">
                <Barcode className="w-5 h-5 text-emerald-600" />
                <div>
                  <h2 className="text-sm font-bold text-gray-900">
                    {selectedTraceItem?.type === "batch"
                      ? `Batch Lifecycle Trail: ${selectedTraceItem?.data?.lotNumber || selectedTraceItem?.data?.batchNumber || ""}`
                      : `Serial Lifecycle Trail: ${selectedTraceItem?.data?.serialNumber || ""}`}
                  </h2>
                  <p className="text-[10px] text-gray-500">
                    Chronological immutable audit log across all warehouse inventory events
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsTraceDrawerOpen(false)}
                className="text-gray-400 hover:text-gray-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {loadingTraceDetail ? (
                <div className="p-8 text-center text-gray-400">Loading audit trail details...</div>
              ) : !selectedTraceItem ? (
                <div className="p-8 text-center text-gray-400">No item selected.</div>
              ) : (
                <>
                  {/* Summary Card */}
                  <div className="p-3.5 bg-gray-50 rounded-xl border space-y-2">
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="font-bold text-sm text-gray-900">
                          {selectedTraceItem.data?.product?.name || "Product"}
                        </div>
                        <div className="text-[10px] text-gray-500 font-mono">
                          SKU: {selectedTraceItem.data?.product?.sku || "N/A"}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800">
                        {selectedTraceItem.data?.status || "ACTIVE"}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t text-[11px]">
                      {selectedTraceItem.type === "batch" ? (
                        <>
                          <div>
                            <span className="text-gray-500">Current Balance: </span>
                            <span className="font-semibold text-emerald-600">
                              {(selectedTraceItem.data?.warehouseStocks || []).reduce((acc: number, ws: any) => acc + (Number(ws.quantity) || 0), 0)} {selectedTraceItem.data?.product?.unit || "Units"}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-500">Lot Number: </span>
                            <span className="font-semibold text-gray-900 font-mono">
                              {selectedTraceItem.data?.lotNumber || selectedTraceItem.data?.batchNumber}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-500">Mfg Date: </span>
                            <span className="font-mono text-gray-700">
                              {selectedTraceItem.data?.manufactureDate || selectedTraceItem.data?.manufacturingDate
                                ? new Date(selectedTraceItem.data.manufactureDate || selectedTraceItem.data.manufacturingDate).toISOString().split("T")[0]
                                : "N/A"}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-500">Expiry Date: </span>
                            <span className="font-mono text-gray-700">
                              {selectedTraceItem.data?.expirationDate || selectedTraceItem.data?.expiryDate
                                ? new Date(selectedTraceItem.data.expirationDate || selectedTraceItem.data.expiryDate).toISOString().split("T")[0]
                                : "N/A"}
                            </span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <span className="text-gray-500">Current Warehouse: </span>
                            <span className="font-semibold text-gray-900">
                              {selectedTraceItem.data?.warehouse?.name || "Dispatched / None"}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-500">Linked Batch: </span>
                            <span className="font-mono text-gray-700">
                              {selectedTraceItem.data?.batch?.lotNumber || selectedTraceItem.data?.batch?.batchNumber || "None"}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Chronological Timeline */}
                  <div className="space-y-3">
                    <h3 className="font-bold text-gray-900 flex items-center gap-1.5 text-xs">
                      <Clock className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Event History ({selectedTraceItem.events?.length || 0} Events)</span>
                    </h3>

                    {(!selectedTraceItem.events || selectedTraceItem.events.length === 0) ? (
                      <div className="p-4 text-center text-gray-400 italic">No events recorded for this item.</div>
                    ) : (
                      <div className="relative pl-6 space-y-4 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-gray-200">
                        {selectedTraceItem.events.map((event, idx) => (
                          <div key={event.id || idx} className="relative bg-white border rounded-lg p-3 shadow-xs space-y-1">
                            <span className="absolute -left-6 top-3 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-4 ring-white" />
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-emerald-700 text-[11px]">
                                {(event.action || event.eventType || "").replace(/_/g, " ")}
                              </span>
                              <span className="text-[10px] text-gray-400 font-mono">
                                {new Date(event.createdAt).toLocaleString()}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-gray-600">
                              <span className="font-mono font-semibold bg-gray-100 px-1 rounded text-gray-800">
                                {event.sourceRef || event.sourceType || "Ref"}
                              </span>
                              {event.warehouse && (
                                <span className="flex items-center gap-0.5 text-gray-500">
                                  <Building2 className="w-2.5 h-2.5" />
                                  <span>{event.warehouse.name}</span>
                                </span>
                              )}
                              <span className="ml-auto font-bold font-mono">
                                {event.quantity > 0 ? `+${event.quantity}` : event.quantity}
                              </span>
                            </div>
                            {event.notes && (
                              <p className="text-[10px] text-gray-500 bg-gray-50 p-1.5 rounded italic">
                                {event.notes}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="p-3 border-t bg-gray-50 flex justify-end">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setIsTraceDrawerOpen(false)}
                className="text-xs"
              >
                Close Trail
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: CREATE / EDIT WAREHOUSE ================= */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="text-sm font-bold text-gray-900">
                {editingWarehouse ? "Edit Warehouse Location" : "Add Warehouse Location"}
              </h2>
              <button
                onClick={() => setIsFormOpen(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="space-y-4">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">
                  Warehouse Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Main Distribution Center"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Code / Identifier</label>
                  <input
                    type="text"
                    placeholder="e.g., WH-CAS-01"
                    value={formData.code}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                    className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Status</label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({ ...formData, status: e.target.value as "Active" | "Inactive" })
                    }
                    className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">Street Address</label>
                <input
                  type="text"
                  placeholder="e.g., Boulevard Zerktouni, Lot 14"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">City</label>
                  <input
                    type="text"
                    placeholder="e.g., Casablanca"
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Country</label>
                  <input
                    type="text"
                    value={formData.country}
                    onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                    className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="isDefault"
                  checked={formData.isDefault}
                  onChange={(e) => setFormData({ ...formData, isDefault: e.target.checked })}
                  className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                />
                <label htmlFor="isDefault" className="text-gray-700 cursor-pointer">
                  Designate as default warehouse (primary destination for goods receiving)
                </label>
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">Internal Notes</label>
                <textarea
                  rows={2}
                  placeholder="Access instructions, capacity, or manager details..."
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsFormOpen(false)}
                  disabled={submitting}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={submitting}
                  className="text-xs bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {submitting ? "Saving..." : editingWarehouse ? "Save Changes" : "Create Warehouse"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: CREATE WAREHOUSE TRANSFER ================= */}
      {isCreateTransferOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h2 className="text-sm font-bold text-gray-900">New Warehouse Stock Transfer</h2>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Move inventory between storage locations without changing global stock balances.
                </p>
              </div>
              <button
                onClick={() => setIsCreateTransferOpen(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitTransfer} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">
                    Source Warehouse (Origin) <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={newTransferData.sourceWarehouseId}
                    onChange={(e) => handleSourceWarehouseChange(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none bg-white"
                  >
                    <option value="">Select origin facility...</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} {w.isDefault ? "(Default)" : ""} ({w.totalQuantity} units)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-gray-700 mb-1">
                    Destination Warehouse <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={newTransferData.destinationWarehouseId}
                    onChange={(e) =>
                      setNewTransferData({
                        ...newTransferData,
                        destinationWarehouseId: e.target.value,
                      })
                    }
                    className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none bg-white"
                  >
                    <option value="">Select destination facility...</option>
                    {warehouses.map((w) => (
                      <option
                        key={w.id}
                        value={w.id}
                        disabled={w.id === newTransferData.sourceWarehouseId}
                      >
                        {w.name} {w.isDefault ? "(Default)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Transfer Date</label>
                  <input
                    type="date"
                    value={newTransferData.transferDate}
                    onChange={(e) =>
                      setNewTransferData({ ...newTransferData, transferDate: e.target.value })
                    }
                    className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Notes / Reference</label>
                  <input
                    type="text"
                    placeholder="e.g., Seasonal rebalancing, urgent branch request"
                    value={newTransferData.notes}
                    onChange={(e) =>
                      setNewTransferData({ ...newTransferData, notes: e.target.value })
                    }
                    className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-2 border-t pt-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-gray-900 text-xs">Products to Transfer</h3>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddTransferItem}
                    className="text-[11px] h-7"
                  >
                    <Plus className="w-3 h-3 mr-1" />
                    Add Product
                  </Button>
                </div>

                <div className="border border-gray-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 text-gray-600 border-b">
                      <tr>
                        <th className="p-2 font-medium">Product / SKU</th>
                        <th className="p-2 font-medium w-28">Quantity</th>
                        <th className="p-2 font-medium w-20">Unit</th>
                        <th className="p-2 font-medium">Item Note</th>
                        <th className="p-2 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {newTransferData.items.map((it, idx) => {
                        const currentProduct = products.find((p) => p.id === it.productId);
                        const isCount = isCountBasedUnit(it.unit);
                        const qtyNum = Number(it.quantity);
                        const isQtyEntered = (it.quantity as any) !== "" && it.quantity !== null && it.quantity !== undefined;
                        const qtyValidation =
                          isQtyEntered && !isNaN(qtyNum)
                            ? validateQuantityForUnit(qtyNum, it.unit)
                            : { valid: false, error: "Quantity is required." };
                        const hasError = isQtyEntered && !qtyValidation.valid;

                        const trackingKey = `${newTransferData.sourceWarehouseId}_${it.productId}`;
                        const availableBatches = transferAvailableBatches[trackingKey] || [];
                        const availableSerials = transferAvailableSerials[trackingKey] || [];
                        const batchSum = (it.batchAllocations || []).reduce(
                          (acc, b) => acc + (Number(b.quantity) || 0),
                          0
                        );

                        return (
                          <React.Fragment key={idx}>
                            <tr className="align-top">
                              <td className="p-2">
                                <div className="space-y-1">
                                  <select
                                    value={it.productId}
                                    onChange={(e) =>
                                      handleUpdateTransferItem(idx, "productId", e.target.value)
                                    }
                                    className="w-full border border-gray-300 rounded p-1 text-xs bg-white"
                                  >
                                    <option value="">Select product...</option>
                                    {products.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.name} ({p.sku}) {p.trackingMode && p.trackingMode !== "NONE" ? `[${p.trackingMode}]` : ""}
                                      </option>
                                    ))}
                                  </select>
                                  {currentProduct?.trackingMode === "BATCH" && (
                                    <Badge variant="neutral" className="text-[10px] bg-purple-50 text-purple-700 border-purple-200">
                                      BATCH TRACKED
                                    </Badge>
                                  )}
                                  {currentProduct?.trackingMode === "SERIAL" && (
                                    <Badge variant="neutral" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                                      SERIAL TRACKED
                                    </Badge>
                                  )}
                                </div>
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  min={isCount ? 1 : 0.001}
                                  step={isCount ? 1 : "any"}
                                  value={it.quantity}
                                  onChange={(e) =>
                                    handleUpdateTransferItem(idx, "quantity", e.target.value)
                                  }
                                  className={`w-full border rounded p-1 text-xs ${
                                    hasError
                                      ? "border-rose-400 bg-rose-50/50 text-rose-900"
                                      : "border-gray-300"
                                  }`}
                                />
                                {hasError && (
                                  <p className="text-[10px] text-rose-600 mt-0.5 leading-tight">
                                    {isCount
                                      ? "Whole numbers only for count units."
                                      : (qtyValidation.error || "Must be > 0.")}
                                  </p>
                                )}
                              </td>
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={it.unit}
                                  onChange={(e) =>
                                    handleUpdateTransferItem(idx, "unit", e.target.value)
                                  }
                                  className="w-full border border-gray-300 rounded p-1 text-xs bg-gray-50 text-gray-600"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="text"
                                  placeholder="Batch #, notes"
                                  value={it.notes || ""}
                                  onChange={(e) =>
                                    handleUpdateTransferItem(idx, "notes", e.target.value)
                                  }
                                  className="w-full border border-gray-300 rounded p-1 text-xs"
                                />
                              </td>
                              <td className="p-2 text-center">
                                {newTransferData.items.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveTransferItem(idx)}
                                    className="text-gray-400 hover:text-rose-600"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </td>
                            </tr>

                            {/* Batch allocation controls */}
                            {currentProduct?.trackingMode === "BATCH" && (
                              <tr className="bg-purple-50/30">
                                <td colSpan={5} className="px-3 py-2 border-t border-purple-100">
                                  <div className="p-2 bg-purple-50/70 border border-purple-200 rounded text-[11px] space-y-1.5">
                                    <div className="flex items-center justify-between">
                                      <span className="font-semibold text-purple-900 flex items-center gap-1">
                                        <Layers className="w-3 h-3 text-purple-700" /> Allocate Available Batches
                                      </span>
                                      <span
                                        className={`text-[10px] font-bold ${
                                          batchSum === qtyNum && qtyNum > 0
                                            ? "text-emerald-700"
                                            : "text-amber-800"
                                        }`}
                                      >
                                        Allocated: {batchSum} / {qtyNum || 0} {it.unit}
                                      </span>
                                    </div>
                                    {availableBatches.length === 0 ? (
                                      <p className="text-amber-700 italic text-[11px]">
                                        No batches with available stock found in this source warehouse.
                                      </p>
                                    ) : (
                                      <div className="space-y-1 max-h-36 overflow-y-auto">
                                        {availableBatches.map((b) => {
                                          const alloc =
                                            it.batchAllocations.find((a) => a.batchId === b.id)?.quantity || "";
                                          return (
                                            <div
                                              key={b.id}
                                              className="flex items-center justify-between gap-2 bg-white/90 p-1.5 rounded border border-purple-100"
                                            >
                                              <div className="truncate">
                                                <span className="font-medium text-purple-950">
                                                  Lot: {b.lotNumber}
                                                </span>
                                                <span className="text-gray-500 ml-1.5 text-[10px]">
                                                  (Available: {b.quantity} {it.unit})
                                                </span>
                                                {b.expirationDate && (
                                                  <span className="text-gray-400 ml-1.5 text-[10px]">
                                                    Exp: {new Date(b.expirationDate).toLocaleDateString()}
                                                  </span>
                                                )}
                                              </div>
                                              <input
                                                type="number"
                                                min={0}
                                                max={b.quantity}
                                                step={isCount ? 1 : "any"}
                                                placeholder="0"
                                                value={alloc}
                                                onChange={(e) => {
                                                  const val = Math.max(0, Number(e.target.value) || 0);
                                                  const updatedAlloc = [
                                                    ...it.batchAllocations.filter((a) => a.batchId !== b.id),
                                                  ];
                                                  if (val > 0) updatedAlloc.push({ batchId: b.id, quantity: val });
                                                  setNewTransferData((prev) => {
                                                    const updatedItems = [...prev.items];
                                                    updatedItems[idx] = {
                                                      ...updatedItems[idx],
                                                      batchAllocations: updatedAlloc,
                                                    };
                                                    return { ...prev, items: updatedItems };
                                                  });
                                                }}
                                                className="w-24 border border-purple-300 rounded px-1.5 py-0.5 text-right font-mono text-xs"
                                              />
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}

                            {/* Serial number selection controls */}
                            {currentProduct?.trackingMode === "SERIAL" && (
                              <tr className="bg-blue-50/30">
                                <td colSpan={5} className="px-3 py-2 border-t border-blue-100">
                                  <div className="p-2 bg-blue-50/70 border border-blue-200 rounded text-[11px] space-y-1.5">
                                    <div className="flex items-center justify-between">
                                      <span className="font-semibold text-blue-900 flex items-center gap-1">
                                        <Barcode className="w-3 h-3 text-blue-700" /> Select Available Serial Numbers
                                      </span>
                                      <span
                                        className={`text-[10px] font-bold ${
                                          it.serialIds.length === qtyNum && qtyNum > 0
                                            ? "text-emerald-700"
                                            : "text-amber-800"
                                        }`}
                                      >
                                        Selected: {it.serialIds.length} / {qtyNum || 0} serials
                                      </span>
                                    </div>
                                    {availableSerials.length === 0 ? (
                                      <p className="text-amber-700 italic text-[11px]">
                                        No available serial numbers found in this source warehouse.
                                      </p>
                                    ) : (
                                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-36 overflow-y-auto">
                                        {availableSerials.map((s) => {
                                          const isSelected = it.serialIds.includes(s.id);
                                          return (
                                            <label
                                              key={s.id}
                                              className={`flex items-center gap-1.5 p-1 rounded border cursor-pointer ${
                                                isSelected
                                                  ? "bg-blue-100/80 border-blue-300 font-medium text-blue-950"
                                                  : "bg-white/90 border-gray-200 text-gray-700"
                                              }`}
                                            >
                                              <input
                                                type="checkbox"
                                                checked={isSelected}
                                                onChange={(e) => {
                                                  const updatedSerials = e.target.checked
                                                    ? [...it.serialIds, s.id]
                                                    : it.serialIds.filter((id) => id !== s.id);
                                                  setNewTransferData((prev) => {
                                                    const updatedItems = [...prev.items];
                                                    updatedItems[idx] = {
                                                      ...updatedItems[idx],
                                                      serialIds: updatedSerials,
                                                    };
                                                    return { ...prev, items: updatedItems };
                                                  });
                                                }}
                                                className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                              />
                                              <span className="truncate font-mono text-[10px]">
                                                {s.serialNumber}
                                              </span>
                                            </label>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="confirmTransferImmediately"
                  checked={newTransferData.confirmImmediately}
                  onChange={(e) =>
                    setNewTransferData({ ...newTransferData, confirmImmediately: e.target.checked })
                  }
                  className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                />
                <label htmlFor="confirmTransferImmediately" className="text-gray-700 cursor-pointer">
                  Confirm immediately and execute stock relocation (otherwise save as Draft)
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsCreateTransferOpen(false)}
                  disabled={actionInProgress}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    actionInProgress ||
                    !newTransferData.sourceWarehouseId ||
                    !newTransferData.destinationWarehouseId ||
                    newTransferData.sourceWarehouseId === newTransferData.destinationWarehouseId ||
                    newTransferData.items.length === 0 ||
                    newTransferData.items.some(
                      (it) =>
                        !it.productId ||
                        (it.quantity as any) === "" ||
                        !validateQuantityForUnit(Number(it.quantity), it.unit).valid
                    )
                  }
                  className="text-xs bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {actionInProgress
                    ? "Processing..."
                    : newTransferData.confirmImmediately
                    ? "Create & Confirm Transfer"
                    : "Save as Draft"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: CREATE STOCK ADJUSTMENT ================= */}
      {isCreateAdjustmentOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h2 className="text-sm font-bold text-gray-900">New Location Stock Adjustment</h2>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Adjust inventory for shrinkage, damages, or count variances.
                </p>
              </div>
              <button
                onClick={() => setIsCreateAdjustmentOpen(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitAdjustment} className="space-y-4">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">
                  Warehouse Location <span className="text-rose-500">*</span>
                </label>
                <select
                  value={newAdjustmentData.warehouseId}
                  onChange={(e) => {
                    const wid = e.target.value;
                    setNewAdjustmentData({ ...newAdjustmentData, warehouseId: wid, batchId: "", serialIds: [] });
                    if (wid && newAdjustmentData.productId) {
                      loadAdjTrackingOptions(wid, newAdjustmentData.productId);
                    }
                  }}
                  className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none bg-white"
                >
                  <option value="">Select warehouse...</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} {w.isDefault ? "(Default)" : ""} ({w.totalQuantity} units)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">
                  Product / SKU <span className="text-rose-500">*</span>
                </label>
                <select
                  value={newAdjustmentData.productId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    const prod = products.find((p) => p.id === pid);
                    setNewAdjustmentData({
                      ...newAdjustmentData,
                      productId: pid,
                      unit: prod?.unit || "Pcs",
                      batchId: "",
                      serialIds: [],
                    });
                    if (newAdjustmentData.warehouseId && pid) {
                      loadAdjTrackingOptions(newAdjustmentData.warehouseId, pid);
                    }
                  }}
                  className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none bg-white"
                >
                  <option value="">Select product...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.sku}) — Global Stock: {p.stockQuantity} {p.unit} {p.trackingMode && p.trackingMode !== "NONE" ? `[${p.trackingMode}]` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Adjustment Type</label>
                  <select
                    value={newAdjustmentData.type}
                    onChange={(e) =>
                      setNewAdjustmentData({
                        ...newAdjustmentData,
                        type: e.target.value as "Increase" | "Decrease",
                        batchId: "",
                        serialIds: [],
                      })
                    }
                    className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none bg-white font-semibold"
                  >
                    <option value="Increase">+ Increase Stock</option>
                    <option value="Decrease">- Decrease Stock</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-gray-700 mb-1">
                    Quantity ({newAdjustmentData.unit}) <span className="text-rose-500">*</span>
                  </label>
                  {(() => {
                    const isCountAdj = isCountBasedUnit(newAdjustmentData.unit);
                    const qtyVal = Number(newAdjustmentData.quantity);
                    const validation =
                      newAdjustmentData.quantity !== ("" as any) && !isNaN(qtyVal)
                        ? validateQuantityForUnit(qtyVal, newAdjustmentData.unit)
                        : { valid: false, error: "Quantity is required." };
                    const hasError = newAdjustmentData.quantity !== ("" as any) && !validation.valid;

                    return (
                      <>
                        <input
                          type="number"
                          min={isCountAdj ? 1 : 0.001}
                          step={isCountAdj ? 1 : "any"}
                          required
                          value={newAdjustmentData.quantity}
                          onChange={(e) =>
                            setNewAdjustmentData({
                              ...newAdjustmentData,
                              quantity: e.target.value as any,
                            })
                          }
                          className={`w-full border rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none ${
                            hasError
                              ? "border-rose-400 bg-rose-50/50 text-rose-900"
                              : "border-gray-300"
                          }`}
                        />
                        {hasError && (
                          <p className="text-[11px] text-rose-600 mt-1">
                            {isCountAdj
                              ? `For count-based unit "${newAdjustmentData.unit}", quantity must be a whole number (integer).`
                              : (validation.error || "Must be greater than 0.")}
                          </p>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* Dynamic Batch Tracking Fields */}
              {(() => {
                const currentAdjProd = products.find((p) => p.id === newAdjustmentData.productId);
                if (currentAdjProd?.trackingMode === "BATCH") {
                  return (
                    <div className="p-3 bg-purple-50/70 border border-purple-200 rounded-lg space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-purple-900 flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-purple-700" /> Batch Identification
                        </span>
                        <Badge variant="neutral" className="text-[10px] bg-purple-100 text-purple-800 border-purple-300">
                          BATCH TRACKED
                        </Badge>
                      </div>

                      {newAdjustmentData.type === "Increase" ? (
                        <div className="space-y-2">
                          <div className="flex items-center gap-4 text-xs font-medium">
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="radio"
                                name="adjBatchMode"
                                checked={!newAdjustmentData.isNewBatch}
                                onChange={() => setNewAdjustmentData({ ...newAdjustmentData, isNewBatch: false })}
                              />
                              Existing Batch
                            </label>
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="radio"
                                name="adjBatchMode"
                                checked={newAdjustmentData.isNewBatch}
                                onChange={() => setNewAdjustmentData({ ...newAdjustmentData, isNewBatch: true })}
                              />
                              Create New Batch
                            </label>
                          </div>

                          {newAdjustmentData.isNewBatch ? (
                            <div className="grid grid-cols-2 gap-2 bg-white p-2 rounded border border-purple-100">
                              <div>
                                <label className="block text-[11px] font-semibold text-gray-700 mb-0.5">
                                  Lot Number <span className="text-rose-500">*</span>
                                </label>
                                <input
                                  type="text"
                                  placeholder="LOT-2026-001"
                                  value={newAdjustmentData.newBatch.lotNumber}
                                  onChange={(e) =>
                                    setNewAdjustmentData({
                                      ...newAdjustmentData,
                                      newBatch: { ...newAdjustmentData.newBatch, lotNumber: e.target.value },
                                    })
                                  }
                                  className="w-full border border-gray-300 rounded p-1 text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-gray-700 mb-0.5">
                                  Expiration Date
                                </label>
                                <input
                                  type="date"
                                  value={newAdjustmentData.newBatch.expirationDate}
                                  onChange={(e) =>
                                    setNewAdjustmentData({
                                      ...newAdjustmentData,
                                      newBatch: { ...newAdjustmentData.newBatch, expirationDate: e.target.value },
                                    })
                                  }
                                  className="w-full border border-gray-300 rounded p-1 text-xs"
                                />
                              </div>
                            </div>
                          ) : (
                            <div>
                              <select
                                value={newAdjustmentData.batchId}
                                onChange={(e) => setNewAdjustmentData({ ...newAdjustmentData, batchId: e.target.value })}
                                className="w-full border border-purple-300 rounded p-1.5 text-xs bg-white"
                              >
                                <option value="">Select existing batch in warehouse...</option>
                                {adjAvailableBatches.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    Lot: {b.lotNumber} (Stock: {b.quantity} {newAdjustmentData.unit})
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[11px] font-semibold text-purple-900 mb-1">
                            Select Batch to Decrease <span className="text-rose-500">*</span>
                          </label>
                          <select
                            value={newAdjustmentData.batchId}
                            onChange={(e) => setNewAdjustmentData({ ...newAdjustmentData, batchId: e.target.value })}
                            className="w-full border border-purple-300 rounded p-1.5 text-xs bg-white"
                          >
                            <option value="">Select batch...</option>
                            {adjAvailableBatches.map((b) => (
                              <option key={b.id} value={b.id}>
                                Lot: {b.lotNumber} (Available: {b.quantity} {newAdjustmentData.unit})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  );
                }

                if (currentAdjProd?.trackingMode === "SERIAL") {
                  return (
                    <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-lg space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-blue-900 flex items-center gap-1.5">
                          <Barcode className="w-3.5 h-3.5 text-blue-700" /> Serial Numbers Allocation
                        </span>
                        <Badge variant="neutral" className="text-[10px] bg-blue-100 text-blue-800 border-blue-300">
                          SERIAL TRACKED
                        </Badge>
                      </div>

                      {newAdjustmentData.type === "Increase" ? (
                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-blue-950">
                            Enter Explicit Serial Numbers (one per line or comma-separated) <span className="text-rose-500">*</span>
                          </label>
                          <textarea
                            rows={3}
                            placeholder="SN-10001&#10;SN-10002"
                            value={newAdjustmentData.serialNumbersText}
                            onChange={(e) => setNewAdjustmentData({ ...newAdjustmentData, serialNumbersText: e.target.value })}
                            className="w-full border border-blue-300 rounded p-1.5 text-xs font-mono"
                          />
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-gray-500 italic">No silent serial generation. Unique numbers required.</span>
                            {(() => {
                              const count = newAdjustmentData.serialNumbersText
                                .split(/[\n,]+/)
                                .map((s) => s.trim())
                                .filter((s) => s.length > 0).length;
                              const targetQty = Number(newAdjustmentData.quantity) || 0;
                              return (
                                <span className={`font-bold ${count === targetQty ? "text-emerald-700" : "text-amber-800"}`}>
                                  Entered: {count} / {targetQty}
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="block text-[11px] font-semibold text-blue-950">
                              Select Serials to Remove <span className="text-rose-500">*</span>
                            </label>
                            <span
                              className={`text-[10px] font-bold ${
                                newAdjustmentData.serialIds.length === Number(newAdjustmentData.quantity)
                                  ? "text-emerald-700"
                                  : "text-amber-800"
                              }`}
                            >
                              Selected: {newAdjustmentData.serialIds.length} / {newAdjustmentData.quantity}
                            </span>
                          </div>
                          {adjAvailableSerials.length === 0 ? (
                            <p className="text-amber-700 italic text-[11px]">No available serials found in this warehouse.</p>
                          ) : (
                            <div className="grid grid-cols-2 gap-1.5 max-h-32 overflow-y-auto bg-white p-2 rounded border border-blue-200">
                              {adjAvailableSerials.map((s) => {
                                const isSelected = newAdjustmentData.serialIds.includes(s.id);
                                return (
                                  <label
                                    key={s.id}
                                    className={`flex items-center gap-1.5 p-1 rounded border cursor-pointer ${
                                      isSelected ? "bg-blue-100/80 border-blue-300 text-blue-950 font-medium" : "border-gray-200 text-gray-700"
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={(e) => {
                                        const updated = e.target.checked
                                          ? [...newAdjustmentData.serialIds, s.id]
                                          : newAdjustmentData.serialIds.filter((id) => id !== s.id);
                                        setNewAdjustmentData({ ...newAdjustmentData, serialIds: updated });
                                      }}
                                      className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                    />
                                    <span className="truncate font-mono text-[10px]">{s.serialNumber}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                return null;
              })()}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Adjustment Date</label>
                  <input
                    type="date"
                    value={newAdjustmentData.adjustmentDate}
                    onChange={(e) =>
                      setNewAdjustmentData({
                        ...newAdjustmentData,
                        adjustmentDate: e.target.value,
                      })
                    }
                    className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Reason / Category</label>
                  <input
                    type="text"
                    placeholder="e.g., Physical count discrepancy, damaged"
                    value={newAdjustmentData.reason}
                    onChange={(e) =>
                      setNewAdjustmentData({ ...newAdjustmentData, reason: e.target.value })
                    }
                    className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">Audit Notes</label>
                <textarea
                  rows={2}
                  placeholder="Detailed explanation, approval reference, or count ticket number..."
                  value={newAdjustmentData.notes}
                  onChange={(e) =>
                    setNewAdjustmentData({ ...newAdjustmentData, notes: e.target.value })
                  }
                  className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="confirmAdjustmentImmediately"
                  checked={newAdjustmentData.confirmImmediately}
                  onChange={(e) =>
                    setNewAdjustmentData({
                      ...newAdjustmentData,
                      confirmImmediately: e.target.checked,
                    })
                  }
                  className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                />
                <label htmlFor="confirmAdjustmentImmediately" className="text-gray-700 cursor-pointer">
                  Confirm immediately and apply to inventory (otherwise save as Draft)
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsCreateAdjustmentOpen(false)}
                  disabled={actionInProgress}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    actionInProgress ||
                    !newAdjustmentData.warehouseId ||
                    !newAdjustmentData.productId ||
                    newAdjustmentData.quantity === ("" as any) ||
                    !validateQuantityForUnit(Number(newAdjustmentData.quantity), newAdjustmentData.unit).valid
                  }
                  className="text-xs bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {actionInProgress
                    ? "Saving..."
                    : newAdjustmentData.confirmImmediately
                    ? "Create & Confirm"
                    : "Save as Draft"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: REVERSE TRANSFER ================= */}
      {isReverseTransferModalOpen && transferToReverse && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-gray-900 text-sm">
                  Reverse Transfer {transferToReverse.transferNumber}
                </h3>
                <p className="text-gray-500 mt-1">
                  Revert physical inventory from {transferToReverse.destinationWarehouse?.name} back to {transferToReverse.sourceWarehouse?.name}.
                </p>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">
                Reason for Reversal <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder="e.g., Transfer cancelled in transit, incorrect destination"
                value={transferReverseReason}
                onChange={(e) => setTransferReverseReason(e.target.value)}
                className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setIsReverseTransferModalOpen(false);
                  setTransferToReverse(null);
                }}
                disabled={actionInProgress}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleReverseTransferConfirm}
                disabled={actionInProgress || !transferReverseReason.trim()}
                className="text-xs bg-purple-600 hover:bg-purple-700 text-white"
              >
                {actionInProgress ? "Reversing..." : "Confirm Reversal"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: REVERSE ADJUSTMENT ================= */}
      {isReverseAdjustmentModalOpen && adjustmentToReverse && (() => {
        const revType = adjustmentToReverse.adjustmentType || adjustmentToReverse.type || "Increase";
        const isRevIncrease = revType === "Increase";
        const compensatingAction = isRevIncrease ? "Decrease (OUT)" : "Increase (IN)";
        return (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 space-y-4 text-xs">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center shrink-0">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-bold text-gray-900 text-sm">
                    Reverse Stock Adjustment
                  </h3>
                  <p className="font-mono text-xs text-purple-700 font-semibold mt-0.5">
                    {adjustmentToReverse.adjustmentNumber}
                  </p>
                </div>
              </div>

              {/* Summary card */}
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-gray-500">Warehouse Location:</span>
                  <span className="font-semibold text-gray-800">
                    {adjustmentToReverse.warehouse?.name || "Main Warehouse"}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-500">Product:</span>
                  <span className="font-semibold text-gray-800">
                    {adjustmentToReverse.product?.name || "Product"}
                    {adjustmentToReverse.product?.sku ? ` (${adjustmentToReverse.product.sku})` : ""}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-500">Original Adjustment:</span>
                  <span className={`font-bold ${isRevIncrease ? "text-emerald-600" : "text-rose-600"}`}>
                    {revType} ({isRevIncrease ? "+" : "-"}{Number(adjustmentToReverse.quantity).toLocaleString()} {adjustmentToReverse.unit})
                  </span>
                </div>
                <div className="flex justify-between items-center pt-1 border-t border-gray-200">
                  <span className="text-purple-700 font-medium">Compensating Action:</span>
                  <span className="font-bold text-purple-800">
                    {compensatingAction} {Number(adjustmentToReverse.quantity).toLocaleString()} {adjustmentToReverse.unit}
                  </span>
                </div>
              </div>

              <p className="text-gray-600 text-[11px] leading-relaxed">
                Reversing this adjustment will post an atomic compensating stock movement to restore the previous balance. This action cannot be undone.
              </p>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">
                  Reason for Reversal <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g., Inventory recounts proved original count was accurate"
                  value={adjustmentReverseReason}
                  onChange={(e) => setAdjustmentReverseReason(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg p-2 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                />
                {!adjustmentReverseReason.trim() && (
                  <span className="text-[10px] text-gray-400 mt-1 block">
                    A specific explanation is required to maintain audit compliance.
                  </span>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setIsReverseAdjustmentModalOpen(false);
                    setAdjustmentToReverse(null);
                    setAdjustmentReverseReason("");
                  }}
                  disabled={actionInProgress}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleReverseAdjustmentConfirm}
                  disabled={actionInProgress || !adjustmentReverseReason.trim()}
                  className="text-xs bg-purple-600 hover:bg-purple-700 text-white"
                >
                  {actionInProgress ? "Reversing..." : "Confirm Reversal"}
                </Button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================= DRAWER: TRANSFER QUICK VIEW ================= */}
      {transferDetail && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
          <div className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col text-xs animate-in slide-in-from-right duration-200">
            {/* Header */}
            <div className="p-4 border-b border-gray-200 flex items-center justify-between bg-gray-50">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-5 h-5 text-blue-600" />
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-bold text-sm text-gray-900 font-mono">
                      {transferDetail.transferNumber}
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        transferDetail.status === "Confirmed"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : transferDetail.status === "Draft"
                          ? "bg-amber-50 text-amber-700 border border-amber-200"
                          : transferDetail.status === "Reversed"
                          ? "bg-purple-50 text-purple-700 border border-purple-200"
                          : "bg-gray-100 text-gray-600 border border-gray-200"
                      }`}
                    >
                      {transferDetail.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500">
                    Transfer Date: {new Date(transferDetail.transferDate).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setTransferDetail(null)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-200 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Warehouse Route Card */}
              <div className="p-4 bg-gray-50 border border-gray-200 rounded-xl grid grid-cols-2 gap-4 items-center">
                <div>
                  <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">
                    Source Facility
                  </p>
                  <p className="font-bold text-gray-900 mt-1">
                    {transferDetail.sourceWarehouse?.name}
                  </p>
                  {transferDetail.sourceWarehouse?.code && (
                    <p className="font-mono text-[10px] text-gray-500">
                      Code: {transferDetail.sourceWarehouse.code}
                    </p>
                  )}
                </div>

                <div>
                  <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">
                    Destination Facility
                  </p>
                  <p className="font-bold text-gray-900 mt-1">
                    {transferDetail.destinationWarehouse?.name}
                  </p>
                  {transferDetail.destinationWarehouse?.code && (
                    <p className="font-mono text-[10px] text-gray-500">
                      Code: {transferDetail.destinationWarehouse.code}
                    </p>
                  )}
                </div>
              </div>

              {transferDetail.notes && (
                <div className="p-3 bg-blue-50/50 border border-blue-200 rounded-lg">
                  <p className="text-[10px] font-bold text-blue-900 uppercase tracking-wider mb-0.5">
                    Transfer Notes
                  </p>
                  <p className="text-gray-700">{transferDetail.notes}</p>
                </div>
              )}

              {/* Line Items Table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-gray-900 text-xs">Transferred Items</h3>
                  {transferDetail.status === "Draft" && (
                    <span className="text-[11px] text-gray-500 italic">
                      Allocate batch or serial identities before confirming draft
                    </span>
                  )}
                </div>
                <div className="border border-gray-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 text-gray-600 border-b">
                      <tr>
                        <th className="p-2.5">SKU / Product</th>
                        <th className="p-2.5 text-right">Quantity</th>
                        <th className="p-2.5">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {(transferDetail.items || []).map((item) => {
                        const mode = item.product?.trackingMode;
                        const qtyNum = Number(item.quantity);
                        const isCount = isCountBasedUnit(item.unit);
                        const isDraft = transferDetail.status === "Draft";

                        const currentAlloc = drawerTrackingAllocations[item.productId] || {
                          batchAllocations: [],
                          serialIds: [],
                        };
                        const availableBatches = drawerAvailableBatches[item.productId] || [];
                        const availableSerials = drawerAvailableSerials[item.productId] || [];
                        const batchSum = (currentAlloc.batchAllocations || []).reduce(
                          (acc, b) => acc + (Number(b.quantity) || 0),
                          0
                        );

                        return (
                          <React.Fragment key={item.id}>
                            <tr className="align-top">
                              <td className="p-2.5">
                                <div className="font-semibold text-gray-900 flex items-center gap-1.5">
                                  {item.product.name}
                                  {mode === "BATCH" && (
                                    <Badge variant="neutral" className="text-[9px] bg-purple-50 text-purple-700 border-purple-200 py-0">
                                      BATCH
                                    </Badge>
                                  )}
                                  {mode === "SERIAL" && (
                                    <Badge variant="neutral" className="text-[9px] bg-blue-50 text-blue-700 border-blue-200 py-0">
                                      SERIAL
                                    </Badge>
                                  )}
                                </div>
                                <div className="font-mono text-[10px] text-gray-400">{item.product.sku}</div>
                              </td>
                              <td className="p-2.5 text-right font-bold text-blue-700">
                                {Number(item.quantity).toLocaleString()} {item.unit}
                              </td>
                              <td className="p-2.5 text-gray-500">
                                {item.notes || "—"}
                              </td>
                            </tr>

                            {/* Draft Batch Allocation Controls */}
                            {isDraft && mode === "BATCH" && (
                              <tr className="bg-purple-50/30">
                                <td colSpan={3} className="px-3 py-2 border-t border-purple-100">
                                  <div className="p-2 bg-purple-50/70 border border-purple-200 rounded text-[11px] space-y-1.5">
                                    <div className="flex items-center justify-between">
                                      <span className="font-semibold text-purple-900 flex items-center gap-1">
                                        <Layers className="w-3 h-3 text-purple-700" /> Allocate Batches ({transferDetail.sourceWarehouse?.name})
                                      </span>
                                      <span
                                        className={`text-[10px] font-bold ${
                                          batchSum === qtyNum ? "text-emerald-700" : "text-amber-800"
                                        }`}
                                      >
                                        Allocated: {batchSum} / {qtyNum} {item.unit}
                                      </span>
                                    </div>
                                    {availableBatches.length === 0 ? (
                                      <p className="text-amber-700 italic text-[11px]">
                                        No batches available in {transferDetail.sourceWarehouse?.name || "source warehouse"}.
                                      </p>
                                    ) : (
                                      <div className="space-y-1 max-h-36 overflow-y-auto">
                                        {availableBatches.map((b) => {
                                          const alloc =
                                            currentAlloc.batchAllocations.find((a) => a.batchId === b.id)?.quantity || "";
                                          return (
                                            <div
                                              key={b.id}
                                              className="flex items-center justify-between gap-2 bg-white/90 p-1.5 rounded border border-purple-100"
                                            >
                                              <div className="truncate">
                                                <span className="font-medium text-purple-950">Lot: {b.lotNumber}</span>
                                                <span className="text-gray-500 ml-1.5 text-[10px]">
                                                  (Available: {b.quantity} {item.unit})
                                                </span>
                                                {b.expirationDate && (
                                                  <span className="text-gray-400 ml-1.5 text-[10px]">
                                                    Exp: {new Date(b.expirationDate).toLocaleDateString()}
                                                  </span>
                                                )}
                                              </div>
                                              <input
                                                type="number"
                                                min={0}
                                                max={b.quantity}
                                                step={isCount ? 1 : "any"}
                                                placeholder="0"
                                                value={alloc}
                                                onChange={(e) => {
                                                  const val = Math.max(0, Number(e.target.value) || 0);
                                                  const updatedAlloc = [
                                                    ...currentAlloc.batchAllocations.filter((a) => a.batchId !== b.id),
                                                  ];
                                                  if (val > 0) updatedAlloc.push({ batchId: b.id, quantity: val });
                                                  setDrawerTrackingAllocations((prev) => ({
                                                    ...prev,
                                                    [item.productId]: {
                                                      ...currentAlloc,
                                                      batchAllocations: updatedAlloc,
                                                    },
                                                  }));
                                                }}
                                                className="w-24 border border-purple-300 rounded px-1.5 py-0.5 text-right font-mono text-xs"
                                              />
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}

                            {/* Draft Serial Selection Controls */}
                            {isDraft && mode === "SERIAL" && (
                              <tr className="bg-blue-50/30">
                                <td colSpan={3} className="px-3 py-2 border-t border-blue-100">
                                  <div className="p-2 bg-blue-50/70 border border-blue-200 rounded text-[11px] space-y-1.5">
                                    <div className="flex items-center justify-between">
                                      <span className="font-semibold text-blue-900 flex items-center gap-1">
                                        <Barcode className="w-3 h-3 text-blue-700" /> Select Serials ({transferDetail.sourceWarehouse?.name})
                                      </span>
                                      <span
                                        className={`text-[10px] font-bold ${
                                          currentAlloc.serialIds.length === qtyNum ? "text-emerald-700" : "text-amber-800"
                                        }`}
                                      >
                                        Selected: {currentAlloc.serialIds.length} / {qtyNum} serials
                                      </span>
                                    </div>
                                    {availableSerials.length === 0 ? (
                                      <p className="text-amber-700 italic text-[11px]">
                                        No available serial numbers found in {transferDetail.sourceWarehouse?.name || "source warehouse"}.
                                      </p>
                                    ) : (
                                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-36 overflow-y-auto">
                                        {availableSerials.map((s) => {
                                          const isSelected = currentAlloc.serialIds.includes(s.id);
                                          return (
                                            <label
                                              key={s.id}
                                              className={`flex items-center gap-1.5 p-1 rounded border cursor-pointer ${
                                                isSelected
                                                  ? "bg-blue-100/80 border-blue-300 font-medium text-blue-950"
                                                  : "bg-white/90 border-gray-200 text-gray-700"
                                              }`}
                                            >
                                              <input
                                                type="checkbox"
                                                checked={isSelected}
                                                onChange={(e) => {
                                                  const updated = e.target.checked
                                                    ? [...currentAlloc.serialIds, s.id]
                                                    : currentAlloc.serialIds.filter((id) => id !== s.id);
                                                  setDrawerTrackingAllocations((prev) => ({
                                                    ...prev,
                                                    [item.productId]: {
                                                      ...currentAlloc,
                                                      serialIds: updated,
                                                    },
                                                  }));
                                                }}
                                                className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                              />
                                              <span className="truncate font-mono text-[10px]">{s.serialNumber}</span>
                                            </label>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}

                            {/* Confirmed / Recorded Tracking Details */}
                            {!isDraft && item.tracking && (
                              <tr className="bg-gray-50/50">
                                <td colSpan={3} className="px-3 py-1.5 border-t border-gray-100 text-[11px]">
                                  {item.tracking.batchAllocations && item.tracking.batchAllocations.length > 0 && (
                                    <div className="flex items-center gap-2 text-purple-900">
                                      <span className="font-semibold">Batch Allocations:</span>
                                      {item.tracking.batchAllocations.map((b: any, bi: number) => (
                                        <span key={bi} className="font-mono bg-purple-100 px-1.5 py-0.5 rounded text-[10px]">
                                          Qty: {b.quantity}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {item.tracking.serialNumbers && item.tracking.serialNumbers.length > 0 && (
                                    <div className="flex items-center gap-1 text-blue-900 flex-wrap">
                                      <span className="font-semibold">Serials:</span>
                                      {item.tracking.serialNumbers.map((sn: string, si: number) => (
                                        <span key={si} className="font-mono bg-blue-100 px-1.5 py-0.5 rounded text-[10px]">
                                          {sn}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="p-4 border-t border-gray-200 bg-gray-50 flex items-center justify-between">
              <div>
                {transferDetail.status === "Draft" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleDeleteTransfer(transferDetail.id)}
                    disabled={actionInProgress || drawerSavingTracking}
                    className="text-xs text-rose-600 border-rose-200 hover:bg-rose-50"
                  >
                    Delete Draft
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {transferDetail.status === "Draft" && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleCancelTransfer(transferDetail.id)}
                      disabled={actionInProgress || drawerSavingTracking}
                      className="text-xs"
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleSaveTransferTracking(transferDetail.id)}
                      disabled={actionInProgress || drawerSavingTracking}
                      className="text-xs text-blue-700 border-blue-200 hover:bg-blue-50"
                    >
                      {drawerSavingTracking ? "Saving..." : "Save Allocations"}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleConfirmTransfer(transferDetail.id)}
                      disabled={actionInProgress || drawerSavingTracking}
                      className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      Confirm Transfer
                    </Button>
                  </>
                )}

                {transferDetail.status === "Confirmed" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setTransferToReverse(transferDetail);
                      setTransferReverseReason("");
                      setIsReverseTransferModalOpen(true);
                    }}
                    disabled={actionInProgress}
                    className="text-xs text-purple-600 border-purple-200 hover:bg-purple-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1" />
                    Reverse Transfer
                  </Button>
                )}

                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setTransferDetail(null)}
                  className="text-xs"
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= DRAWER: ADJUSTMENT QUICK VIEW ================= */}
      {adjustmentDetail && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
          <div className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col text-xs animate-in slide-in-from-right duration-200">
            {/* Header */}
            <div className="p-4 border-b border-gray-200 flex items-center justify-between bg-gray-50">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-5 h-5 text-purple-600" />
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-bold text-sm text-gray-900 font-mono">
                      {adjustmentDetail.adjustmentNumber}
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        adjustmentDetail.status === "Confirmed"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : adjustmentDetail.status === "Draft"
                          ? "bg-amber-50 text-amber-700 border border-amber-200"
                          : adjustmentDetail.status === "Reversed"
                          ? "bg-purple-50 text-purple-700 border border-purple-200"
                          : "bg-gray-100 text-gray-600 border border-gray-200"
                      }`}
                    >
                      {adjustmentDetail.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500">
                    Adjustment Date: {new Date(adjustmentDetail.adjustmentDate).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setAdjustmentDetail(null)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-200 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="p-4 bg-gray-50 border border-gray-200 rounded-xl space-y-3">
                <div className="flex justify-between items-center border-b pb-2">
                  <span className="text-gray-500">Warehouse Location:</span>
                  <span className="font-bold text-gray-900">
                    {adjustmentDetail.warehouse?.name}
                  </span>
                </div>

                <div className="flex justify-between items-center border-b pb-2">
                  <span className="text-gray-500">Product SKU:</span>
                  <span className="font-mono text-gray-700">
                    {adjustmentDetail.product?.sku}
                  </span>
                </div>

                <div className="flex justify-between items-center border-b pb-2">
                  <span className="text-gray-500">Product Name:</span>
                  <span className="font-bold text-gray-900">
                    {adjustmentDetail.product?.name}
                  </span>
                </div>

                <div className="flex justify-between items-center border-b pb-2">
                  <span className="text-gray-500">Adjustment Type:</span>
                  {(() => {
                    const detailType = adjustmentDetail.adjustmentType || adjustmentDetail.type || "Increase";
                    const isDetailIncrease = detailType === "Increase";
                    return (
                      <span
                        className={`font-bold ${
                          isDetailIncrease ? "text-emerald-600" : "text-rose-600"
                        }`}
                      >
                        {detailType} ({isDetailIncrease ? "+" : "-"}
                        {Number(adjustmentDetail.quantity).toLocaleString()} {adjustmentDetail.unit})
                      </span>
                    );
                  })()}
                </div>

                <div className="flex justify-between items-center border-b pb-2">
                  <span className="text-gray-500">Reason:</span>
                  <span className="font-medium text-gray-800">{adjustmentDetail.reason}</span>
                </div>

                {adjustmentDetail.stockMovementId && (
                  <div className="flex justify-between items-center">
                    <span className="text-gray-500">Audit Stock Movement:</span>
                    <span className="font-mono text-[10px] text-gray-600">
                      {adjustmentDetail.stockMovementId}
                    </span>
                  </div>
                )}
              </div>

              {adjustmentDetail.notes && (
                <div className="p-3 bg-purple-50/50 border border-purple-200 rounded-lg">
                  <p className="text-[10px] font-bold text-purple-900 uppercase tracking-wider mb-0.5">
                    Notes
                  </p>
                  <p className="text-gray-700">{adjustmentDetail.notes}</p>
                </div>
              )}

              {adjustmentDetail.tracking && (
                <div className="p-3 bg-purple-50/50 border border-purple-200 rounded-lg text-xs space-y-1">
                  <p className="text-[10px] font-bold text-purple-900 uppercase tracking-wider">
                    Tracking Identity
                  </p>
                  {adjustmentDetail.tracking.batch && (
                    <div className="text-purple-950 font-medium">
                      Batch Lot: <span className="font-mono">{adjustmentDetail.tracking.batch.lotNumber}</span>
                    </div>
                  )}
                  {adjustmentDetail.tracking.batchId && (
                    <div className="text-purple-950 font-medium">
                      Batch ID: <span className="font-mono">{adjustmentDetail.tracking.batchId}</span>
                    </div>
                  )}
                  {adjustmentDetail.tracking.serialNumbers && adjustmentDetail.tracking.serialNumbers.length > 0 && (
                    <div className="text-blue-950 font-medium flex items-center gap-1 flex-wrap">
                      <span>Serials:</span>
                      {adjustmentDetail.tracking.serialNumbers.map((s, idx) => (
                        <span key={idx} className="font-mono bg-blue-100 px-1 py-0.5 rounded text-[10px]">
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                  {adjustmentDetail.tracking.serialIds && adjustmentDetail.tracking.serialIds.length > 0 && (
                    <div className="text-blue-950 font-medium flex items-center gap-1 flex-wrap">
                      <span>Serial IDs:</span>
                      {adjustmentDetail.tracking.serialIds.map((s, idx) => (
                        <span key={idx} className="font-mono bg-blue-100 px-1 py-0.5 rounded text-[10px]">
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="p-4 border-t border-gray-200 bg-gray-50 flex items-center justify-between">
              <div>
                {adjustmentDetail.status === "Draft" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleDeleteAdjustment(adjustmentDetail.id)}
                    disabled={actionInProgress}
                    className="text-xs text-rose-600 border-rose-200 hover:bg-rose-50"
                  >
                    Delete Draft
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {adjustmentDetail.status === "Draft" && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleCancelAdjustment(adjustmentDetail.id)}
                      disabled={actionInProgress}
                      className="text-xs"
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleConfirmAdjustment(adjustmentDetail.id)}
                      disabled={actionInProgress}
                      className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      Confirm Adjustment
                    </Button>
                  </>
                )}

                {adjustmentDetail.status === "Confirmed" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setAdjustmentToReverse(adjustmentDetail);
                      setAdjustmentReverseReason("");
                      setIsReverseAdjustmentModalOpen(true);
                    }}
                    disabled={actionInProgress}
                    className="text-xs text-purple-600 border-purple-200 hover:bg-purple-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1" />
                    Reverse Adjustment
                  </Button>
                )}

                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setAdjustmentDetail(null)}
                  className="text-xs"
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= DRAWER: WAREHOUSE DETAIL ================= */}
      {viewWarehouse && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
          <div className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col text-xs animate-in slide-in-from-right duration-200">
            {/* Header */}
            <div className="p-4 border-b border-gray-200 flex items-center justify-between bg-gray-50">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-blue-600" />
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-bold text-sm text-gray-900">{viewWarehouse.name}</h2>
                    {viewWarehouse.isDefault && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold flex items-center gap-1">
                        <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                        Default Facility
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-gray-500">
                    {viewWarehouse.code ? `Code: ${viewWarehouse.code} • ` : ""}
                    {viewWarehouse.city ? `${viewWarehouse.city}, ` : ""}
                    {viewWarehouse.country}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setViewWarehouse(null)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-200 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Warehouse Metrics */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg">
                  <p className="text-[10px] text-gray-400 font-semibold uppercase">Stocked Items</p>
                  <p className="text-lg font-bold text-gray-900 mt-0.5">
                    {viewWarehouse.totalItems} SKUs
                  </p>
                </div>
                <div className="p-3 bg-blue-50/50 border border-blue-200 rounded-lg">
                  <p className="text-[10px] text-blue-700 font-semibold uppercase">Total Units</p>
                  <p className="text-lg font-bold text-blue-900 mt-0.5">
                    {viewWarehouse.totalQuantity.toLocaleString()}
                  </p>
                </div>
                <div className="p-3 bg-emerald-50/50 border border-emerald-200 rounded-lg">
                  <p className="text-[10px] text-emerald-700 font-semibold uppercase">Estimated Value</p>
                  <p className="text-lg font-bold text-emerald-900 mt-0.5">
                    {currency} {viewWarehouse.totalValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </p>
                </div>
              </div>

              {/* Location Details */}
              <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-lg space-y-1.5">
                <p className="font-semibold text-gray-900">Facility Information</p>
                <div className="grid grid-cols-2 gap-2 text-gray-600">
                  <div>
                    <span className="text-gray-400">Address: </span>
                    {viewWarehouse.address || "None specified"}
                  </div>
                  <div>
                    <span className="text-gray-400">Status: </span>
                    <span className="font-semibold text-gray-800">{viewWarehouse.status}</span>
                  </div>
                </div>
                {viewWarehouse.notes && (
                  <div className="pt-1 text-gray-500 border-t mt-1">
                    <span className="text-gray-400">Notes: </span>
                    {viewWarehouse.notes}
                  </div>
                )}
              </div>

              {/* Stock Items Table */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-bold text-gray-900 text-xs">Stock on Hand by Product</h3>
                  <span className="text-gray-400 text-[11px]">
                    {viewWarehouse.stocks.length} records
                  </span>
                </div>

                {viewWarehouse.stocks.length === 0 ? (
                  <div className="p-6 text-center border border-dashed border-gray-200 rounded-lg text-gray-400">
                    No products currently allocated to this location.
                  </div>
                ) : (
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-gray-50 text-gray-600 border-b border-gray-200 font-medium">
                        <tr>
                          <th className="p-2.5">Product / SKU</th>
                          <th className="p-2.5 text-right">In This Warehouse</th>
                          <th className="p-2.5 text-right">Global Stock</th>
                          <th className="p-2.5 text-right">Cost Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {viewWarehouse.stocks.map((item) => (
                          <tr key={item.id} className="hover:bg-gray-50/50">
                            <td className="p-2.5">
                              <div className="font-semibold text-gray-900">{item.product.name}</div>
                              <div className="font-mono text-[10px] text-gray-400">{item.product.sku}</div>
                            </td>
                            <td className="p-2.5 text-right font-bold text-blue-700">
                              {item.quantity} {item.product.unit}
                            </td>
                            <td className="p-2.5 text-right text-gray-600">
                              {item.product.stockQuantity} {item.product.unit}
                            </td>
                            <td className="p-2.5 text-right font-mono text-gray-700">
                              {currency} {(item.quantity * (item.product.purchaseCost || 0)).toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-gray-200 bg-gray-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {!viewWarehouse.isDefault && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleSetDefault(viewWarehouse)}
                    className="text-xs text-amber-600 border-amber-200 hover:bg-amber-50"
                  >
                    <Star className="w-3.5 h-3.5 mr-1" />
                    Make Default
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleOpenEdit(viewWarehouse)}
                  className="text-xs"
                >
                  Edit Details
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setViewWarehouse(null)}
                  className="text-xs"
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= DRAWER: RECONCILIATION ================= */}
      {isReconcileDrawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
          <div className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col text-xs animate-in slide-in-from-right duration-200">
            <div className="p-4 border-b border-gray-200 flex items-center justify-between bg-gray-50">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-blue-600" />
                <div>
                  <h2 className="font-bold text-sm text-gray-900">
                    Stock Reconciliation Audit
                  </h2>
                  <p className="text-[11px] text-gray-500">
                    Comparison of global Product.stockQuantity versus SUM(WarehouseStock.quantity)
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsReconcileDrawerOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-200 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {loadingReconcile ? (
                <div className="p-8 text-center text-gray-500">
                  <RefreshCw className="w-5 h-5 animate-spin mx-auto text-blue-600 mb-2" />
                  Auditing inventory across all warehouses...
                </div>
              ) : reconciliation ? (
                <>
                  <div
                    className={`p-4 rounded-xl border flex items-center justify-between ${
                      reconciliation.isSynchronized
                        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                        : "bg-amber-50 border-amber-200 text-amber-900"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {reconciliation.isSynchronized ? (
                        <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0" />
                      )}
                      <div>
                        <p className="font-bold text-sm">
                          {reconciliation.isSynchronized
                            ? "Inventory 100% Reconciled"
                            : `${reconciliation.discrepancyCount} Product(s) Require Allocation`}
                        </p>
                        <p className="text-[11px] opacity-80">
                          {reconciliation.isSynchronized
                            ? "All product stock units are perfectly matched to storage facilities."
                            : "Some global stock units have not yet been assigned to a warehouse."}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="p-2.5 bg-gray-50 border border-gray-200 rounded-lg">
                      <p className="text-[10px] text-gray-400 uppercase font-semibold">Catalog SKUs</p>
                      <p className="text-base font-bold text-gray-900 mt-0.5">
                        {reconciliation.totalProducts}
                      </p>
                    </div>
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg">
                      <p className="text-[10px] text-emerald-700 uppercase font-semibold">Synced</p>
                      <p className="text-base font-bold text-emerald-900 mt-0.5">
                        {reconciliation.synchronizedCount}
                      </p>
                    </div>
                    <div className="p-2.5 bg-gray-50 border border-gray-200 rounded-lg">
                      <p className="text-[10px] text-gray-400 uppercase font-semibold">Global Units</p>
                      <p className="text-base font-bold text-gray-900 mt-0.5">
                        {reconciliation.totalGlobalUnits.toLocaleString()}
                      </p>
                    </div>
                    <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-lg">
                      <p className="text-[10px] text-blue-700 uppercase font-semibold">Warehouse Units</p>
                      <p className="text-base font-bold text-blue-900 mt-0.5">
                        {reconciliation.totalWarehouseUnits.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-gray-50 text-gray-600 border-b border-gray-200 font-medium">
                        <tr>
                          <th className="p-2.5">SKU / Product</th>
                          <th className="p-2.5 text-right">Global Stock</th>
                          <th className="p-2.5 text-right">Warehouse Sum</th>
                          <th className="p-2.5 text-right">Variance</th>
                          <th className="p-2.5 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {reconciliation.items.map((item) => (
                          <tr key={item.productId} className="hover:bg-gray-50/50">
                            <td className="p-2.5">
                              <div className="font-semibold text-gray-900">{item.productName}</div>
                              <div className="font-mono text-[10px] text-gray-400">{item.sku}</div>
                            </td>
                            <td className="p-2.5 text-right font-medium text-gray-800">
                              {item.globalStock} {item.unit}
                            </td>
                            <td className="p-2.5 text-right font-medium text-blue-700">
                              {item.warehouseStockSum} {item.unit}
                            </td>
                            <td className={`p-2.5 text-right font-semibold ${item.difference !== 0 ? "text-amber-600" : "text-gray-400"}`}>
                              {item.difference === 0 ? "0" : (item.difference > 0 ? `+${item.difference}` : item.difference)}
                            </td>
                            <td className="p-2.5 text-center">
                              {item.status === "IN_SYNC" ? (
                                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-semibold">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Synced
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-semibold">
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                  Unallocated
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </div>

            <div className="p-4 border-t border-gray-200 bg-gray-50 flex items-center justify-between">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setIsInitModalOpen(true)}
                className="text-xs text-blue-600 border-blue-200 hover:bg-blue-50"
              >
                <Boxes className="w-3.5 h-3.5 mr-1" />
                <span>Initialize Default Warehouse Stock</span>
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleOpenReconciliation}
                  className="text-xs"
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1" />
                  <span>Re-check</span>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setIsReconcileDrawerOpen(false)}
                  className="text-xs"
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: INITIALIZE DEFAULT STOCK CONFIRMATION ================= */}
      {isInitModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                <Boxes className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-gray-900 text-sm">
                  Initialize Default Warehouse Stock
                </h3>
                <p className="text-gray-500 mt-1">
                  Non-destructive migration of opening balances.
                </p>
              </div>
            </div>

            <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-gray-700 space-y-1.5 text-[11px]">
              <p className="font-semibold text-gray-900">Safety Guarantees:</p>
              <ul className="list-disc pl-4 space-y-1 text-gray-600">
                <li>Creates a default "Main Warehouse" if one does not already exist.</li>
                <li>Populates warehouse stock records matching current Product.stockQuantity.</li>
                <li>Zero artificial StockMovement IN records generated (no double-counting).</li>
                <li>Historical stock movements and transactions are 100% preserved.</li>
                <li>Idempotent: running multiple times never duplicates inventory.</li>
              </ul>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setIsInitModalOpen(false)}
                disabled={initializing}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleInitializeStock}
                disabled={initializing}
                className="text-xs bg-blue-600 hover:bg-blue-700 text-white"
              >
                {initializing ? "Initializing..." : "Confirm & Initialize"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
