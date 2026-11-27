"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import {
  FileText,
  Plus,
  Search,
  Filter,
  Download,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Eye,
  Package,
  Calendar,
  X,
  Truck,
  RotateCcw,
  Building2,
  DollarSign,
  ArrowRight,
  ShieldCheck,
  ClipboardList,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { isCountBasedUnit, validateQuantityForUnit, round2 } from "@/lib/invoice-utils";

interface POItem {
  id?: string;
  productId?: string | null;
  description: string;
  quantity: number;
  receivedQuantity?: number;
  unit: string;
  unitPrice: number;
  taxRate: number;
  discount: number;
  amount: number;
  product?: { id: string; name: string; sku?: string | null; stockQuantity?: number } | null;
}

interface PurchaseOrder {
  id: string;
  orderNumber: string;
  supplierReference?: string | null;
  orderDate: string;
  expectedDeliveryDate?: string | null;
  deliveryAddress?: string | null;
  status: "Draft" | "Issued" | "Partially Received" | "Fully Received" | "Cancelled";
  subtotal: number;
  discountType: "PERCENT" | "FLAT";
  discountValue: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  currency: string;
  notes?: string | null;
  terms?: string | null;
  vendorId: string;
  vendor: {
    id: string;
    name: string;
    email?: string | null;
    phone?: string | null;
    city?: string | null;
    country?: string | null;
    address?: string | null;
    taxId?: string | null;
  };
  items: POItem[];
  goodsReceivingNotes?: any[];
  expenses?: any[];
}

interface GRNItem {
  id: string;
  purchaseOrderItemId: string;
  productId?: string | null;
  description: string;
  quantityOrdered: number;
  quantityReceived: number;
  unit: string;
  condition: "Good" | "Damaged" | "Defective";
  notes?: string | null;
  product?: { id: string; name: string; sku?: string | null } | null;
}

interface GoodsReceivingNote {
  id: string;
  grnNumber: string;
  receiptDate: string;
  deliveryReference?: string | null;
  status: "Confirmed" | "Cancelled";
  notes?: string | null;
  purchaseOrderId: string;
  purchaseOrder?: {
    id: string;
    orderNumber: string;
    status: string;
    orderDate: string;
  };
  vendorId: string;
  vendor?: {
    id: string;
    name: string;
    email?: string | null;
    phone?: string | null;
  };
  items: GRNItem[];
}

export default function PurchaseOrdersPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-96 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-purple-600" />
        </div>
      }
    >
      <PurchaseOrdersContent />
    </Suspense>
  );
}

function PurchaseOrdersContent() {
  // Tabs: 'orders' or 'grn'
  const [activeTab, setActiveTab] = useState<"orders" | "grn">("orders");

  // Data states
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GoodsReceivingNote[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [businessCurrency, setBusinessCurrency] = useState("MAD");
  const [isCurrencyManuallySet, setIsCurrencyManuallySet] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [vendorFilter, setVendorFilter] = useState("ALL");

  // Modals & Drawers
  const [isCreatePoOpen, setIsCreatePoOpen] = useState(false);
  const [isReceiveGoodsOpen, setIsReceiveGoodsOpen] = useState(false);
  const [selectedPoForDrawer, setSelectedPoForDrawer] = useState<PurchaseOrder | null>(null);
  const [selectedGrnForDrawer, setSelectedGrnForDrawer] = useState<GoodsReceivingNote | null>(null);
  const [grnStockMovements, setGrnStockMovements] = useState<any[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);

  // Form State for Create PO
  const [formData, setFormData] = useState<{
    vendorId: string;
    orderNumber: string;
    supplierReference: string;
    orderDate: string;
    expectedDeliveryDate: string;
    deliveryAddress: string;
    discountType: "PERCENT" | "FLAT";
    discountValue: number;
    notes: string;
    terms: string;
    currency: string;
    items: Array<{
      productId: string;
      description: string;
      quantity: number;
      unit: string;
      unitPrice: number;
      taxRate: number;
      discount: number;
    }>;
  }>({
    vendorId: "",
    orderNumber: "",
    supplierReference: "",
    orderDate: new Date().toISOString().slice(0, 10),
    expectedDeliveryDate: "",
    deliveryAddress: "",
    discountType: "PERCENT",
    discountValue: 0,
    notes: "",
    terms: "",
    currency: "MAD",
    items: [
      {
        productId: "",
        description: "",
        quantity: 1,
        unit: "Pcs",
        unitPrice: 0,
        taxRate: 20,
        discount: 0,
      },
    ],
  });

  // Form State for Receive Goods (GRN)
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [receivePoId, setReceivePoId] = useState<string>("");
  const [receivingEligibility, setReceivingEligibility] = useState<any>(null);
  const [grnFormData, setGrnFormData] = useState<{
    grnNumber: string;
    warehouseId: string;
    receiptDate: string;
    deliveryReference: string;
    notes: string;
    items: Array<{
      purchaseOrderItemId: string;
      description: string;
      unit: string;
      quantityOrdered: number;
      receivedQuantity: number;
      quantityRemaining: number;
      quantityToReceive: number;
      condition: "Good" | "Damaged" | "Defective";
      notes: string;
      trackingMode?: string;
      lotNumber?: string;
      expirationDate?: string;
      serialsText?: string;
    }>;
  }>({
    grnNumber: "",
    warehouseId: "",
    receiptDate: new Date().toISOString().slice(0, 10),
    deliveryReference: "",
    notes: "",
    items: [],
  });

  // Submitting states
  const [submitting, setSubmitting] = useState(false);
  const [receiveLoading, setReceiveLoading] = useState(false);

  useEffect(() => {
    loadAllData();
  }, []);

  async function loadAllData() {
    try {
      setLoading(true);
      setError(null);

      const [poRes, grnRes, vRes, prodRes, bizRes, whRes] = await Promise.all([
        fetch("/api/purchase-orders"),
        fetch("/api/goods-receiving"),
        fetch("/api/vendors"),
        fetch("/api/products"),
        fetch("/api/business"),
        fetch("/api/warehouses"),
      ]);

      const [poData, grnData, vData, prodData, bizData, whData] = await Promise.all([
        poRes.json(),
        grnRes.json(),
        vRes.json(),
        prodRes.json(),
        bizRes.json(),
        whRes.json(),
      ]);

      if (poData.success) setPurchaseOrders(poData.purchaseOrders || []);
      if (grnData.success) setGrns(grnData.goodsReceivingNotes || []);
      if (whData.success) setWarehouses(whData.data || whData.warehouses || []);
      if (vData.success) {
        const vendorList = vData.data || vData.vendors || [];
        setVendors(vendorList);
      } else {
        console.error("Failed to load vendors:", vData.error);
      }
      if (prodData.success) {
        const prodList = prodData.data || prodData.products || [];
        setProducts(prodList);
      } else {
        console.error("Failed to load products:", prodData.error);
      }
      if (bizData.success && bizData.data?.currency) {
        setBusinessCurrency(bizData.data.currency);
      }
    } catch (err: any) {
      setError("Failed to load purchasing data: " + err.message);
    } finally {
      setLoading(false);
    }
  }

  // Auto fetch next PO number when opening modal
  async function openCreatePoModal() {
    try {
      const res = await fetch("/api/purchase-orders?action=next-number");
      const data = await res.json();
      const nextNum = data.success ? data.nextNumber : "PUR-00001";

      let currentVendors = vendors;
      if (currentVendors.length === 0) {
        try {
          const vRes = await fetch("/api/vendors");
          const vData = await vRes.json();
          if (vData.success) {
            currentVendors = vData.data || vData.vendors || [];
            setVendors(currentVendors);
          }
        } catch (_) {}
      }

      let currentProducts = products;
      if (currentProducts.length === 0) {
        try {
          const pRes = await fetch("/api/products");
          const pData = await pRes.json();
          if (pData.success) {
            currentProducts = pData.data || pData.products || [];
            setProducts(currentProducts);
          }
        } catch (_) {}
      }

      let activeBizCurrency = businessCurrency;
      try {
        const bRes = await fetch("/api/business");
        const bData = await bRes.json();
        if (bData.success && bData.data?.currency) {
          activeBizCurrency = bData.data.currency;
          setBusinessCurrency(activeBizCurrency);
        }
      } catch (_) {}

      const defaultVendor = currentVendors.length > 0 ? currentVendors[0] : null;
      const initialCurrency = defaultVendor?.currency || activeBizCurrency || "MAD";

      setIsCurrencyManuallySet(false);
      setFormData({
        vendorId: defaultVendor ? defaultVendor.id : "",
        orderNumber: nextNum,
        supplierReference: "",
        orderDate: new Date().toISOString().slice(0, 10),
        expectedDeliveryDate: "",
        deliveryAddress: "",
        discountType: "PERCENT",
        discountValue: 0,
        notes: "Thank you for supplying our business.",
        terms: "Standard 30-day payment terms upon verification of goods receiving.",
        currency: initialCurrency,
        items: [
          {
            productId: "",
            description: "",
            quantity: 1,
            unit: "Pcs",
            unitPrice: 0,
            taxRate: 20,
            discount: 0,
          },
        ],
      });
      setIsCreatePoOpen(true);
    } catch (e: any) {
      console.error("Failed to generate PO number", e);
      setIsCreatePoOpen(true);
    }
  }

  // Open Receive Goods Modal for a specific PO or general
  async function openReceiveGoodsModal(poId?: string) {
    const targetPoId = poId || purchaseOrders.find((p) => p.status === "Issued" || p.status === "Partially Received")?.id;
    if (!targetPoId) {
      alert("No active purchase orders are currently eligible for goods receiving.");
      return;
    }

    setReceivePoId(targetPoId);
    setReceiveLoading(true);
    setIsReceiveGoodsOpen(true);

    try {
      const [eligRes, numRes] = await Promise.all([
        fetch(`/api/purchase-orders?action=eligibility&id=${targetPoId}`),
        fetch("/api/goods-receiving?action=next-number"),
      ]);

      const eligData = await eligRes.json();
      const numData = await numRes.json();

      if (!eligData.success) {
        alert(eligData.error || "Could not fetch receiving eligibility.");
        setIsReceiveGoodsOpen(false);
        return;
      }

      setReceivingEligibility(eligData.eligibility);

      let currentWarehouses = warehouses;
      if (currentWarehouses.length === 0) {
        try {
          const wRes = await fetch("/api/warehouses");
          const wData = await wRes.json();
          if (wData.success) {
            currentWarehouses = wData.data || wData.warehouses || [];
            setWarehouses(currentWarehouses);
          }
        } catch (_) {}
      }

      const defaultWh =
        currentWarehouses.find((w: any) => w.isDefault && w.status === "Active") ||
        currentWarehouses.find((w: any) => w.status === "Active") ||
        currentWarehouses[0];

      setGrnFormData({
        grnNumber: numData.success ? numData.nextNumber : "GRN-00001",
        warehouseId: defaultWh?.id || "",
        receiptDate: new Date().toISOString().slice(0, 10),
        deliveryReference: "",
        notes: "",
        items: eligData.eligibility.items.map((it: any) => ({
          purchaseOrderItemId: it.id,
          description: it.description,
          unit: it.unit,
          quantityOrdered: it.quantityOrdered,
          receivedQuantity: it.receivedQuantity,
          quantityRemaining: it.quantityRemaining,
          quantityToReceive: it.quantityRemaining > 0 ? it.quantityRemaining : 0,
          condition: "Good" as const,
          notes: "",
          trackingMode: it.trackingMode || "NONE",
          lotNumber: "",
          expirationDate: "",
          serialsText: "",
        })),
      });
    } catch (err: any) {
      alert("Error initializing goods receiving: " + err.message);
      setIsReceiveGoodsOpen(false);
    } finally {
      setReceiveLoading(false);
    }
  }

  // View PO Drawer
  async function openPoDrawer(poId: string) {
    setDrawerLoading(true);
    try {
      const res = await fetch(`/api/purchase-orders?id=${poId}`);
      const data = await res.json();
      if (data.success) {
        setSelectedPoForDrawer(data.purchaseOrder);
      }
    } catch (err: any) {
      console.error("Error opening PO drawer:", err);
    } finally {
      setDrawerLoading(false);
    }
  }

  // View GRN Drawer
  async function openGrnDrawer(grnId: string) {
    setDrawerLoading(true);
    try {
      const res = await fetch(`/api/goods-receiving?id=${grnId}`);
      const data = await res.json();
      if (data.success) {
        setSelectedGrnForDrawer(data.grn);
        setGrnStockMovements(data.stockMovements || []);
      }
    } catch (err: any) {
      console.error("Error opening GRN drawer:", err);
    } finally {
      setDrawerLoading(false);
    }
  }

  // Handle PO line item change
  function handleItemChange(index: number, field: string, value: any) {
    const updated = [...formData.items];
    const item = { ...updated[index], [field]: value };

    // If product selected, auto-fill unit, purchase cost, description, and tax
    if (field === "productId") {
      if (value) {
        const prod = products.find((p) => p.id === value);
        if (prod) {
          item.description = prod.name;
          item.unit = prod.unit || "Pcs";
          item.taxRate = prod.taxRate !== undefined && prod.taxRate !== null ? Number(prod.taxRate) : 20;

          // SAFEGUARD: Only auto-populate price if PO currency matches product catalog/business currency
          const isSameCurrency = formData.currency === businessCurrency;
          if (isSameCurrency) {
            const cost = Number(prod.purchaseCost);
            item.unitPrice = !isNaN(cost) && cost > 0 ? cost : (Number(prod.sellingPrice) || 0);
          } else {
            // Currency mismatch: do NOT automatically copy numeric purchase cost across different currencies!
            // Require explicit cost entry in the PO currency to prevent treating MAD as USD or EUR
            item.unitPrice = 0;
          }
        }
      } else {
        item.productId = "";
      }
    }

    updated[index] = item;
    setFormData({ ...formData, items: updated });
  }

  function addItemRow() {
    setFormData({
      ...formData,
      items: [
        ...formData.items,
        {
          productId: "",
          description: "",
          quantity: 1,
          unit: "Pcs",
          unitPrice: 0,
          taxRate: 20,
          discount: 0,
        },
      ],
    });
  }

  function removeItemRow(index: number) {
    if (formData.items.length <= 1) return;
    const updated = formData.items.filter((_, i) => i !== index);
    setFormData({ ...formData, items: updated });
  }

  // Calculate live PO totals in form
  const formSubtotal = formData.items.reduce((acc, it) => acc + (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0), 0);
  const formLineDiscounts = formData.items.reduce((acc, it) => {
    const gross = (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0);
    return acc + (gross * (Number(it.discount) || 0)) / 100;
  }, 0);
  const formNetSubtotal = Math.max(0, formSubtotal - formLineDiscounts);
  const formDocDiscount =
    formData.discountType === "PERCENT"
      ? (formNetSubtotal * (Number(formData.discountValue) || 0)) / 100
      : Math.min(formNetSubtotal, Number(formData.discountValue) || 0);
  const formTaxTotal = formData.items.reduce((acc, it) => {
    const gross = (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0);
    const disc = (gross * (Number(it.discount) || 0)) / 100;
    const net = Math.max(0, gross - disc);
    return acc + (net * (Number(it.taxRate) || 0)) / 100;
  }, 0);
  const formGrandTotal = Math.max(0, formNetSubtotal - formDocDiscount) + formTaxTotal;

  // Submit PO
  async function handleSubmitPO(statusToSet: "Draft" | "Issued") {
    try {
      setSubmitting(true);
      setError(null);

      if (!formData.vendorId) {
        alert("Please select a vendor / supplier.");
        setSubmitting(false);
        return;
      }

      // Validate quantities for each item
      for (const it of formData.items) {
        if (!it.description.trim()) {
          alert("All line items must have a description.");
          setSubmitting(false);
          return;
        }
        if (it.productId && formData.currency !== businessCurrency && (Number(it.unitPrice) <= 0 || isNaN(Number(it.unitPrice)))) {
          alert(`Please enter an explicit purchase cost in ${formData.currency} for '${it.description}'. (Catalog cost is recorded in ${businessCurrency}).`);
          setSubmitting(false);
          return;
        }
        const val = validateQuantityForUnit(Number(it.quantity), it.unit);
        if (!val.valid) {
          alert(val.error);
          setSubmitting(false);
          return;
        }
      }

      const res = await fetch("/api/purchase-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          status: statusToSet,
        }),
      });

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || "Failed to create Purchase Order.");
      }

      setSuccessMessage(`Purchase Order ${data.purchaseOrder.orderNumber} successfully created as ${statusToSet}!`);
      setIsCreatePoOpen(false);
      await loadAllData();
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err: any) {
      alert("Error: " + err.message);
    } finally {
      setSubmitting(false);
    }
  }

  // Issue Draft PO
  async function handleIssuePo(poId: string) {
    if (!confirm("Are you sure you want to issue this Purchase Order to the supplier?")) return;
    try {
      const res = await fetch("/api/purchase-orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: poId, action: "issue" }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      setSuccessMessage("Purchase Order issued successfully!");
      await loadAllData();
      if (selectedPoForDrawer?.id === poId) {
        openPoDrawer(poId);
      }
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (e: any) {
      alert(e.message);
    }
  }

  // Cancel PO
  async function handleCancelPo(poId: string) {
    if (!confirm("Are you sure you want to cancel this Purchase Order?")) return;
    try {
      const res = await fetch("/api/purchase-orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: poId, action: "cancel" }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      setSuccessMessage("Purchase Order cancelled.");
      await loadAllData();
      if (selectedPoForDrawer?.id === poId) {
        openPoDrawer(poId);
      }
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (e: any) {
      alert(e.message);
    }
  }

  // Submit Goods Receiving (GRN)
  async function handleSubmitGRN() {
    try {
      setSubmitting(true);

      const itemsToReceive: any[] = [];
      for (const it of grnFormData.items) {
        const qty = Number(it.quantityToReceive) || 0;
        if (qty <= 0) continue;

        let batch: any = undefined;
        let serials: string[] | undefined = undefined;

        if (it.trackingMode === "BATCH") {
          if (!it.lotNumber || !it.lotNumber.trim()) {
            throw new Error(`Batch/Lot number is required for BATCH-tracked item "${it.description}".`);
          }
          batch = {
            lotNumber: it.lotNumber.trim(),
            expirationDate: it.expirationDate ? new Date(it.expirationDate) : null,
          };
        } else if (it.trackingMode === "SERIAL") {
          const raw = (it.serialsText || "")
            .split(/[\n,]+/)
            .map((s: string) => s.trim())
            .filter(Boolean);
          if (raw.length !== qty) {
            throw new Error(
              `Item "${it.description}" requires exactly ${qty} serial number(s) for receipt. Provided: ${raw.length}.`
            );
          }
          serials = raw;
        }

        itemsToReceive.push({
          purchaseOrderItemId: it.purchaseOrderItemId,
          quantityReceived: qty,
          condition: it.condition,
          notes: it.notes || null,
          batch,
          serials,
        });
      }

      if (itemsToReceive.length === 0) {
        alert("Please specify a quantity greater than zero for at least one item.");
        setSubmitting(false);
        return;
      }

      const res = await fetch("/api/goods-receiving", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purchaseOrderId: receivePoId,
          warehouseId: grnFormData.warehouseId || undefined,
          grnNumber: grnFormData.grnNumber,
          receiptDate: grnFormData.receiptDate,
          deliveryReference: grnFormData.deliveryReference,
          notes: grnFormData.notes,
          items: itemsToReceive,
        }),
      });

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || "Failed to confirm goods receipt.");
      }

      setSuccessMessage(`Goods Receipt ${data.grn.grnNumber} confirmed! Inventory updated atomically.`);
      setIsReceiveGoodsOpen(false);
      await loadAllData();
      if (selectedPoForDrawer?.id === receivePoId) {
        openPoDrawer(receivePoId);
      }
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err: any) {
      alert("Error confirming goods receipt: " + err.message);
    } finally {
      setSubmitting(false);
    }
  }

  // Reverse GRN
  async function handleReverseGrn(grnId: string) {
    const reason = prompt("Enter reason for reversing this Goods Receiving Note (stock will be deducted):");
    if (reason === null) return;

    try {
      const res = await fetch("/api/goods-receiving", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: grnId, action: "reverse", reason }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);

      setSuccessMessage("Goods Receiving Note successfully reversed and stock deducted.");
      await loadAllData();
      if (selectedGrnForDrawer?.id === grnId) {
        openGrnDrawer(grnId);
      }
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (e: any) {
      alert(e.message);
    }
  }

  // Filter Purchase Orders
  const filteredPOs = purchaseOrders.filter((po) => {
    if (statusFilter !== "ALL" && po.status !== statusFilter) return false;
    if (vendorFilter !== "ALL" && po.vendorId !== vendorFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchNum = po.orderNumber.toLowerCase().includes(q);
      const matchVendor = po.vendor?.name.toLowerCase().includes(q);
      const matchRef = po.supplierReference?.toLowerCase().includes(q);
      if (!matchNum && !matchVendor && !matchRef) return false;
    }
    return true;
  });

  // Filter GRNs
  const filteredGRNs = grns.filter((g) => {
    if (statusFilter !== "ALL" && g.status !== statusFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchNum = g.grnNumber.toLowerCase().includes(q);
      const matchPo = g.purchaseOrder?.orderNumber.toLowerCase().includes(q);
      const matchVendor = g.vendor?.name.toLowerCase().includes(q);
      const matchRef = g.deliveryReference?.toLowerCase().includes(q);
      if (!matchNum && !matchPo && !matchVendor && !matchRef) return false;
    }
    return true;
  });

  // Status badge styling helper
  function renderPoStatusBadge(status: string) {
    switch (status) {
      case "Draft":
        return <Badge variant="neutral" className="border-gray-300 text-gray-700 bg-gray-50">Draft</Badge>;
      case "Issued":
        return <Badge className="bg-blue-100 text-blue-800 border-blue-200">Issued</Badge>;
      case "Partially Received":
        return <Badge className="bg-amber-100 text-amber-800 border-amber-200">Partially Received</Badge>;
      case "Fully Received":
        return <Badge className="bg-green-100 text-green-800 border-green-200">Fully Received</Badge>;
      case "Cancelled":
        return <Badge className="bg-red-100 text-red-800 border-red-200">Cancelled</Badge>;
      default:
        return <Badge>{status}</Badge>;
    }
  }

  return (
    <div className="space-y-6 p-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">Purchasing & Goods Receiving</h1>
          <p className="text-sm text-gray-500 mt-1">
            Manage formal purchase orders to suppliers, track deliveries, and automate inventory stock receipts.
          </p>
        </div>
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3 shrink-0">
          <Button
            onClick={() => openReceiveGoodsModal()}
            variant="outline"
            className="flex items-center gap-2 border-purple-300 text-purple-700 hover:bg-purple-50 whitespace-nowrap shrink-0 px-3.5 sm:px-4 py-2 h-auto min-h-[38px] text-sm font-medium"
          >
            <Truck className="h-4 w-4 shrink-0 text-purple-600" />
            <span className="whitespace-nowrap">Receive Goods (GRN)</span>
          </Button>
          <Button
            onClick={openCreatePoModal}
            className="flex items-center gap-2 bg-purple-600 hover:bg-purple-700 text-white whitespace-nowrap shrink-0 px-4 py-2 h-auto min-h-[38px] text-sm font-medium shadow-sm"
          >
            <Plus className="h-4 w-4 shrink-0 text-white" />
            <span className="whitespace-nowrap">Create Purchase Order</span>
          </Button>
        </div>
      </div>

      {/* Success / Alert Banner */}
      {successMessage && (
        <div className="rounded-lg bg-green-50 p-4 border border-green-200 flex items-center gap-3 text-green-800">
          <CheckCircle2 className="h-5 w-5 text-green-600 flex-shrink-0" />
          <p className="text-sm font-medium">{successMessage}</p>
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-red-50 p-4 border border-red-200 flex items-center gap-3 text-red-800">
          <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0" />
          <p className="text-sm font-medium">{error}</p>
        </div>
      )}

      {/* KPI Stats Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4 border-gray-200 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-gray-500">Total Purchase Orders</span>
            <FileText className="h-5 w-5 text-purple-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-gray-900">{purchaseOrders.length}</span>
            <span className="text-xs text-gray-500">
              {purchaseOrders.filter((p) => p.status === "Draft").length} Drafts
            </span>
          </div>
        </Card>

        <Card className="p-4 border-gray-200 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-gray-500">Awaiting Receiving</span>
            <Truck className="h-5 w-5 text-amber-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-amber-600">
              {purchaseOrders.filter((p) => p.status === "Issued" || p.status === "Partially Received").length}
            </span>
            <span className="text-xs text-gray-500">Issued & In Delivery</span>
          </div>
        </Card>

        <Card className="p-4 border-gray-200 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-gray-500">Fully Received POs</span>
            <ShieldCheck className="h-5 w-5 text-green-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-green-600">
              {purchaseOrders.filter((p) => p.status === "Fully Received").length}
            </span>
            <span className="text-xs text-gray-500">Completed Orders</span>
          </div>
        </Card>

        <Card className="p-4 border-gray-200 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-gray-500">Goods Receiving Notes</span>
            <ClipboardList className="h-5 w-5 text-indigo-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-indigo-600">{grns.length}</span>
            <span className="text-xs text-gray-500">Confirmed GRNs</span>
          </div>
        </Card>
      </div>

      {/* Main Tabs Navigation */}
      <div className="border-b border-gray-200">
        <nav className="-mb-px flex space-x-8">
          <button
            onClick={() => {
              setActiveTab("orders");
              setStatusFilter("ALL");
            }}
            className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm transition-colors ${
              activeTab === "orders"
                ? "border-purple-600 text-purple-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            Purchase Orders ({purchaseOrders.length})
          </button>
          <button
            onClick={() => {
              setActiveTab("grn");
              setStatusFilter("ALL");
            }}
            className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm transition-colors ${
              activeTab === "grn"
                ? "border-purple-600 text-purple-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            Goods Receiving Notes ({grns.length})
          </button>
        </nav>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder={
                activeTab === "orders"
                  ? "Search by PO #, supplier ref, vendor name..."
                  : "Search by GRN #, PO #, delivery ref..."
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-md border border-gray-300 pl-9 pr-4 py-2 text-sm focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500"
            />
          </div>

          {activeTab === "orders" ? (
            <>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500"
              >
                <option value="ALL">All Statuses</option>
                <option value="Draft">Draft</option>
                <option value="Issued">Issued</option>
                <option value="Partially Received">Partially Received</option>
                <option value="Fully Received">Fully Received</option>
                <option value="Cancelled">Cancelled</option>
              </select>

              <select
                value={vendorFilter}
                onChange={(e) => setVendorFilter(e.target.value)}
                className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500"
              >
                <option value="ALL">All Vendors</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500"
            >
              <option value="ALL">All Statuses</option>
              <option value="Confirmed">Confirmed</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          )}
        </div>

        <Button
          onClick={loadAllData}
          variant="outline"
          size="sm"
          className="text-gray-600 hover:text-gray-900"
        >
          <RotateCcw className="h-4 w-4 mr-1.5" />
          Refresh
        </Button>
      </div>

      {/* Main Tab Content */}
      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-purple-600" />
        </div>
      ) : activeTab === "orders" ? (
        /* Purchase Orders Table */
        <Card className="overflow-hidden border border-gray-200">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-left text-sm">
              <thead className="bg-gray-50 text-gray-500 font-medium">
                <tr>
                  <th className="py-3.5 pl-4 pr-3">PO Number</th>
                  <th className="px-3 py-3.5">Vendor</th>
                  <th className="px-3 py-3.5">Order Date</th>
                  <th className="px-3 py-3.5">Expected Delivery</th>
                  <th className="px-3 py-3.5">Status</th>
                  <th className="px-3 py-3.5">Items / Fulfillment</th>
                  <th className="px-3 py-3.5 text-right">Total Amount</th>
                  <th className="py-3.5 pl-3 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white text-gray-700">
                {filteredPOs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-gray-500">
                      No purchase orders found matching the filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredPOs.map((po) => {
                    const totalOrdered = po.items.reduce((acc, it) => acc + (Number(it.quantity) || 0), 0);
                    const totalReceived = po.items.reduce((acc, it) => acc + (Number(it.receivedQuantity) || 0), 0);
                    const percentReceived = totalOrdered > 0 ? Math.min(100, Math.round((totalReceived / totalOrdered) * 100)) : 0;

                    return (
                      <tr key={po.id} className="hover:bg-gray-50 transition-colors">
                        <td className="py-3.5 pl-4 pr-3 font-semibold text-purple-700">
                          <button
                            onClick={() => openPoDrawer(po.id)}
                            className="hover:underline flex items-center gap-1.5"
                          >
                            <FileText className="h-4 w-4 text-purple-500" />
                            {po.orderNumber}
                          </button>
                          {po.supplierReference && (
                            <div className="text-xs font-normal text-gray-400">Ref: {po.supplierReference}</div>
                          )}
                        </td>
                        <td className="px-3 py-3.5 font-medium text-gray-900">{po.vendor?.name}</td>
                        <td className="px-3 py-3.5 text-gray-600">
                          {new Date(po.orderDate).toLocaleDateString()}
                        </td>
                        <td className="px-3 py-3.5 text-gray-600">
                          {po.expectedDeliveryDate
                            ? new Date(po.expectedDeliveryDate).toLocaleDateString()
                            : "—"}
                        </td>
                        <td className="px-3 py-3.5">{renderPoStatusBadge(po.status)}</td>
                        <td className="px-3 py-3.5">
                          <div className="w-36">
                            <div className="flex justify-between text-xs text-gray-500 mb-1">
                              <span>
                                {totalReceived} / {totalOrdered} units
                              </span>
                              <span>{percentReceived}%</span>
                            </div>
                            <div className="h-1.5 w-full bg-gray-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full ${
                                  percentReceived === 100
                                    ? "bg-green-500"
                                    : percentReceived > 0
                                    ? "bg-amber-500"
                                    : "bg-gray-300"
                                }`}
                                style={{ width: `${percentReceived}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-right font-medium text-gray-900">
                          {Number(po.total).toFixed(2)} {po.currency}
                        </td>
                        <td className="py-3.5 pl-3 pr-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => openPoDrawer(po.id)}
                              className="p-1.5 text-gray-500 hover:text-purple-600 rounded hover:bg-gray-100"
                              title="View Order Details"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            <a
                              href={`/api/purchase-orders/pdf?id=${po.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 text-gray-500 hover:text-purple-600 rounded hover:bg-gray-100"
                              title="Download PDF"
                            >
                              <Download className="h-4 w-4" />
                            </a>
                            {(po.status === "Issued" || po.status === "Partially Received") && (
                              <button
                                onClick={() => openReceiveGoodsModal(po.id)}
                                className="p-1.5 text-purple-600 hover:text-purple-800 rounded hover:bg-purple-50"
                                title="Receive Goods"
                              >
                                <Truck className="h-4 w-4" />
                              </button>
                            )}
                            {po.status === "Draft" && (
                              <button
                                onClick={() => handleIssuePo(po.id)}
                                className="px-2 py-1 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                              >
                                Issue
                              </button>
                            )}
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
      ) : (
        /* Goods Receiving Notes Table */
        <Card className="overflow-hidden border border-gray-200">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-left text-sm">
              <thead className="bg-gray-50 text-gray-500 font-medium">
                <tr>
                  <th className="py-3.5 pl-4 pr-3">GRN Number</th>
                  <th className="px-3 py-3.5">Receipt Date</th>
                  <th className="px-3 py-3.5">Purchase Order</th>
                  <th className="px-3 py-3.5">Vendor</th>
                  <th className="px-3 py-3.5">Warehouse</th>
                  <th className="px-3 py-3.5">Delivery Ref</th>
                  <th className="px-3 py-3.5">Status</th>
                  <th className="px-3 py-3.5">Items Received</th>
                  <th className="py-3.5 pl-3 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white text-gray-700">
                {filteredGRNs.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-gray-500">
                      No Goods Receiving Notes recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredGRNs.map((grn) => {
                    const totalQty = grn.items.reduce((acc, it) => acc + (Number(it.quantityReceived) || 0), 0);
                    return (
                      <tr key={grn.id} className="hover:bg-gray-50 transition-colors">
                        <td className="py-3.5 pl-4 pr-3 font-semibold text-purple-700">
                          <button
                            onClick={() => openGrnDrawer(grn.id)}
                            className="hover:underline flex items-center gap-1.5"
                          >
                            <ClipboardList className="h-4 w-4 text-purple-500" />
                            {grn.grnNumber}
                          </button>
                        </td>
                        <td className="px-3 py-3.5 text-gray-600">
                          {new Date(grn.receiptDate).toLocaleDateString()}
                        </td>
                        <td className="px-3 py-3.5 font-medium text-gray-900">
                          <button
                            onClick={() => openPoDrawer(grn.purchaseOrderId)}
                            className="hover:underline text-purple-600"
                          >
                            {grn.purchaseOrder?.orderNumber}
                          </button>
                        </td>
                        <td className="px-3 py-3.5 text-gray-900">{grn.vendor?.name}</td>
                        <td className="px-3 py-3.5 text-gray-700 font-medium">
                          {(grn as any).warehouse?.name || "Default Warehouse"}
                        </td>
                        <td className="px-3 py-3.5 text-gray-600">{grn.deliveryReference || "—"}</td>
                        <td className="px-3 py-3.5">
                          {grn.status === "Confirmed" ? (
                            <Badge className="bg-green-100 text-green-800 border-green-200">Confirmed</Badge>
                          ) : (
                            <Badge className="bg-red-100 text-red-800 border-red-200">Cancelled</Badge>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-gray-900 font-medium">
                          {totalQty} units ({grn.items.length} items)
                        </td>
                        <td className="py-3.5 pl-3 pr-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => openGrnDrawer(grn.id)}
                              className="p-1.5 text-gray-500 hover:text-purple-600 rounded hover:bg-gray-100"
                              title="View GRN Details"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            {grn.status === "Confirmed" && (
                              <button
                                onClick={() => handleReverseGrn(grn.id)}
                                className="p-1.5 text-red-500 hover:text-red-700 rounded hover:bg-red-50"
                                title="Reverse Goods Receipt"
                              >
                                <RotateCcw className="h-4 w-4" />
                              </button>
                            )}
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
      )}

      {/* CREATE PURCHASE ORDER MODAL */}
      {isCreatePoOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-4xl rounded-xl bg-white shadow-xl overflow-hidden my-8">
            <div className="flex items-center justify-between border-b px-6 py-4 bg-gray-50">
              <h2 className="text-lg font-bold text-gray-900">Create Purchase Order</h2>
              <button
                onClick={() => setIsCreatePoOpen(false)}
                className="text-gray-400 hover:text-gray-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
              {/* Header Inputs */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold uppercase text-gray-500">
                      Vendor / Supplier <span className="text-red-500">*</span>
                    </label>
                    {vendors.length > 0 && (
                      <span className="text-[11px] text-gray-400">
                        {vendors.length} supplier{vendors.length > 1 ? "s" : ""}
                      </span>
                    )}
                  </div>
                  <select
                    value={formData.vendorId}
                    onChange={(e) => {
                      const newVendorId = e.target.value;
                      const v = vendors.find((x) => x.id === newVendorId);
                      const vendorCurrency = v?.currency || businessCurrency || "MAD";

                      if (isCurrencyManuallySet && formData.currency !== vendorCurrency) {
                        const confirmSwitch = window.confirm(
                          `Vendor "${v?.name}" defaults to ${vendorCurrency}. Do you want to switch the Purchase Order currency to ${vendorCurrency}? Click OK to switch to ${vendorCurrency}, or Cancel to keep your custom currency (${formData.currency}).`
                        );
                        if (confirmSwitch) {
                          setIsCurrencyManuallySet(false);
                          setFormData({
                            ...formData,
                            vendorId: newVendorId,
                            currency: vendorCurrency,
                          });
                        } else {
                          setFormData({
                            ...formData,
                            vendorId: newVendorId,
                          });
                        }
                      } else {
                        setFormData({
                          ...formData,
                          vendorId: newVendorId,
                          currency: vendorCurrency,
                        });
                      }
                    }}
                    className={`w-full rounded-md border p-2 text-sm focus:border-purple-500 focus:outline-none ${
                      !formData.vendorId && vendors.length > 0 ? "border-amber-300 bg-amber-50/20" : "border-gray-300"
                    }`}
                  >
                    {vendors.length === 0 ? (
                      <option value="">No suppliers found (add in Vendors)</option>
                    ) : (
                      <>
                        <option value="">-- Select Vendor / Supplier --</option>
                        {vendors.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} ({v.currency || "MAD"})
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                  {vendors.length === 0 && !loading && (
                    <p className="mt-1 text-xs text-amber-600">
                      No suppliers found. Create a supplier in{" "}
                      <Link href="/vendors" className="underline font-medium hover:text-amber-800">
                        Vendors Directory
                      </Link>.
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold uppercase text-gray-500">
                      PO Currency <span className="text-red-500">*</span>
                    </label>
                    {isCurrencyManuallySet && (
                      <span className="text-[10px] text-purple-600 font-semibold bg-purple-50 px-1 rounded border border-purple-200">
                        Overridden
                      </span>
                    )}
                  </div>
                  <select
                    value={formData.currency}
                    onChange={(e) => {
                      const newCurr = e.target.value;
                      setIsCurrencyManuallySet(true);
                      setFormData({ ...formData, currency: newCurr });
                    }}
                    className="w-full rounded-md border border-gray-300 p-2 text-sm font-semibold text-gray-900 focus:border-purple-500 focus:outline-none bg-white"
                  >
                    {!["MAD", "USD", "EUR", "GBP", "CAD", "AUD", "INR", "AED", "SAR", "CHF", "JPY"].includes(formData.currency) && (
                      <option value={formData.currency}>{formData.currency}</option>
                    )}
                    <option value="MAD">MAD — Moroccan Dirham</option>
                    <option value="USD">USD — US Dollar ($)</option>
                    <option value="EUR">EUR — Euro (€)</option>
                    <option value="GBP">GBP — British Pound (£)</option>
                    <option value="CAD">CAD — Canadian Dollar ($)</option>
                    <option value="AUD">AUD — Australian Dollar ($)</option>
                    <option value="INR">INR — Indian Rupee (₹)</option>
                    <option value="AED">AED — UAE Dirham</option>
                    <option value="SAR">SAR — Saudi Riyal</option>
                    <option value="CHF">CHF — Swiss Franc</option>
                    <option value="JPY">JPY — Japanese Yen (¥)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                    PO Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={formData.orderNumber}
                    onChange={(e) => setFormData({ ...formData, orderNumber: e.target.value })}
                    className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-purple-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                    Supplier Ref / Quote #
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. VEN-QUOTE-902"
                    value={formData.supplierReference}
                    onChange={(e) => setFormData({ ...formData, supplierReference: e.target.value })}
                    className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-purple-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                    Order Date <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={formData.orderDate}
                    onChange={(e) => setFormData({ ...formData, orderDate: e.target.value })}
                    className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-purple-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                    Expected Delivery Date
                  </label>
                  <input
                    type="date"
                    value={formData.expectedDeliveryDate}
                    onChange={(e) => setFormData({ ...formData, expectedDeliveryDate: e.target.value })}
                    className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-purple-500 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                    Delivery Address
                  </label>
                  <input
                    type="text"
                    placeholder="Warehouse or Office address"
                    value={formData.deliveryAddress}
                    onChange={(e) => setFormData({ ...formData, deliveryAddress: e.target.value })}
                    className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-purple-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Line Items Table */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-semibold uppercase text-gray-700">Line Items</h3>
                  <Button
                    onClick={addItemRow}
                    variant="outline"
                    size="sm"
                    className="flex items-center gap-1 text-purple-600 border-purple-200 hover:bg-purple-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Item
                  </Button>
                </div>

                <div className="border border-gray-200 rounded-lg overflow-hidden">
                  <table className="min-w-full divide-y divide-gray-200 text-left text-xs">
                    <thead className="bg-gray-50 text-gray-600 font-semibold">
                      <tr>
                        <th className="p-2.5 w-1/4">Catalog Product / Description</th>
                        <th className="p-2.5 w-20">Qty</th>
                        <th className="p-2.5 w-24">Unit</th>
                        <th className="p-2.5 w-32">Cost ({formData.currency})</th>
                        <th className="p-2.5 w-20">Tax %</th>
                        <th className="p-2.5 w-20">Disc %</th>
                        <th className="p-2.5 text-right w-24">Total ({formData.currency})</th>
                        <th className="p-2.5 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white">
                      {formData.items.map((item, idx) => {
                        const lineGross = (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);
                        const lineDisc = (lineGross * (Number(item.discount) || 0)) / 100;
                        const lineNet = Math.max(0, lineGross - lineDisc);
                        const lineTax = (lineNet * (Number(item.taxRate) || 0)) / 100;
                        const lineTotal = lineNet + lineTax;

                        return (
                          <tr key={idx} className="hover:bg-gray-50">
                            <td className="p-2 space-y-1 align-top">
                              <select
                                value={item.productId || ""}
                                onChange={(e) => handleItemChange(idx, "productId", e.target.value)}
                                className="w-full rounded border border-gray-200 p-1.5 text-xs focus:border-purple-500 focus:outline-none"
                              >
                                <option value="">-- Custom Non-Catalog Item --</option>
                                {products.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({p.sku ? p.sku : "No SKU"} • Cost: {Number(p.purchaseCost || 0).toFixed(2)} {businessCurrency})
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                placeholder="Item description"
                                value={item.description}
                                onChange={(e) => handleItemChange(idx, "description", e.target.value)}
                                className="w-full rounded border border-gray-200 p-1.5 text-xs focus:border-purple-500 focus:outline-none"
                              />
                              {item.productId && (
                                <div className="space-y-0.5">
                                  <div className="text-[10px] text-purple-600 font-medium flex items-center gap-1">
                                    <Package className="h-3 w-3 shrink-0" />
                                    <span>Catalog: {products.find(p => p.id === item.productId)?.sku || "Linked"}</span>
                                  </div>
                                  {formData.currency !== businessCurrency && (
                                    <div className="text-[10px] text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                      ⚠️ Catalog cost: {products.find(p => p.id === item.productId)?.purchaseCost || 0} {businessCurrency}. Enter cost in {formData.currency}.
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="p-2 align-top">
                              <input
                                type="number"
                                min={isCountBasedUnit(item.unit) ? 1 : 0.001}
                                step={isCountBasedUnit(item.unit) ? 1 : 0.01}
                                value={item.quantity}
                                onChange={(e) => handleItemChange(idx, "quantity", e.target.value)}
                                className="w-full rounded border border-gray-200 p-1.5 text-xs focus:border-purple-500 focus:outline-none"
                              />
                              {!validateQuantityForUnit(Number(item.quantity), item.unit).valid && (
                                <span className="text-[10px] text-red-500 block mt-0.5">
                                  {isCountBasedUnit(item.unit) ? "Whole number only" : "Invalid quantity"}
                                </span>
                              )}
                            </td>
                            <td className="p-2 align-top">
                              <input
                                type="text"
                                placeholder="Pcs, Kg, Box"
                                value={item.unit}
                                onChange={(e) => handleItemChange(idx, "unit", e.target.value)}
                                className="w-full rounded border border-gray-200 p-1.5 text-xs focus:border-purple-500 focus:outline-none"
                              />
                            </td>
                            <td className="p-2 align-top">
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={item.unitPrice}
                                onChange={(e) => handleItemChange(idx, "unitPrice", e.target.value)}
                                className={`w-full rounded border p-1.5 text-xs focus:border-purple-500 focus:outline-none ${
                                  item.productId && formData.currency !== businessCurrency && (Number(item.unitPrice) <= 0 || isNaN(Number(item.unitPrice)))
                                    ? "border-amber-400 bg-amber-50/50"
                                    : "border-gray-200"
                                }`}
                              />
                              {item.productId && formData.currency !== businessCurrency && (Number(item.unitPrice) <= 0 || isNaN(Number(item.unitPrice))) && (
                                <span className="text-[10px] text-amber-700 font-medium block mt-0.5">Required in {formData.currency}</span>
                              )}
                            </td>
                            <td className="p-2">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={item.taxRate}
                                onChange={(e) => handleItemChange(idx, "taxRate", e.target.value)}
                                className="w-full rounded border border-gray-200 p-1 text-xs focus:border-purple-500 focus:outline-none"
                              />
                            </td>
                            <td className="p-2">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={item.discount}
                                onChange={(e) => handleItemChange(idx, "discount", e.target.value)}
                                className="w-full rounded border border-gray-200 p-1 text-xs focus:border-purple-500 focus:outline-none"
                              />
                            </td>
                            <td className="p-2 text-right font-medium text-gray-900">
                              {lineTotal.toFixed(2)}
                            </td>
                            <td className="p-2 text-center">
                              {formData.items.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => removeItemRow(idx)}
                                  className="text-gray-400 hover:text-red-500"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Document Discount & Totals */}
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 pt-2">
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                      Notes & Instructions for Supplier
                    </label>
                    <textarea
                      rows={2}
                      value={formData.notes}
                      onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                      className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-purple-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                      Terms & Conditions
                    </label>
                    <textarea
                      rows={2}
                      value={formData.terms}
                      onChange={(e) => setFormData({ ...formData, terms: e.target.value })}
                      className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-purple-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="rounded-lg bg-gray-50 p-4 border border-gray-200 space-y-2 text-sm">
                  <div className="flex justify-between text-gray-600">
                    <span>Subtotal:</span>
                    <span>{formSubtotal.toFixed(2)} {formData.currency}</span>
                  </div>
                  {formLineDiscounts > 0 && (
                    <div className="flex justify-between text-gray-600">
                      <span>Line Discounts:</span>
                      <span>-{formLineDiscounts.toFixed(2)} {formData.currency}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-gray-600 pt-1">
                    <span className="flex items-center gap-2">
                      Order Discount:
                      <select
                        value={formData.discountType}
                        onChange={(e) =>
                          setFormData({ ...formData, discountType: e.target.value as any })
                        }
                        className="rounded border border-gray-300 p-1 text-xs"
                      >
                        <option value="PERCENT">%</option>
                        <option value="FLAT">Flat</option>
                      </select>
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={formData.discountValue}
                      onChange={(e) =>
                        setFormData({ ...formData, discountValue: Number(e.target.value) || 0 })
                      }
                      className="w-24 rounded border border-gray-300 p-1 text-right text-xs"
                    />
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>Tax Total:</span>
                    <span>+{formTaxTotal.toFixed(2)} {formData.currency}</span>
                  </div>
                  <div className="flex justify-between font-bold text-gray-900 border-t border-gray-200 pt-2 text-base">
                    <span>Grand Total:</span>
                    <span>{formGrandTotal.toFixed(2)} {formData.currency}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t px-6 py-4 bg-gray-50">
              <Button
                variant="outline"
                onClick={() => setIsCreatePoOpen(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button
                variant="outline"
                onClick={() => handleSubmitPO("Draft")}
                disabled={submitting}
                className="border-gray-300 text-gray-700"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save as Draft"}
              </Button>
              <Button
                onClick={() => handleSubmitPO("Issued")}
                disabled={submitting}
                className="bg-purple-600 hover:bg-purple-700 text-white"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save & Issue to Supplier"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* RECEIVE GOODS (GRN) MODAL */}
      {isReceiveGoodsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-xl bg-white shadow-xl overflow-hidden my-8">
            <div className="flex items-center justify-between border-b px-6 py-4 bg-gray-50">
              <div>
                <h2 className="text-lg font-bold text-gray-900">Goods Receiving Note (GRN)</h2>
                <p className="text-xs text-gray-500">
                  Record actual physical quantities received into inventory from Purchase Order.
                </p>
              </div>
              <button
                onClick={() => setIsReceiveGoodsOpen(false)}
                className="text-gray-400 hover:text-gray-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {receiveLoading ? (
              <div className="p-12 flex justify-center items-center">
                <Loader2 className="h-8 w-8 animate-spin text-purple-600" />
              </div>
            ) : (
              <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
                {/* PO Header info */}
                <div className="rounded-lg bg-purple-50/50 p-4 border border-purple-100 grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                  <div>
                    <span className="text-xs text-gray-500 block">Purchase Order</span>
                    <span className="font-semibold text-purple-900">
                      {receivingEligibility?.purchaseOrder?.orderNumber}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-gray-500 block">Vendor / Supplier</span>
                    <span className="font-semibold text-gray-900">
                      {receivingEligibility?.purchaseOrder?.vendor?.name}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-gray-500 block">Remaining Balance</span>
                    <span className="font-semibold text-amber-700">
                      {receivingEligibility?.totalRemaining} units receivable
                    </span>
                  </div>
                </div>

                {/* GRN Inputs */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                      GRN Number <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={grnFormData.grnNumber}
                      onChange={(e) => setGrnFormData({ ...grnFormData, grnNumber: e.target.value })}
                      className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-purple-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                      Destination Warehouse <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={grnFormData.warehouseId}
                      onChange={(e) => setGrnFormData({ ...grnFormData, warehouseId: e.target.value })}
                      className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-purple-500 focus:outline-none"
                    >
                      {warehouses
                        .filter((w) => w.status === "Active")
                        .map((wh) => (
                          <option key={wh.id} value={wh.id}>
                            {wh.name} {wh.isDefault ? "(Default)" : ""}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                      Receipt Date <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      value={grnFormData.receiptDate}
                      onChange={(e) => setGrnFormData({ ...grnFormData, receiptDate: e.target.value })}
                      className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-purple-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                      Delivery Ref / Waybill #
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. BL-84920"
                      value={grnFormData.deliveryReference}
                      onChange={(e) =>
                        setGrnFormData({ ...grnFormData, deliveryReference: e.target.value })
                      }
                      className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-purple-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Receiving Items Table */}
                <div>
                  <h3 className="text-xs font-semibold uppercase text-gray-500 mb-2">
                    Items & Quantities Received
                  </h3>
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="min-w-full divide-y divide-gray-200 text-left text-xs">
                      <thead className="bg-gray-50 text-gray-600 font-semibold">
                        <tr>
                          <th className="p-2.5">Item Description</th>
                          <th className="p-2.5 w-16">Ordered</th>
                          <th className="p-2.5 w-16">Received</th>
                          <th className="p-2.5 w-16">Remaining</th>
                          <th className="p-2.5 w-24">Qty to Receive</th>
                          <th className="p-2.5 w-28">Condition</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 bg-white">
                        {grnFormData.items.map((item, idx) => (
                          <tr key={item.purchaseOrderItemId} className="hover:bg-gray-50">
                            <td className="p-2.5">
                              <span className="font-medium text-gray-900 block">{item.description}</span>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="text-gray-400 text-[11px]">Unit: {item.unit}</span>
                                {item.trackingMode && item.trackingMode !== "NONE" && (
                                  <span className={`text-[10px] px-1.5 py-0.2 rounded font-semibold border ${
                                    item.trackingMode === "SERIAL"
                                      ? "bg-purple-50 text-purple-700 border-purple-200"
                                      : "bg-blue-50 text-blue-700 border-blue-200"
                                  }`}>
                                    {item.trackingMode} Tracked
                                  </span>
                                )}
                              </div>
                              {/* Tracked details inputs if quantityToReceive > 0 */}
                              {item.quantityToReceive > 0 && item.trackingMode === "BATCH" && (
                                <div className="mt-2 p-2 bg-blue-50/70 border border-blue-200 rounded text-xs space-y-1.5">
                                  <div className="grid grid-cols-2 gap-2">
                                    <div>
                                      <label className="block text-[10px] font-semibold text-blue-900 uppercase">
                                        Lot / Batch # *
                                      </label>
                                      <input
                                        type="text"
                                        placeholder="e.g. LOT-2026-A1"
                                        value={item.lotNumber || ""}
                                        onChange={(e) => {
                                          const updated = [...grnFormData.items];
                                          updated[idx] = { ...updated[idx], lotNumber: e.target.value };
                                          setGrnFormData({ ...grnFormData, items: updated });
                                        }}
                                        className="w-full bg-white rounded border border-blue-300 p-1 text-xs focus:outline-none"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[10px] font-semibold text-blue-900 uppercase">
                                        Expiry Date
                                      </label>
                                      <input
                                        type="date"
                                        value={item.expirationDate || ""}
                                        onChange={(e) => {
                                          const updated = [...grnFormData.items];
                                          updated[idx] = { ...updated[idx], expirationDate: e.target.value };
                                          setGrnFormData({ ...grnFormData, items: updated });
                                        }}
                                        className="w-full bg-white rounded border border-blue-300 p-1 text-xs focus:outline-none"
                                      />
                                    </div>
                                  </div>
                                </div>
                              )}
                              {item.quantityToReceive > 0 && item.trackingMode === "SERIAL" && (
                                <div className="mt-2 p-2 bg-purple-50/70 border border-purple-200 rounded text-xs space-y-1">
                                  <label className="block text-[10px] font-semibold text-purple-900 uppercase">
                                    Serial Numbers ({item.quantityToReceive} required, 1 per line or comma-separated) *
                                  </label>
                                  <textarea
                                    rows={2}
                                    placeholder="e.g. SN-001, SN-002, SN-003"
                                    value={item.serialsText || ""}
                                    onChange={(e) => {
                                      const updated = [...grnFormData.items];
                                      updated[idx] = { ...updated[idx], serialsText: e.target.value };
                                      setGrnFormData({ ...grnFormData, items: updated });
                                    }}
                                    className="w-full bg-white rounded border border-purple-300 p-1 text-xs focus:outline-none font-mono"
                                  />
                                </div>
                              )}
                            </td>
                            <td className="p-2.5 text-gray-600">{item.quantityOrdered}</td>
                            <td className="p-2.5 text-gray-600">{item.receivedQuantity}</td>
                            <td className="p-2.5 font-semibold text-amber-700">{item.quantityRemaining}</td>
                            <td className="p-2.5">
                              <input
                                type="number"
                                min={0}
                                max={item.quantityRemaining}
                                step={isCountBasedUnit(item.unit) ? 1 : 0.01}
                                value={item.quantityToReceive}
                                onChange={(e) => {
                                  const updated = [...grnFormData.items];
                                  updated[idx] = {
                                    ...updated[idx],
                                    quantityToReceive: Number(e.target.value) || 0,
                                  };
                                  setGrnFormData({ ...grnFormData, items: updated });
                                }}
                                className="w-full rounded border border-gray-300 p-1 text-xs focus:border-purple-500 focus:outline-none"
                              />
                            </td>
                            <td className="p-2.5">
                              <select
                                value={item.condition}
                                onChange={(e) => {
                                  const updated = [...grnFormData.items];
                                  updated[idx] = {
                                    ...updated[idx],
                                    condition: e.target.value as any,
                                  };
                                  setGrnFormData({ ...grnFormData, items: updated });
                                }}
                                className="w-full rounded border border-gray-300 p-1 text-xs focus:border-purple-500 focus:outline-none"
                              >
                                <option value="Good">Good</option>
                                <option value="Damaged">Damaged</option>
                                <option value="Defective">Defective</option>
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                    Receiving Notes
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Condition notes, package integrity, delivery driver details..."
                    value={grnFormData.notes}
                    onChange={(e) => setGrnFormData({ ...grnFormData, notes: e.target.value })}
                    className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-purple-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 border-t px-6 py-4 bg-gray-50">
              <Button
                variant="outline"
                onClick={() => setIsReceiveGoodsOpen(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button
                onClick={handleSubmitGRN}
                disabled={submitting || receiveLoading}
                className="bg-purple-600 hover:bg-purple-700 text-white flex items-center gap-2"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    Confirm Goods Receipt & Update Stock
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* PURCHASE ORDER QUICK VIEW DRAWER */}
      {selectedPoForDrawer && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-black/40 flex justify-end">
          <div className="w-full max-w-2xl bg-white shadow-2xl h-full flex flex-col">
            <div className="flex items-center justify-between border-b px-6 py-4 bg-gray-50">
              <div className="flex items-center gap-3">
                <FileText className="h-5 w-5 text-purple-600" />
                <div>
                  <h2 className="text-lg font-bold text-gray-900">
                    Purchase Order {selectedPoForDrawer.orderNumber}
                  </h2>
                  <p className="text-xs text-gray-500">
                    Ordered on {new Date(selectedPoForDrawer.orderDate).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="neutral" className="border-gray-300 font-mono text-xs">
                  {selectedPoForDrawer.currency}
                </Badge>
                {renderPoStatusBadge(selectedPoForDrawer.status)}
                <button
                  onClick={() => setSelectedPoForDrawer(null)}
                  className="text-gray-400 hover:text-gray-500 p-1"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6 text-sm">
              {/* Vendor & Delivery Box */}
              <div className="grid grid-cols-2 gap-4 rounded-lg bg-gray-50 p-4 border border-gray-200">
                <div>
                  <span className="text-xs font-semibold uppercase text-gray-500 block mb-1">
                    Vendor Details
                  </span>
                  <p className="font-semibold text-gray-900">{selectedPoForDrawer.vendor?.name}</p>
                  {selectedPoForDrawer.vendor?.email && (
                    <p className="text-gray-600 text-xs">{selectedPoForDrawer.vendor.email}</p>
                  )}
                  {selectedPoForDrawer.vendor?.phone && (
                    <p className="text-gray-600 text-xs">{selectedPoForDrawer.vendor.phone}</p>
                  )}
                  {selectedPoForDrawer.vendor?.address && (
                    <p className="text-gray-600 text-xs mt-1">{selectedPoForDrawer.vendor.address}</p>
                  )}
                </div>

                <div>
                  <span className="text-xs font-semibold uppercase text-gray-500 block mb-1">
                    Order Details
                  </span>
                  <p className="text-xs text-gray-700">
                    <span className="font-medium">Transaction Currency:</span>{" "}
                    <span className="font-bold text-purple-700">{selectedPoForDrawer.currency}</span>
                  </p>
                  {selectedPoForDrawer.supplierReference && (
                    <p className="text-xs text-gray-700 mt-1">
                      <span className="font-medium">Supplier Ref:</span> {selectedPoForDrawer.supplierReference}
                    </p>
                  )}
                  <p className="text-xs text-gray-700 mt-1">
                    <span className="font-medium">Expected Delivery:</span>{" "}
                    {selectedPoForDrawer.expectedDeliveryDate
                      ? new Date(selectedPoForDrawer.expectedDeliveryDate).toLocaleDateString()
                      : "Not specified"}
                  </p>
                  {selectedPoForDrawer.deliveryAddress && (
                    <p className="text-xs text-gray-700 mt-1">
                      <span className="font-medium">Delivery Address:</span> {selectedPoForDrawer.deliveryAddress}
                    </p>
                  )}
                </div>
              </div>

              {/* Items Breakdown */}
              <div>
                <h3 className="text-xs font-semibold uppercase text-gray-500 mb-2">Order Line Items</h3>
                <div className="border border-gray-200 rounded-lg overflow-hidden">
                  <table className="min-w-full divide-y divide-gray-200 text-xs text-left">
                    <thead className="bg-gray-50 text-gray-600 font-semibold">
                      <tr>
                        <th className="p-2.5">Item</th>
                        <th className="p-2.5 text-center">Unit</th>
                        <th className="p-2.5 text-right">Price ({selectedPoForDrawer.currency})</th>
                        <th className="p-2.5 text-center">Ordered</th>
                        <th className="p-2.5 text-center">Received</th>
                        <th className="p-2.5 text-right">Total ({selectedPoForDrawer.currency})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white">
                      {selectedPoForDrawer.items.map((it) => (
                        <tr key={it.id || it.description} className="hover:bg-gray-50">
                          <td className="p-2.5">
                            <span className="font-medium text-gray-900 block">{it.description}</span>
                            {it.product && (
                              <span className="text-[11px] text-gray-400">SKU: {it.product.sku || "N/A"}</span>
                            )}
                          </td>
                          <td className="p-2.5 text-center text-gray-600">{it.unit}</td>
                          <td className="p-2.5 text-right text-gray-600">{Number(it.unitPrice).toFixed(2)}</td>
                          <td className="p-2.5 text-center font-medium text-gray-900">{it.quantity}</td>
                          <td className="p-2.5 text-center font-semibold text-green-700">
                            {it.receivedQuantity || 0}
                          </td>
                          <td className="p-2.5 text-right font-medium text-gray-900">
                            {Number(it.amount).toFixed(2)} {selectedPoForDrawer.currency}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Totals Summary */}
              <div className="flex justify-end">
                <div className="w-64 space-y-1.5 text-xs">
                  <div className="flex justify-between text-gray-600">
                    <span>Subtotal:</span>
                    <span>{Number(selectedPoForDrawer.subtotal).toFixed(2)} {selectedPoForDrawer.currency}</span>
                  </div>
                  {Number(selectedPoForDrawer.discountTotal) > 0 && (
                    <div className="flex justify-between text-gray-600">
                      <span>Total Discounts:</span>
                      <span>-{Number(selectedPoForDrawer.discountTotal).toFixed(2)} {selectedPoForDrawer.currency}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-gray-600">
                    <span>Tax Total:</span>
                    <span>+{Number(selectedPoForDrawer.taxTotal).toFixed(2)} {selectedPoForDrawer.currency}</span>
                  </div>
                  <div className="flex justify-between font-bold text-gray-900 border-t pt-1.5 text-sm">
                    <span>Grand Total:</span>
                    <span>{Number(selectedPoForDrawer.total).toFixed(2)} {selectedPoForDrawer.currency}</span>
                  </div>
                </div>
              </div>

              {/* Linked Goods Receiving Notes */}
              <div>
                <h3 className="text-xs font-semibold uppercase text-gray-500 mb-2">
                  Linked Goods Receiving Notes ({selectedPoForDrawer.goodsReceivingNotes?.length || 0})
                </h3>
                {selectedPoForDrawer.goodsReceivingNotes && selectedPoForDrawer.goodsReceivingNotes.length > 0 ? (
                  <div className="border border-gray-200 rounded-lg overflow-hidden divide-y divide-gray-100">
                    {selectedPoForDrawer.goodsReceivingNotes.map((g: any) => (
                      <div
                        key={g.id}
                        className="p-3 bg-white flex items-center justify-between hover:bg-gray-50"
                      >
                        <div>
                          <button
                            onClick={() => openGrnDrawer(g.id)}
                            className="font-medium text-purple-600 hover:underline flex items-center gap-1.5"
                          >
                            <ClipboardList className="h-3.5 w-3.5" />
                            {g.grnNumber}
                          </button>
                          <span className="text-xs text-gray-400 block mt-0.5">
                            Received {new Date(g.receiptDate).toLocaleDateString()}
                            {g.deliveryReference && ` • Ref: ${g.deliveryReference}`}
                          </span>
                        </div>
                        <Badge
                          className={
                            g.status === "Confirmed"
                              ? "bg-green-100 text-green-800 border-green-200"
                              : "bg-red-100 text-red-800 border-red-200"
                          }
                        >
                          {g.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 italic">No goods received against this purchase order yet.</p>
                )}
              </div>

              {/* Linked Expenses / Supplier Bills */}
              <div>
                <h3 className="text-xs font-semibold uppercase text-gray-500 mb-2">
                  Linked Supplier Bills / Expenses ({selectedPoForDrawer.expenses?.length || 0})
                </h3>
                {selectedPoForDrawer.expenses && selectedPoForDrawer.expenses.length > 0 ? (
                  <div className="border border-gray-200 rounded-lg overflow-hidden divide-y divide-gray-100">
                    {selectedPoForDrawer.expenses.map((exp: any) => (
                      <div
                        key={exp.id}
                        className="p-3 bg-white flex items-center justify-between hover:bg-gray-50"
                      >
                        <div>
                          <span className="font-medium text-gray-900 block">
                            {exp.expenseNumber || exp.reference || "Supplier Bill"}
                          </span>
                          <span className="text-xs text-gray-400">
                            {new Date(exp.expenseDate).toLocaleDateString()} • {exp.category}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="font-medium text-gray-900 block">
                            {Number(exp.totalAmount || exp.amount).toFixed(2)} {exp.currency}
                          </span>
                          <span className="text-xs text-gray-500">{exp.status}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 italic">No supplier bills linked to this purchase order.</p>
                )}
              </div>
            </div>

            {/* Drawer Actions Footer */}
            <div className="border-t px-6 py-4 bg-gray-50 flex items-center justify-between">
              <a
                href={`/api/purchase-orders/pdf?id=${selectedPoForDrawer.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-purple-700 hover:text-purple-900"
              >
                <Download className="h-4 w-4" />
                Download PDF
              </a>

              <div className="flex items-center gap-2">
                {selectedPoForDrawer.status === "Draft" && (
                  <Button
                    onClick={() => handleIssuePo(selectedPoForDrawer.id)}
                    className="bg-blue-600 hover:bg-blue-700 text-white text-xs"
                  >
                    Issue Order
                  </Button>
                )}

                {(selectedPoForDrawer.status === "Issued" ||
                  selectedPoForDrawer.status === "Partially Received") && (
                  <Button
                    onClick={() => {
                      setSelectedPoForDrawer(null);
                      openReceiveGoodsModal(selectedPoForDrawer.id);
                    }}
                    className="bg-purple-600 hover:bg-purple-700 text-white text-xs flex items-center gap-1.5"
                  >
                    <Truck className="h-3.5 w-3.5" />
                    Receive Goods
                  </Button>
                )}

                {selectedPoForDrawer.status !== "Cancelled" &&
                  selectedPoForDrawer.status !== "Fully Received" && (
                    <Button
                      variant="outline"
                      onClick={() => handleCancelPo(selectedPoForDrawer.id)}
                      className="border-red-200 text-red-700 hover:bg-red-50 text-xs"
                    >
                      Cancel Order
                    </Button>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GRN QUICK VIEW DRAWER */}
      {selectedGrnForDrawer && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-black/40 flex justify-end">
          <div className="w-full max-w-2xl bg-white shadow-2xl h-full flex flex-col">
            <div className="flex items-center justify-between border-b px-6 py-4 bg-gray-50">
              <div className="flex items-center gap-3">
                <ClipboardList className="h-5 w-5 text-purple-600" />
                <div>
                  <h2 className="text-lg font-bold text-gray-900">
                    Goods Receiving Note {selectedGrnForDrawer.grnNumber}
                  </h2>
                  <p className="text-xs text-gray-500">
                    Receipt Date: {new Date(selectedGrnForDrawer.receiptDate).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {selectedGrnForDrawer.status === "Confirmed" ? (
                  <Badge className="bg-green-100 text-green-800 border-green-200">Confirmed</Badge>
                ) : (
                  <Badge className="bg-red-100 text-red-800 border-red-200">Cancelled</Badge>
                )}
                <button
                  onClick={() => setSelectedGrnForDrawer(null)}
                  className="text-gray-400 hover:text-gray-500 p-1"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6 text-sm">
              {/* Reference Details */}
              <div className="grid grid-cols-3 gap-4 rounded-lg bg-gray-50 p-4 border border-gray-200 text-xs">
                <div>
                  <span className="font-semibold text-gray-500 block mb-1">Purchase Order</span>
                  <p className="font-semibold text-purple-700">
                    {selectedGrnForDrawer.purchaseOrder?.orderNumber}
                  </p>
                  <span className="text-gray-500">
                    Vendor: {selectedGrnForDrawer.vendor?.name}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-gray-500 block mb-1">Destination Warehouse</span>
                  <p className="font-semibold text-gray-900">
                    {(selectedGrnForDrawer as any).warehouse?.name || "Default Warehouse"}
                  </p>
                </div>
                <div>
                  <span className="font-semibold text-gray-500 block mb-1">Delivery Reference</span>
                  <p className="text-gray-900">{selectedGrnForDrawer.deliveryReference || "None recorded"}</p>
                </div>
              </div>

              {/* Items Received */}
              <div>
                <h3 className="text-xs font-semibold uppercase text-gray-500 mb-2">Items Received</h3>
                <div className="border border-gray-200 rounded-lg overflow-hidden">
                  <table className="min-w-full divide-y divide-gray-200 text-xs text-left">
                    <thead className="bg-gray-50 text-gray-600 font-semibold">
                      <tr>
                        <th className="p-2.5">Item Description</th>
                        <th className="p-2.5 text-center">Condition</th>
                        <th className="p-2.5 text-center">Unit</th>
                        <th className="p-2.5 text-right">Qty Received</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white">
                      {selectedGrnForDrawer.items.map((it) => (
                        <tr key={it.id} className="hover:bg-gray-50">
                          <td className="p-2.5">
                            <span className="font-medium text-gray-900 block">{it.description}</span>
                            {it.product && (
                              <span className="text-[11px] text-gray-400">SKU: {it.product.sku || "N/A"}</span>
                            )}
                          </td>
                          <td className="p-2.5 text-center">
                            <Badge
                              variant="neutral"
                              className={
                                it.condition === "Good"
                                  ? "border-green-300 text-green-700 bg-green-50"
                                  : "border-red-300 text-red-700 bg-red-50"
                              }
                            >
                              {it.condition}
                            </Badge>
                          </td>
                          <td className="p-2.5 text-center text-gray-600">{it.unit}</td>
                          <td className="p-2.5 text-right font-bold text-gray-900">
                            {it.quantityReceived}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Associated Stock Movements */}
              <div>
                <h3 className="text-xs font-semibold uppercase text-gray-500 mb-2">
                  Inventory Stock Movements ({grnStockMovements.length})
                </h3>
                {grnStockMovements.length > 0 ? (
                  <div className="border border-gray-200 rounded-lg overflow-hidden divide-y divide-gray-100">
                    {grnStockMovements.map((mov) => (
                      <div
                        key={mov.id}
                        className="p-3 bg-white flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-semibold text-gray-900 block">
                            {mov.product?.name || "Product"}
                          </span>
                          <span className="text-gray-400">
                            Ref: {mov.reference} • {mov.reason}
                          </span>
                        </div>
                        <div className="text-right">
                          <span
                            className={`font-bold block ${
                              mov.type === "IN" ? "text-green-600" : "text-red-600"
                            }`}
                          >
                            {mov.type === "IN" ? "+" : "-"}
                            {mov.quantity}
                          </span>
                          <span className="text-gray-400 text-[11px]">
                            {mov.previousStock} → {mov.newStock}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 italic">
                    No physical trackable inventory movements for these items (custom service items).
                  </p>
                )}
              </div>

              {selectedGrnForDrawer.notes && (
                <div className="rounded-lg bg-gray-50 p-3 border border-gray-200 text-xs">
                  <span className="font-semibold text-gray-500 block mb-1">Notes:</span>
                  <p className="text-gray-700 whitespace-pre-wrap">{selectedGrnForDrawer.notes}</p>
                </div>
              )}
            </div>

            <div className="border-t px-6 py-4 bg-gray-50 flex items-center justify-between">
              <Button
                variant="outline"
                onClick={() => setSelectedGrnForDrawer(null)}
              >
                Close
              </Button>

              {selectedGrnForDrawer.status === "Confirmed" && (
                <Button
                  onClick={() => handleReverseGrn(selectedGrnForDrawer.id)}
                  className="bg-red-600 hover:bg-red-700 text-white text-xs flex items-center gap-1.5"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reverse Goods Receipt
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
