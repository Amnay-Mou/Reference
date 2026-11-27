"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Package,
  Plus,
  Download,
  Filter,
  Search,
  Eye,
  Edit2,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ArrowUpDown,
  Layers,
  DollarSign,
  X,
  Loader2,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  Copy,
  Check,
  Tag,
  Boxes,
  Archive,
  Warehouse as WarehouseIcon,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { isCountBasedUnit, validateQuantityForUnit } from "@/lib/invoice-utils";

interface StockMovement {
  id: string;
  type: string; // IN, OUT, ADJUSTMENT
  quantity: number;
  previousStock: number;
  newStock: number;
  reference: string | null;
  reason: string | null;
  createdAt: string;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  category: string;
  unit: string;
  sellingPrice: number;
  purchaseCost: number;
  taxRate: number;
  stockQuantity: number;
  reorderThreshold: number;
  status: string;
  trackingMode?: string;
  trackingAllocated?: boolean;
  createdAt: string;
  stockMovements?: StockMovement[];
}

interface SummaryMetrics {
  totalProducts: number;
  totalStockUnits: number;
  totalInventoryValue: number;
  lowStockCount: number;
  outOfStockCount: number;
}

const CATEGORIES = [
  "ALL",
  "General",
  "Hardware",
  "Software",
  "Services",
  "Office Supplies",
  "Merchandise",
  "Other",
];

const UNITS = ["Pcs", "Hours", "Days", "Box", "Kg", "Units", "Meters", "Set"];

export default function InventoryPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [summary, setSummary] = useState<SummaryMetrics>({
    totalProducts: 0,
    totalStockUnits: 0,
    totalInventoryValue: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [currency, setCurrency] = useState("MAD");

  // Notifications
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Drawer States
  const [isAddDrawerOpen, setIsAddDrawerOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [viewProduct, setViewProduct] = useState<Product | null>(null);
  const [adjustStockProduct, setAdjustStockProduct] = useState<Product | null>(null);

  // Form State for Add / Edit
  const [formData, setFormData] = useState({
    name: "",
    sku: "",
    description: "",
    category: "General",
    unit: "Pcs",
    sellingPrice: 0,
    purchaseCost: 0,
    taxRate: 20,
    stockQuantity: 0,
    reorderThreshold: 5,
    status: "Active",
    trackingMode: "NONE" as "NONE" | "BATCH" | "SERIAL",
  });
  const [savingProduct, setSavingProduct] = useState(false);

  // Stock Adjustment Form State
  const [stockAdjustmentData, setStockAdjustmentData] = useState({
    type: "IN", // IN, OUT, ADJUSTMENT
    quantity: 1,
    reference: "",
    reason: "",
  });
  const [savingStockAdjustment, setSavingStockAdjustment] = useState(false);

  // Copied SKU feedback
  const [copiedSku, setCopiedSku] = useState<string | null>(null);

  // Fetch products & business currency
  const fetchProducts = async (query = searchQuery, status = statusFilter, category = categoryFilter) => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (status !== "ALL") params.set("status", status);
      if (category !== "ALL") params.set("category", category);

      const [prodRes, bizRes] = await Promise.all([
        fetch(`/api/products?${params.toString()}`),
        fetch("/api/business"),
      ]);

      const prodJson = await prodRes.json();
      const bizJson = await bizRes.json();

      if (prodJson.success) {
        setProducts(prodJson.data);
        if (prodJson.summary) {
          setSummary(prodJson.summary);
        }
      }
      if (bizJson.success && bizJson.data?.currency) {
        setCurrency(bizJson.data.currency);
      }
    } catch (err) {
      console.error("Failed to load inventory:", err);
      setErrorMsg("Failed to connect to server.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts(searchQuery, statusFilter, categoryFilter);
  }, [searchQuery, statusFilter, categoryFilter]);

  const handleOpenAddDrawer = () => {
    setEditingProduct(null);
    const randSuffix = Math.floor(1000 + Math.random() * 9000);
    setFormData({
      name: "",
      sku: `SKU-${randSuffix}`,
      description: "",
      category: "General",
      unit: "Pcs",
      sellingPrice: 0,
      purchaseCost: 0,
      taxRate: 20,
      stockQuantity: 0,
      reorderThreshold: 5,
      status: "Active",
      trackingMode: "NONE",
    });
    setIsAddDrawerOpen(true);
  };

  const handleOpenEditDrawer = (product: Product) => {
    setEditingProduct(product);
    setFormData({
      name: product.name,
      sku: product.sku,
      description: product.description || "",
      category: product.category,
      unit: product.unit,
      sellingPrice: product.sellingPrice,
      purchaseCost: product.purchaseCost,
      taxRate: product.taxRate,
      stockQuantity: product.stockQuantity,
      reorderThreshold: product.reorderThreshold,
      status: product.status,
      trackingMode: (product.trackingMode as any) || "NONE",
    });
    setIsAddDrawerOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingProduct(true);
      setErrorMsg(null);

      // Validate SERIAL unit requirement
      if (formData.trackingMode === "SERIAL" && !isCountBasedUnit(formData.unit)) {
        setErrorMsg(
          `Cannot save product with SERIAL tracking: Unit "${formData.unit}" is a continuous measurement unit. SERIAL tracking requires discrete count-based units (e.g. Pcs, Units, Box).`
        );
        setSavingProduct(false);
        return;
      }

      const method = editingProduct ? "PUT" : "POST";
      const payload = editingProduct ? { ...formData, id: editingProduct.id } : formData;

      const res = await fetch("/api/products", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (json.success) {
        setSuccessMsg(
          editingProduct
            ? `Product "${json.data.name}" updated successfully.`
            : `Product "${json.data.name}" created successfully.`
        );
        setTimeout(() => setSuccessMsg(null), 3000);
        setIsAddDrawerOpen(false);
        fetchProducts();
      } else {
        setErrorMsg(json.error || "Failed to save product.");
      }
    } catch (err) {
      setErrorMsg("An unexpected error occurred while saving product.");
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete product "${name}"? This action cannot be undone.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/products?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(`Product "${name}" deleted.`);
        setTimeout(() => setSuccessMsg(null), 3000);
        if (viewProduct?.id === id) setViewProduct(null);
        fetchProducts();
      } else {
        setErrorMsg(json.error || "Failed to delete product.");
      }
    } catch (err) {
      setErrorMsg("Error deleting product.");
    }
  };

  const handleOpenStockAdjustment = (product: Product) => {
    setAdjustStockProduct(product);
    setStockAdjustmentData({
      type: "IN",
      quantity: 1,
      reference: "",
      reason: "",
    });
  };

  const handleSaveStockAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustStockProduct) return;

    try {
      if (adjustStockProduct) {
        const check = validateQuantityForUnit(Number(stockAdjustmentData.quantity), adjustStockProduct.unit);
        if (!check.valid) {
          setErrorMsg(check.error || "Invalid quantity for product unit.");
          return;
        }
      }

      setSavingStockAdjustment(true);
      setErrorMsg(null);

      const res = await fetch("/api/products/stock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: adjustStockProduct.id,
          type: stockAdjustmentData.type,
          quantity: Number(stockAdjustmentData.quantity),
          reference: stockAdjustmentData.reference,
          reason: stockAdjustmentData.reason,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message || "Stock movement recorded.");
        setTimeout(() => setSuccessMsg(null), 3000);
        setAdjustStockProduct(null);
        fetchProducts();

        // If currently viewing this product, refresh view details
        if (viewProduct?.id === adjustStockProduct.id) {
          handleOpenViewDrawer(adjustStockProduct.id);
        }
      } else {
        setErrorMsg(json.error || "Failed to record stock movement.");
      }
    } catch (err) {
      setErrorMsg("Error recording stock movement.");
    } finally {
      setSavingStockAdjustment(false);
    }
  };

  const handleOpenViewDrawer = async (productId: string) => {
    try {
      const res = await fetch(`/api/products?id=${productId}`);
      const json = await res.json();
      if (json.success) {
        setViewProduct(json.data);
      }
    } catch (err) {
      console.error("Failed to load product details:", err);
    }
  };

  const handleCopySku = (sku: string) => {
    navigator.clipboard.writeText(sku);
    setCopiedSku(sku);
    setTimeout(() => setCopiedSku(null), 2000);
  };

  const handleExportCSV = () => {
    const headers = [
      "SKU",
      "Product Name",
      "Category",
      "Unit",
      "Stock Quantity",
      "Reorder Alert Level",
      "Purchase Cost",
      "Selling Price",
      "Tax Rate (%)",
      "Stock Status",
      "Inventory Valuation",
    ];

    const rows = products.map((p) => {
      const statusLabel =
        p.stockQuantity <= 0
          ? "OUT_OF_STOCK"
          : p.stockQuantity <= p.reorderThreshold
          ? "LOW_STOCK"
          : "IN_STOCK";
      const val = Math.round(p.stockQuantity * p.purchaseCost * 100) / 100;
      return [
        `"${p.sku}"`,
        `"${p.name.replace(/"/g, '""')}"`,
        `"${p.category}"`,
        `"${p.unit}"`,
        p.stockQuantity,
        p.reorderThreshold,
        p.purchaseCost,
        p.sellingPrice,
        p.taxRate,
        `"${statusLabel}"`,
        val,
      ].join(",");
    });

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `refrens_inventory_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === products.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(products.map((p) => p.id));
    }
  };

  const toggleSelect = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((item) => item !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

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
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Top Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-text-primary">Products & Inventory</h1>
            <Badge variant="brand">Active</Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Track catalog items, SKU codes, stock-in/stock-out transactions, and reorder levels.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link href="/inventory/warehouses">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="text-xs"
            >
              <WarehouseIcon className="w-3.5 h-3.5 mr-1" />
              <span>Warehouses</span>
            </Button>
          </Link>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleExportCSV}
            className="text-xs"
          >
            <Download className="w-3.5 h-3.5 mr-1" />
            <span>Export CSV</span>
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={handleOpenAddDrawer}
            className="text-xs"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            <span>Add Product</span>
          </Button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="p-4 bg-white border border-border-light shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-muted">Total Products</span>
            <div className="w-8 h-8 rounded-lg bg-purple-50 text-brand-primary flex items-center justify-center">
              <Boxes className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-bold text-text-primary">
            {summary.totalProducts}
          </div>
          <span className="text-[11px] text-text-secondary mt-1 block">
            Across {CATEGORIES.length - 1} categories
          </span>
        </Card>

        <Card className="p-4 bg-white border border-border-light shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-muted">Stock On-Hand</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-bold text-text-primary">
            {summary.totalStockUnits.toLocaleString()}
          </div>
          <span className="text-[11px] text-text-secondary mt-1 block">
            Total inventory items
          </span>
        </Card>

        <Card className="p-4 bg-white border border-border-light shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-muted">Inventory Value</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-bold text-text-primary">
            {currency}{" "}
            {summary.totalInventoryValue.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <span className="text-[11px] text-text-secondary mt-1 block">
            At purchase cost basis
          </span>
        </Card>

        <Card className="p-4 bg-white border border-border-light shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-muted">Low / Out of Stock</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-600 flex items-center gap-1.5">
            <span>{summary.lowStockCount + summary.outOfStockCount}</span>
            <span className="text-xs font-normal text-text-muted">
              ({summary.outOfStockCount} out of stock)
            </span>
          </div>
          <span className="text-[11px] text-text-secondary mt-1 block">
            Requires replenishment
          </span>
        </Card>
      </div>

      {/* Main Table Card */}
      <Card className="bg-white border border-border-light shadow-sm overflow-hidden">
        {/* Table Filters & Toolbar */}
        <div className="p-4 border-b border-border-light flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Status Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 md:pb-0">
            {[
              { id: "ALL", label: "All Items", count: summary.totalProducts },
              {
                id: "IN_STOCK",
                label: "In Stock",
                count: Math.max(
                  0,
                  summary.totalProducts - (summary.lowStockCount + summary.outOfStockCount)
                ),
              },
              { id: "LOW_STOCK", label: "Low Stock", count: summary.lowStockCount },
              { id: "OUT_OF_STOCK", label: "Out of Stock", count: summary.outOfStockCount },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                  statusFilter === tab.id
                    ? "bg-brand-primary text-white"
                    : "text-text-secondary hover:bg-surface-subtle"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 text-[10px] rounded-full ${
                    statusFilter === tab.id
                      ? "bg-white/20 text-white"
                      : "bg-surface-subtle text-text-muted"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {/* Search & Category Filter */}
          <div className="flex items-center gap-2 w-full md:w-auto">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-border-neutral text-xs text-text-primary bg-white focus:outline-none focus:ring-1 focus:ring-brand-primary"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === "ALL" ? "All Categories" : cat}
                </option>
              ))}
            </select>

            <div className="relative flex-1 md:w-64">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                placeholder="Search products or SKU..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-border-neutral text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-brand-primary"
              />
            </div>
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle text-text-muted font-medium border-b border-border-light">
              <tr>
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    checked={products.length > 0 && selectedIds.length === products.length}
                    onChange={toggleSelectAll}
                    className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                  />
                </th>
                <th className="p-3">Product Name & Category</th>
                <th className="p-3">SKU</th>
                <th className="p-3 text-center">Unit</th>
                <th className="p-3 text-right">Selling Price</th>
                <th className="p-3 text-right">Purchase Cost</th>
                <th className="p-3 text-center">Stock Level</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-text-muted">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto text-brand-primary mb-2" />
                    <span>Loading products catalog...</span>
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-12 text-center text-text-muted">
                    <Package className="w-10 h-10 mx-auto text-text-muted/40 mb-3" />
                    <p className="font-semibold text-text-primary text-sm">No products found</p>
                    <p className="text-xs text-text-secondary mt-1">
                      {searchQuery
                        ? "No items match your search filter."
                        : "Start by adding your first product item to track inventory."}
                    </p>
                    <Button
                      size="sm"
                      onClick={handleOpenAddDrawer}
                      className="mt-4 text-xs"
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" />
                      <span>Add Product Item</span>
                    </Button>
                  </td>
                </tr>
              ) : (
                products.map((product) => {
                  const isSelected = selectedIds.includes(product.id);
                  const isOutOfStock = product.stockQuantity <= 0;
                  const isLowStock =
                    product.stockQuantity > 0 &&
                    product.stockQuantity <= product.reorderThreshold;

                  return (
                    <tr
                      key={product.id}
                      className={`hover:bg-surface-subtle/50 transition-colors ${
                        isSelected ? "bg-brand-light/20" : ""
                      }`}
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(product.id)}
                          className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                        />
                      </td>

                      <td className="p-3">
                        <button
                          type="button"
                          onClick={() => handleOpenViewDrawer(product.id)}
                          className="font-bold text-text-primary hover:text-brand-primary hover:underline text-left block"
                        >
                          {product.name}
                        </button>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[10px] text-text-muted bg-surface-subtle px-1.5 py-0.5 rounded border border-border-light">
                            {product.category}
                          </span>
                          {product.trackingMode && product.trackingMode !== "NONE" && (
                            <span
                              className={`text-[10px] px-1.5 py-0.2 rounded font-semibold border ${
                                product.trackingMode === "SERIAL"
                                  ? "bg-purple-50 text-purple-700 border-purple-200"
                                  : "bg-blue-50 text-blue-700 border-blue-200"
                              }`}
                            >
                              {product.trackingMode}
                            </span>
                          )}
                          {product.description && (
                            <span className="text-[10px] text-text-muted truncate max-w-[200px]">
                              {product.description}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-3 font-mono text-[11px] text-text-secondary">
                        <div className="flex items-center gap-1">
                          <span>{product.sku}</span>
                          <button
                            type="button"
                            onClick={() => handleCopySku(product.sku)}
                            className="p-1 text-text-muted hover:text-brand-primary"
                            title="Copy SKU"
                          >
                            {copiedSku === product.sku ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="p-3 text-center text-text-secondary">
                        {product.unit}
                      </td>

                      <td className="p-3 text-right font-semibold text-text-primary whitespace-nowrap">
                        {currency}{" "}
                        {product.sellingPrice.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })}
                      </td>

                      <td className="p-3 text-right text-text-secondary whitespace-nowrap">
                        {currency}{" "}
                        {product.purchaseCost.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })}
                      </td>

                      <td className="p-3 text-center font-bold">
                        <span
                          className={`${
                            isOutOfStock
                              ? "text-red-600"
                              : isLowStock
                              ? "text-amber-600"
                              : "text-text-primary"
                          }`}
                        >
                          {product.stockQuantity} {product.unit}
                        </span>
                      </td>

                      <td className="p-3">
                        {isOutOfStock ? (
                          <Badge variant="warning" className="bg-red-50 text-red-700 border-red-200">
                            Out of Stock
                          </Badge>
                        ) : isLowStock ? (
                          <Badge variant="warning">
                            Low Stock (≤{product.reorderThreshold})
                          </Badge>
                        ) : (
                          <Badge variant="success">In Stock</Badge>
                        )}
                      </td>

                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {/* Adjust Stock Button */}
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => handleOpenStockAdjustment(product)}
                            className="h-7 px-2 text-[11px] gap-1"
                            title="Record Stock In / Out"
                          >
                            <ArrowUpDown className="w-3 h-3" />
                            <span>Stock</span>
                          </Button>

                          {/* View */}
                          <button
                            type="button"
                            onClick={() => handleOpenViewDrawer(product.id)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="View Details & Ledger"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          {/* Edit */}
                          <button
                            type="button"
                            onClick={() => handleOpenEditDrawer(product)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Edit Product"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          {/* Delete */}
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(product.id, product.name)}
                            className="p-1.5 rounded text-text-muted hover:text-red-600 hover:bg-red-50"
                            title="Delete Product"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Slide-over Drawer: Add / Edit Product */}
      {isAddDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setIsAddDrawerOpen(false)}
          />

          <div className="relative w-full max-w-lg bg-white shadow-2xl h-full flex flex-col z-10 overflow-y-auto">
            {/* Drawer Header */}
            <div className="p-5 border-b border-border-light flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2.5">
                <Package className="w-5 h-5 text-brand-primary" />
                <div>
                  <h3 className="text-base font-bold text-text-primary">
                    {editingProduct ? `Edit ${editingProduct.name}` : "Add New Product Item"}
                  </h3>
                  <span className="text-xs text-text-secondary">
                    Configure catalog item attributes and pricing
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddDrawerOpen(false)}
                className="p-1.5 text-text-muted hover:text-text-primary rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body Form */}
            <form onSubmit={handleSaveProduct} className="p-6 space-y-4 flex-1">
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1">
                  Product / Service Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. ERP Cloud License, Consulting Hour, USB Hub"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-border-neutral text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-text-primary mb-1">
                    SKU Code *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. SKU-1001"
                    value={formData.sku}
                    onChange={(e) => setFormData({ ...formData, sku: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 font-mono uppercase rounded-lg border border-border-neutral text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-primary mb-1">
                    Category
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-border-neutral text-xs text-text-primary bg-white focus:outline-none focus:ring-1 focus:ring-brand-primary"
                  >
                    {CATEGORIES.filter((c) => c !== "ALL").map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-text-primary mb-1">
                    Unit of Measurement
                  </label>
                  <select
                    value={formData.unit}
                    onChange={(e) => {
                      const newUnit = e.target.value;
                      // If switching to continuous unit while SERIAL was active, alert or adjust
                      setFormData({
                        ...formData,
                        unit: newUnit,
                        // Reset to NONE if user selected continuous unit while in SERIAL mode
                        trackingMode: !isCountBasedUnit(newUnit) && formData.trackingMode === "SERIAL" ? "NONE" : formData.trackingMode,
                      });
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-border-neutral text-xs text-text-primary bg-white focus:outline-none focus:ring-1 focus:ring-brand-primary"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-primary mb-1">
                    Default Tax Rate (%)
                  </label>
                  <select
                    value={formData.taxRate}
                    onChange={(e) => setFormData({ ...formData, taxRate: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-border-neutral text-xs text-text-primary bg-white focus:outline-none focus:ring-1 focus:ring-brand-primary"
                  >
                    <option value={0}>0% (Tax Exempt)</option>
                    <option value={5}>5%</option>
                    <option value={10}>10%</option>
                    <option value={14}>14%</option>
                    <option value={20}>20% (Standard VAT)</option>
                  </select>
                </div>
              </div>

              {/* Inventory Tracking Mode Configuration */}
              <div className="p-3 bg-surface-subtle border border-border-neutral rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-text-primary">
                    Inventory Tracking Mode
                  </label>
                  <span className="text-[10px] text-text-muted">
                    Defines lot or serial traceability
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {/* NONE */}
                  <label
                    className={`cursor-pointer rounded-lg border p-2.5 text-xs transition-all flex flex-col justify-between ${
                      formData.trackingMode === "NONE"
                        ? "border-brand-primary bg-brand-light/30 ring-1 ring-brand-primary"
                        : "border-border-neutral bg-white hover:border-gray-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-text-primary">NONE</span>
                      <input
                        type="radio"
                        name="trackingMode"
                        value="NONE"
                        checked={formData.trackingMode === "NONE"}
                        onChange={() => setFormData({ ...formData, trackingMode: "NONE" })}
                        className="text-brand-primary focus:ring-brand-primary"
                      />
                    </div>
                    <span className="text-[10px] text-text-muted leading-tight">
                      Standard inventory without lot or serial numbers.
                    </span>
                  </label>

                  {/* BATCH */}
                  <label
                    className={`cursor-pointer rounded-lg border p-2.5 text-xs transition-all flex flex-col justify-between ${
                      formData.trackingMode === "BATCH"
                        ? "border-brand-primary bg-brand-light/30 ring-1 ring-brand-primary"
                        : "border-border-neutral bg-white hover:border-gray-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-text-primary">BATCH</span>
                      <input
                        type="radio"
                        name="trackingMode"
                        value="BATCH"
                        checked={formData.trackingMode === "BATCH"}
                        onChange={() => {
                          setFormData({
                            ...formData,
                            trackingMode: "BATCH",
                            stockQuantity: editingProduct ? formData.stockQuantity : 0,
                          });
                        }}
                        className="text-brand-primary focus:ring-brand-primary"
                      />
                    </div>
                    <span className="text-[10px] text-text-muted leading-tight">
                      Batch/Lot tracking with expiry dates &amp; FEFO compliance.
                    </span>
                  </label>

                  {/* SERIAL */}
                  <label
                    className={`rounded-lg border p-2.5 text-xs transition-all flex flex-col justify-between ${
                      !isCountBasedUnit(formData.unit)
                        ? "opacity-50 cursor-not-allowed border-border-neutral bg-gray-50"
                        : formData.trackingMode === "SERIAL"
                        ? "cursor-pointer border-brand-primary bg-brand-light/30 ring-1 ring-brand-primary"
                        : "cursor-pointer border-border-neutral bg-white hover:border-gray-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-text-primary">SERIAL</span>
                      <input
                        type="radio"
                        name="trackingMode"
                        value="SERIAL"
                        disabled={!isCountBasedUnit(formData.unit)}
                        checked={formData.trackingMode === "SERIAL"}
                        onChange={() => {
                          if (isCountBasedUnit(formData.unit)) {
                            setFormData({
                              ...formData,
                              trackingMode: "SERIAL",
                              stockQuantity: editingProduct ? formData.stockQuantity : 0,
                            });
                          }
                        }}
                        className="text-brand-primary focus:ring-brand-primary"
                      />
                    </div>
                    <span className="text-[10px] text-text-muted leading-tight">
                      Unique serial number per unit (count-based units only).
                    </span>
                  </label>
                </div>

                {/* Inline validation if SERIAL is incompatible with current unit */}
                {!isCountBasedUnit(formData.unit) && (
                  <p className="text-[11px] text-amber-700 bg-amber-50 p-2 rounded border border-amber-200 mt-1">
                    Unit &quot;{formData.unit}&quot; is continuous. SERIAL tracking strictly requires count-based units (e.g. Pcs, Units, Box).
                  </p>
                )}

                {/* Note for new tracked product */}
                {!editingProduct && formData.trackingMode !== "NONE" && (
                  <p className="text-[11px] text-blue-700 bg-blue-50 p-2 rounded border border-blue-200 mt-1">
                    Tracked products ({formData.trackingMode}) start with 0 initial stock. Inbound inventory enters via Goods Receiving (GRN) or Stock Adjustments.
                  </p>
                )}

                {/* Note for editing existing product with stock */}
                {editingProduct && Number(editingProduct.stockQuantity) > 0 && formData.trackingMode !== (editingProduct.trackingMode || "NONE") && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded border border-amber-200 mt-1">
                    Notice: Product has {editingProduct.stockQuantity} {editingProduct.unit} existing stock. Changing tracking mode requires reconciling opening batch/serial allocations across warehouses.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-text-primary mb-1">
                    Selling Price ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formData.sellingPrice}
                    onChange={(e) => setFormData({ ...formData, sellingPrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-border-neutral text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-primary mb-1">
                    Purchase Cost ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formData.purchaseCost}
                    onChange={(e) => setFormData({ ...formData, purchaseCost: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-border-neutral text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-text-primary mb-1">
                    {editingProduct ? "Current Stock (Read Only)" : "Initial Stock Quantity"}
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    disabled={!!editingProduct || formData.trackingMode !== "NONE"}
                    value={formData.stockQuantity}
                    onChange={(e) => setFormData({ ...formData, stockQuantity: Number(e.target.value) })}
                    className={`w-full px-3 py-2 rounded-lg border border-border-neutral text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-primary ${
                      editingProduct || formData.trackingMode !== "NONE" ? "bg-surface-subtle text-text-muted cursor-not-allowed" : ""
                    }`}
                  />
                  {editingProduct ? (
                    <span className="text-[10px] text-text-muted mt-0.5 block">
                      Use &quot;Adjust Stock&quot; button to update on-hand balance.
                    </span>
                  ) : formData.trackingMode !== "NONE" ? (
                    <span className="text-[10px] text-blue-600 mt-0.5 block">
                      Initial stock locked to 0 for {formData.trackingMode}. Stock enters via GRN/Adjustments.
                    </span>
                  ) : null}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-primary mb-1">
                    Reorder Alert Level
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={formData.reorderThreshold}
                    onChange={(e) => setFormData({ ...formData, reorderThreshold: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-border-neutral text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-primary"
                  />
                  <span className="text-[10px] text-text-muted mt-0.5 block">
                    Alert triggers when stock reaches this level.
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1">
                  Item Description
                </label>
                <textarea
                  rows={3}
                  placeholder="Optional product details, specifications or line item notes..."
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-border-neutral text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-primary"
                />
              </div>

              <div className="pt-4 border-t border-border-light flex items-center justify-end gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsAddDrawerOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={savingProduct}>
                  {savingProduct && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                  <span>{editingProduct ? "Save Changes" : "Create Product"}</span>
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Slide-over Drawer: Adjust Stock (IN, OUT, ADJUSTMENT) */}
      {adjustStockProduct && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setAdjustStockProduct(null)}
          />

          <div className="relative w-full max-w-md bg-white shadow-2xl h-full flex flex-col z-10 overflow-y-auto">
            <div className="p-5 border-b border-border-light flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2.5">
                <ArrowUpDown className="w-5 h-5 text-brand-primary" />
                <div>
                  <h3 className="text-base font-bold text-text-primary">
                    Record Stock Movement
                  </h3>
                  <span className="text-xs text-text-secondary">
                    {adjustStockProduct.name} ({adjustStockProduct.sku})
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdjustStockProduct(null)}
                className="p-1.5 text-text-muted hover:text-text-primary rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStockAdjustment} className="p-6 space-y-5 flex-1">
              {/* Current Status Box */}
              <div className="p-3 bg-surface-subtle border border-border-light rounded-lg flex items-center justify-between text-xs">
                <div>
                  <span className="text-text-muted block">Available On-Hand Stock</span>
                  <span className="font-bold text-base text-text-primary">
                    {adjustStockProduct.stockQuantity} {adjustStockProduct.unit}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-text-muted block">Reorder Alert At</span>
                  <span className="font-semibold text-amber-600">
                    ≤ {adjustStockProduct.reorderThreshold} {adjustStockProduct.unit}
                  </span>
                </div>
              </div>

              {/* Movement Type Radio Selection */}
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-2">
                  Transaction Type *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: "IN", label: "Stock In", desc: "Restock / Receive", color: "emerald" },
                    { id: "OUT", label: "Stock Out", desc: "Dispatch / Consume", color: "blue" },
                    { id: "ADJUSTMENT", label: "Adjustment", desc: "Cycle Count", color: "purple" },
                  ].map((typeOption) => (
                    <button
                      key={typeOption.id}
                      type="button"
                      onClick={() => setStockAdjustmentData({ ...stockAdjustmentData, type: typeOption.id })}
                      className={`p-2.5 rounded-lg border text-left transition-all ${
                        stockAdjustmentData.type === typeOption.id
                          ? "border-brand-primary bg-purple-50/50 ring-1 ring-brand-primary"
                          : "border-border-neutral hover:bg-surface-subtle"
                      }`}
                    >
                      <span className="font-bold text-xs text-text-primary block">
                        {typeOption.label}
                      </span>
                      <span className="text-[10px] text-text-muted block mt-0.5">
                        {typeOption.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Quantity Input */}
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1">
                  {stockAdjustmentData.type === "ADJUSTMENT"
                    ? `New Total Stock Count (${adjustStockProduct.unit}) *`
                    : `Quantity to ${stockAdjustmentData.type === "IN" ? "Add" : "Deduct"} (${adjustStockProduct.unit}) *`}
                </label>
                <input
                  type="number"
                  required
                  step={isCountBasedUnit(adjustStockProduct.unit) ? "1" : "any"}
                  min={stockAdjustmentData.type === "ADJUSTMENT" ? "0" : isCountBasedUnit(adjustStockProduct.unit) ? "1" : "0.0001"}
                  value={stockAdjustmentData.quantity}
                  onChange={(e) =>
                    setStockAdjustmentData({ ...stockAdjustmentData, quantity: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-border-neutral text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-primary"
                />

                {/* Projected Stock Preview */}
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-text-secondary">
                  <span>Projected new stock:</span>
                  <span className="font-bold text-text-primary">
                    {stockAdjustmentData.type === "IN"
                      ? `${adjustStockProduct.stockQuantity + Number(stockAdjustmentData.quantity)} ${adjustStockProduct.unit}`
                      : stockAdjustmentData.type === "OUT"
                      ? `${Math.max(0, adjustStockProduct.stockQuantity - Number(stockAdjustmentData.quantity))} ${adjustStockProduct.unit}`
                      : `${Number(stockAdjustmentData.quantity)} ${adjustStockProduct.unit}`}
                  </span>
                </div>

                {/* Overdraft Warning if Stock Out exceeds Available */}
                {stockAdjustmentData.type === "OUT" &&
                  Number(stockAdjustmentData.quantity) > adjustStockProduct.stockQuantity && (
                    <div className="mt-2 p-2.5 bg-red-50 border border-red-200 rounded text-red-700 text-xs flex items-center gap-1.5">
                      <XCircle className="w-4 h-4 shrink-0" />
                      <span>
                        Deduction exceeds available stock ({adjustStockProduct.stockQuantity} {adjustStockProduct.unit}). Negative inventory is disallowed.
                      </span>
                    </div>
                  )}
              </div>

              {/* Reference */}
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1">
                  Reference / Document Number
                </label>
                <input
                  type="text"
                  placeholder="e.g. PO-1049, Delivery Note, Cycle Audit #12"
                  value={stockAdjustmentData.reference}
                  onChange={(e) =>
                    setStockAdjustmentData({ ...stockAdjustmentData, reference: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-border-neutral text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-primary"
                />
              </div>

              {/* Notes / Reason */}
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1">
                  Reason / Notes
                </label>
                <textarea
                  rows={2}
                  placeholder="Reason for adjustment or movement details..."
                  value={stockAdjustmentData.reason}
                  onChange={(e) =>
                    setStockAdjustmentData({ ...stockAdjustmentData, reason: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-border-neutral text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-primary"
                />
              </div>

              <div className="pt-4 border-t border-border-light flex items-center justify-end gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setAdjustStockProduct(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    savingStockAdjustment ||
                    (stockAdjustmentData.type === "OUT" &&
                      Number(stockAdjustmentData.quantity) > adjustStockProduct.stockQuantity)
                  }
                >
                  {savingStockAdjustment && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                  <span>Save Stock Movement</span>
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Slide-over Drawer: Product Details & Stock Movement History */}
      {viewProduct && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setViewProduct(null)}
          />

          <div className="relative w-full max-w-xl bg-white shadow-2xl h-full flex flex-col z-10 overflow-y-auto">
            {/* Header */}
            <div className="p-5 border-b border-border-light flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2.5">
                <Package className="w-5 h-5 text-brand-primary" />
                <div>
                  <h3 className="text-base font-bold text-text-primary">
                    {viewProduct.name}
                  </h3>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="font-mono text-[11px] text-text-muted">
                      SKU: {viewProduct.sku}
                    </span>
                    <Badge
                      variant={
                        viewProduct.stockQuantity <= 0
                          ? "warning"
                          : viewProduct.stockQuantity <= viewProduct.reorderThreshold
                          ? "warning"
                          : "success"
                      }
                    >
                      {viewProduct.stockQuantity <= 0
                        ? "Out of Stock"
                        : viewProduct.stockQuantity <= viewProduct.reorderThreshold
                        ? "Low Stock"
                        : "In Stock"}
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    handleOpenStockAdjustment(viewProduct);
                  }}
                  className="text-xs"
                >
                  <ArrowUpDown className="w-3.5 h-3.5 mr-1" />
                  <span>Adjust Stock</span>
                </Button>
                <button
                  type="button"
                  onClick={() => setViewProduct(null)}
                  className="p-1.5 text-text-muted hover:text-text-primary rounded-md"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Content Body */}
            <div className="p-6 space-y-6 flex-1">
              {/* Product Info Grid */}
              <div className="grid grid-cols-2 gap-3 p-4 bg-surface-subtle border border-border-light rounded-xl text-xs">
                <div>
                  <span className="text-text-muted block">Category</span>
                  <span className="font-semibold text-text-primary">{viewProduct.category}</span>
                </div>
                <div>
                  <span className="text-text-muted block">Unit</span>
                  <span className="font-semibold text-text-primary">{viewProduct.unit}</span>
                </div>
                <div>
                  <span className="text-text-muted block">Selling Price</span>
                  <span className="font-bold text-text-primary">
                    {currency} {viewProduct.sellingPrice.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div>
                  <span className="text-text-muted block">Purchase Cost</span>
                  <span className="font-semibold text-text-secondary">
                    {currency} {viewProduct.purchaseCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div>
                  <span className="text-text-muted block">Default Tax Rate</span>
                  <span className="font-semibold text-text-primary">{viewProduct.taxRate}%</span>
                </div>
                <div>
                  <span className="text-text-muted block">Profit Margin</span>
                  <span className="font-semibold text-emerald-600">
                    {currency}{" "}
                    {Math.max(0, viewProduct.sellingPrice - viewProduct.purchaseCost).toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="col-span-2 pt-2 border-t border-border-light flex items-center justify-between">
                  <div>
                    <span className="text-text-muted block">Inventory Tracking Mode</span>
                    <span className="text-xs font-semibold text-text-primary">
                      {viewProduct.trackingMode === "SERIAL"
                        ? "Serial Number Tracking (SERIAL)"
                        : viewProduct.trackingMode === "BATCH"
                        ? "Batch / Lot Tracking (BATCH)"
                        : "Standard Inventory (NONE)"}
                    </span>
                  </div>
                  {viewProduct.trackingMode && viewProduct.trackingMode !== "NONE" ? (
                    <a
                      href={`/inventory/warehouses?tab=traceability&product=${viewProduct.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-brand-light text-brand-primary hover:bg-brand-primary hover:text-white transition-colors"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>View in Traceability</span>
                    </a>
                  ) : (
                    <span className="text-[11px] text-text-muted italic">Non-serialized</span>
                  )}
                </div>
              </div>

              {/* Stock Movement History Table */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-bold text-sm text-text-primary flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-brand-primary" />
                    <span>Stock Movement Audit Ledger</span>
                  </h4>
                  <span className="text-xs text-text-muted">
                    {viewProduct.stockMovements?.length || 0} transaction(s)
                  </span>
                </div>

                {viewProduct.stockMovements && viewProduct.stockMovements.length > 0 ? (
                  <div className="border border-border-light rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface-subtle text-text-muted border-b border-border-light">
                        <tr>
                          <th className="p-2.5">Date</th>
                          <th className="p-2.5">Type</th>
                          <th className="p-2.5">Warehouse</th>
                          <th className="p-2.5 text-right">Change</th>
                          <th className="p-2.5 text-right">Balance</th>
                          <th className="p-2.5">Ref / Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-light">
                        {viewProduct.stockMovements.map((mov) => (
                          <tr key={mov.id} className="hover:bg-surface-subtle/50">
                            <td className="p-2.5 text-text-secondary whitespace-nowrap">
                              {new Date(mov.createdAt).toLocaleDateString()}{" "}
                              <span className="text-[10px] text-text-muted">
                                {new Date(mov.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            </td>
                            <td className="p-2.5">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  mov.type === "IN"
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                    : mov.type === "OUT"
                                    ? "bg-blue-50 text-blue-700 border border-blue-200"
                                    : "bg-purple-50 text-purple-700 border border-purple-200"
                                }`}
                              >
                                {mov.type}
                              </span>
                            </td>
                            <td className="p-2.5 text-text-secondary whitespace-nowrap">
                              <span className="font-medium text-text-primary">
                                {(mov as any).warehouse?.name || "Default Warehouse"}
                              </span>
                            </td>
                            <td
                              className={`p-2.5 text-right font-bold ${
                                mov.type === "IN"
                                  ? "text-emerald-600"
                                  : mov.type === "OUT"
                                  ? "text-blue-600"
                                  : "text-purple-600"
                              }`}
                            >
                              {mov.type === "IN" ? `+${mov.quantity}` : mov.type === "OUT" ? `-${mov.quantity}` : `±${mov.quantity}`}
                            </td>
                            <td className="p-2.5 text-right font-mono text-text-primary">
                              {mov.previousStock} → <span className="font-bold">{mov.newStock}</span>
                            </td>
                            <td className="p-2.5 text-text-muted">
                              {mov.reference && (
                                <span className="font-medium text-text-primary block">
                                  {mov.reference}
                                </span>
                              )}
                              {mov.reason && <span className="text-[11px] block">{mov.reason}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-8 text-center text-text-muted bg-surface-subtle rounded-lg border border-border-light text-xs">
                    No recorded stock transactions for this item yet.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
