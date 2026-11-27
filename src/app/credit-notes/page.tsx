"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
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
  RotateCcw,
  DollarSign,
  Package,
  Calendar,
  X,
  ArrowRight,
  ShieldAlert,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { isCountBasedUnit, validateQuantityForUnit } from "@/lib/invoice-utils";

interface CreditNoteItem {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  rate: number;
  taxRate: number;
  discount: number;
  amount: number;
}

interface CreditNote {
  id: string;
  creditNoteNumber: string;
  creditNoteDate: string;
  status: string;
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  total: number;
  refundedAmount: number;
  currency: string;
  reason: string | null;
  notes: string | null;
  client: { id: string; name: string; email?: string | null; phone?: string | null; city?: string | null; country?: string | null };
  invoice: { id: string; invoiceNumber: string; total: number; paidAmount: number; currency?: string };
  salesReturnId?: string | null;
  salesReturn?: { id: string; returnNumber: string; status: string; returnDate: string } | null;
  items: CreditNoteItem[];
  refunds?: Array<{ id: string; refundNumber: string; amount: number; refundDate: string; paymentMethod?: string; reference?: string | null; notes?: string | null }>;
}

interface SalesReturn {
  id: string;
  returnNumber: string;
  returnDate: string;
  status: string;
  reason: string | null;
  notes?: string | null;
  client: { id: string; name: string; email?: string | null; phone?: string | null; city?: string | null; country?: string | null };
  invoice: { id: string; invoiceNumber: string; total?: number; currency?: string };
  creditNotes?: Array<{ id: string; creditNoteNumber: string; total: number; status: string; currency: string }>;
  items: Array<{
    id: string;
    description: string;
    quantity: number;
    unit: string;
    rate?: number;
    condition: string;
    restockAction: string;
    restocked: boolean;
    product?: { id: string; name: string; sku?: string | null } | null;
  }>;
  stockMovements?: Array<{
    id: string;
    type: string;
    quantity: number;
    previousStock: number;
    newStock: number;
    reference: string;
    reason: string | null;
    createdAt: string;
  }>;
}

interface CustomerRefund {
  id: string;
  refundNumber: string;
  refundDate: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  reference: string | null;
  notes: string | null;
  client: { id: string; name: string; email?: string | null; phone?: string | null; city?: string | null; country?: string | null };
  creditNote: {
    id: string;
    creditNoteNumber: string;
    total?: number;
    refundedAmount?: number;
    currency?: string;
    status?: string;
    refunds?: Array<{ id: string; refundNumber: string; amount: number; refundDate: string; paymentMethod?: string; reference?: string | null }>;
  };
  invoice: { id: string; invoiceNumber: string; total?: number; paidAmount?: number; currency?: string } | null;
}

function CreditNotesContent() {
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<"creditNotes" | "salesReturns" | "refunds">("creditNotes");

  const [creditNotes, setCreditNotes] = useState<CreditNote[]>([]);
  const [salesReturns, setSalesReturns] = useState<SalesReturn[]>([]);
  const [refunds, setRefunds] = useState<CustomerRefund[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [eligibleReturnInvoices, setEligibleReturnInvoices] = useState<any[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [invoicesError, setInvoicesError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Modals
  const [showCreateCreditModal, setShowCreateCreditModal] = useState(false);
  const [showCreateReturnModal, setShowCreateReturnModal] = useState(false);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [selectedCreditNote, setSelectedCreditNote] = useState<CreditNote | null>(null);

  // Preview Drawer States (Credit Note, Sales Return & Customer Refund)
  const [viewCreditNote, setViewCreditNote] = useState<CreditNote | null>(null);
  const [viewSalesReturn, setViewSalesReturn] = useState<SalesReturn | null>(null);
  const [viewRefund, setViewRefund] = useState<CustomerRefund | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [businessProfile, setBusinessProfile] = useState<any>(null);

  // Escape key listener for closing drawers/modals
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setViewCreditNote(null);
        setViewSalesReturn(null);
        setViewRefund(null);
        setShowCreateCreditModal(false);
        setShowCreateReturnModal(false);
        setShowRefundModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Open Preview Handlers
  const handleOpenCreditPreview = async (cn: CreditNote) => {
    setViewCreditNote(cn);
    setPreviewLoading(true);
    try {
      const res = await fetch(`/api/credit-notes?id=${cn.id}`).then((r) => r.json());
      if (res.success && res.creditNote) {
        setViewCreditNote(res.creditNote);
      }
    } catch (err) {
      console.error("Failed to load credit note preview details:", err);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleOpenReturnPreview = async (sr: SalesReturn) => {
    setViewSalesReturn(sr);
    setPreviewLoading(true);
    try {
      const res = await fetch(`/api/sales-returns?id=${sr.id}`).then((r) => r.json());
      if (res.success && res.salesReturn) {
        setViewSalesReturn(res.salesReturn);
      }
    } catch (err) {
      console.error("Failed to load return preview details:", err);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleOpenRefundPreview = async (rf: CustomerRefund) => {
    setViewRefund(rf);
    setPreviewLoading(true);
    try {
      const res = await fetch(`/api/refunds?id=${rf.id}`).then((r) => r.json());
      if (res.success && res.refund) {
        setViewRefund(res.refund);
      }
    } catch (err) {
      console.error("Failed to load refund preview details:", err);
    } finally {
      setPreviewLoading(false);
    }
  };

  // New Credit Note Form State
  const [selectedInvoiceId, setSelectedInvoiceId] = useState("");
  const [invoiceCreditEligibility, setInvoiceCreditEligibility] = useState<any>(null);
  const [creditItems, setCreditItems] = useState<any[]>([]);
  const [creditReason, setCreditReason] = useState("");
  const [creditNotesText, setCreditNotesText] = useState("");
  const [submittingCredit, setSubmittingCredit] = useState(false);
  const [creditError, setCreditError] = useState<string | null>(null);

  // New Return Form State
  const [returnInvoiceId, setReturnInvoiceId] = useState("");
  const [returnWarehouseId, setReturnWarehouseId] = useState("");
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [returnEligibility, setReturnEligibility] = useState<any>(null);
  const [returnItems, setReturnItems] = useState<any[]>([]);
  const [returnReason, setReturnReason] = useState("");
  const [returnNotes, setReturnNotes] = useState("");
  const [returnCondition, setReturnCondition] = useState<"Resaleable" | "Damaged">("Resaleable");
  const [returnRestockAction, setReturnRestockAction] = useState<"RESTOCK" | "DISCARD">("RESTOCK");
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [returnError, setReturnError] = useState<string | null>(null);

  // New Refund Form State
  const [refundEligibility, setRefundEligibility] = useState<any>(null);
  const [refundAmount, setRefundAmount] = useState<number>(0);
  const [refundMethod, setRefundMethod] = useState("Bank Transfer");
  const [refundRef, setRefundRef] = useState("");
  const [refundNotes, setRefundNotes] = useState("");
  const [submittingRefund, setSubmittingRefund] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);

  // Fetch data
  const fetchData = async () => {
    setLoading(true);
    setInvoicesLoading(true);
    setInvoicesError(null);
    try {
      const [cnRes, srRes, rfRes, invRes, eligRes, bizRes, whRes] = await Promise.all([
        fetch("/api/credit-notes").then((r) => r.json()).catch(() => ({ success: false })),
        fetch("/api/sales-returns").then((r) => r.json()).catch(() => ({ success: false })),
        fetch("/api/refunds").then((r) => r.json()).catch(() => ({ success: false })),
        fetch("/api/invoices").then((r) => r.json()).catch((e) => ({ success: false, error: e.message })),
        fetch("/api/sales-returns?eligibleInvoices=true").then((r) => r.json()).catch(() => ({ success: false })),
        fetch("/api/business").then((r) => r.json()).catch(() => ({ success: false })),
        fetch("/api/warehouses").then((r) => r.json()).catch(() => ({ success: false })),
      ]);

      if (cnRes.success) setCreditNotes(cnRes.creditNotes || []);
      if (srRes.success) setSalesReturns(srRes.salesReturns || []);
      if (rfRes.success) setRefunds(rfRes.refunds || []);
      if (bizRes.success && bizRes.business) setBusinessProfile(bizRes.business);
      if (whRes.success) setWarehouses(whRes.data || whRes.warehouses || []);

      const invoiceList = Array.isArray(invRes.data)
        ? invRes.data
        : Array.isArray(invRes.invoices)
        ? invRes.invoices
        : [];
      setInvoices(invoiceList);

      if (eligRes.success && Array.isArray(eligRes.eligibleInvoices)) {
        setEligibleReturnInvoices(eligRes.eligibleInvoices);
      } else {
        // Fallback: non-draft, non-cancelled invoices
        setEligibleReturnInvoices(
          invoiceList.filter((i: any) => i.status !== "Cancelled" && i.status !== "Draft")
        );
      }

      if (!invRes.success && invRes.error) {
        setInvoicesError(invRes.error);
      }
    } catch (err: any) {
      console.error("Failed to load records:", err);
      setInvoicesError(err.message || "Failed to load invoices.");
    } finally {
      setLoading(false);
      setInvoicesLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // When invoice selected for credit note
  useEffect(() => {
    if (!selectedInvoiceId) {
      setInvoiceCreditEligibility(null);
      setCreditItems([]);
      return;
    }

    fetch(`/api/credit-notes?invoiceId=${selectedInvoiceId}&eligibility=true`)
      .then((r) => r.json())
      .then((data) => {
        if (data.success && data.eligibility) {
          setInvoiceCreditEligibility(data.eligibility);
          setCreditItems(
            data.eligibility.items.map((it: any) => ({
              invoiceItemId: it.invoiceItemId,
              productId: it.productId,
              description: it.description,
              quantity: it.remainingCreditableQuantity,
              maxQuantity: it.remainingCreditableQuantity,
              unit: it.unit,
              rate: it.rate,
              taxRate: it.taxRate,
              discount: it.discount,
              selected: it.remainingCreditableQuantity > 0,
            }))
          );
        }
      });
  }, [selectedInvoiceId]);

  // When invoice selected for return
  useEffect(() => {
    if (!returnInvoiceId) {
      setReturnEligibility(null);
      setReturnItems([]);
      return;
    }

    fetch(`/api/sales-returns?invoiceId=${returnInvoiceId}&eligibility=true`)
      .then((r) => r.json())
      .then((data) => {
        if (data.success && data.eligibility) {
          setReturnEligibility(data.eligibility);
          if (data.eligibility.fulfillmentWarehouseId) {
            setReturnWarehouseId(data.eligibility.fulfillmentWarehouseId);
          } else if (warehouses.length > 0) {
            const def = warehouses.find((w: any) => w.isDefault && w.status === "Active") ||
              warehouses.find((w: any) => w.status === "Active") ||
              warehouses[0];
            setReturnWarehouseId(def?.id || "");
          }
          setReturnItems(
            data.eligibility.items.map((it: any) => ({
              invoiceItemId: it.invoiceItemId,
              productId: it.productId,
              description: it.description,
              quantity: it.remainingReturnableQuantity,
              maxQuantity: it.remainingReturnableQuantity,
              unit: it.unit,
              rate: it.rate,
              condition: "Resaleable",
              restockAction: "RESTOCK",
              selected: it.remainingReturnableQuantity > 0,
            }))
          );
        }
      });
  }, [returnInvoiceId, warehouses]);

  // Open refund modal
  const handleOpenRefund = async (cn: CreditNote) => {
    setSelectedCreditNote(cn);
    setRefundError(null);
    setShowRefundModal(true);
    try {
      const res = await fetch(`/api/refunds?creditNoteId=${cn.id}&eligibility=true`).then((r) =>
        r.json()
      );
      if (res.success && res.eligibility) {
        setRefundEligibility(res.eligibility);
        setRefundAmount(res.eligibility.maxRefundableAmount);
      }
    } catch (err: any) {
      setRefundError("Failed to fetch refund eligibility.");
    }
  };

  // Submit Credit Note
  const handleSaveCreditNote = async () => {
    setSubmittingCredit(true);
    setCreditError(null);
    try {
      const selected = creditItems.filter((it) => it.selected);
      if (selected.length === 0) {
        throw new Error("Please select at least one item to credit.");
      }

      for (const it of selected) {
        const numQty = Number(it.quantity);
        if (isNaN(numQty) || numQty <= 0) {
          throw new Error(`Item "${it.description}" must have a valid quantity greater than zero.`);
        }
        const qtyCheck = validateQuantityForUnit(numQty, it.unit);
        if (!qtyCheck.valid) {
          throw new Error(`Item "${it.description}": ${qtyCheck.error}`);
        }
        if (numQty > (it.maxQuantity || 0) + 1e-6) {
          throw new Error(
            `Cannot credit ${numQty} ${it.unit} of "${it.description}". Maximum creditable is ${it.maxQuantity} ${it.unit}.`
          );
        }
      }

      const itemsToSubmit = selected.map((it) => ({
        invoiceItemId: it.invoiceItemId,
        productId: it.productId,
        description: it.description,
        quantity: Number(it.quantity),
        unit: it.unit,
        rate: Number(it.rate),
        taxRate: Number(it.taxRate),
        discount: Number(it.discount),
      }));

      const res = await fetch("/api/credit-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: selectedInvoiceId,
          reason: creditReason,
          notes: creditNotesText,
          status: "Issued",
          items: itemsToSubmit,
        }),
      });

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || "Failed to create credit note.");
      }

      setShowCreateCreditModal(false);
      setSelectedInvoiceId("");
      fetchData();
    } catch (err: any) {
      setCreditError(err.message);
    } finally {
      setSubmittingCredit(false);
    }
  };

  // Submit Sales Return
  const handleSaveSalesReturn = async (confirmImmediately = true) => {
    setSubmittingReturn(true);
    setReturnError(null);
    try {
      const selected = returnItems.filter((it) => it.selected);
      if (selected.length === 0) {
        throw new Error("Please select at least one item to return.");
      }

      for (const it of selected) {
        const numQty = Number(it.quantity);
        if (isNaN(numQty) || numQty <= 0) {
          throw new Error(`Item "${it.description}" must have a valid quantity greater than zero.`);
        }
        const qtyCheck = validateQuantityForUnit(numQty, it.unit);
        if (!qtyCheck.valid) {
          throw new Error(`Item "${it.description}": ${qtyCheck.error}`);
        }
        if (numQty > (it.maxQuantity || 0) + 1e-6) {
          throw new Error(
            `Cannot return ${numQty} ${it.unit} of "${it.description}". Maximum returnable is ${it.maxQuantity} ${it.unit}.`
          );
        }
      }

      const itemsToSubmit = selected.map((it) => ({
        invoiceItemId: it.invoiceItemId,
        productId: it.productId,
        description: it.description,
        quantity: Number(it.quantity),
        unit: it.unit,
        rate: Number(it.rate),
        condition: it.condition || returnCondition,
        restockAction: it.restockAction || returnRestockAction,
      }));

      const res = await fetch("/api/sales-returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: returnInvoiceId,
          warehouseId: returnWarehouseId || undefined,
          reason: returnReason,
          notes: returnNotes,
          status: confirmImmediately ? "Confirmed" : "Draft",
          items: itemsToSubmit,
        }),
      });

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || "Failed to create sales return.");
      }

      setShowCreateReturnModal(false);
      setReturnInvoiceId("");
      fetchData();
    } catch (err: any) {
      setReturnError(err.message);
    } finally {
      setSubmittingReturn(false);
    }
  };

  // Submit Customer Refund
  const handleSaveRefund = async () => {
    if (!selectedCreditNote) return;
    if (refundEligibility && !refundEligibility.canRefund) {
      setRefundError(refundEligibility.reasonNotRefundable || "This credit note is not eligible for a cash refund.");
      return;
    }
    setSubmittingRefund(true);
    setRefundError(null);
    try {
      if (refundAmount <= 0) {
        throw new Error("Refund amount must be greater than zero.");
      }

      const res = await fetch("/api/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          creditNoteId: selectedCreditNote.id,
          amount: refundAmount,
          paymentMethod: refundMethod,
          reference: refundRef,
          notes: refundNotes,
        }),
      });

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || "Failed to record customer refund.");
      }

      setShowRefundModal(false);
      setSelectedCreditNote(null);
      fetchData();
    } catch (err: any) {
      setRefundError(err.message);
    } finally {
      setSubmittingRefund(false);
    }
  };

  // Void Credit Note
  const handleVoidCreditNote = async (id: string, creditNoteNumber: string) => {
    if (!confirm(`Are you sure you want to void Credit Note ${creditNoteNumber}?`)) return;
    try {
      const res = await fetch("/api/credit-notes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "void" }),
      });
      const data = await res.json();
      if (!data.success) alert(data.error || "Failed to void credit note.");
      else fetchData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  // Confirm Draft Sales Return
  const handleConfirmReturn = async (id: string, returnNumber: string) => {
    if (!confirm(`Confirm Sales Return ${returnNumber}? This will process eligible inventory restocking.`)) return;
    try {
      const res = await fetch("/api/sales-returns", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "confirm" }),
      });
      const data = await res.json();
      if (!data.success) alert(data.error || "Failed to confirm return.");
      else fetchData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const filteredCreditNotes = creditNotes.filter((cn) => {
    const matchesQuery =
      cn.creditNoteNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      cn.client.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      cn.invoice.invoiceNumber.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === "ALL" || cn.status === statusFilter;
    return matchesQuery && matchesStatus;
  });

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Sales Returns & Credit Notes</h1>
          <p className="text-sm text-gray-500 mt-1">
            Manage product returns, issue credit notes against invoices, and record customer cash refunds.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => setShowCreateReturnModal(true)}
            className="flex items-center gap-2"
          >
            <RotateCcw className="w-4 h-4 text-amber-600" />
            <span>New Return</span>
          </Button>
          <Button
            onClick={() => setShowCreateCreditModal(true)}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white"
          >
            <Plus className="w-4 h-4" />
            <span>Issue Credit Note</span>
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-200">
        <button
          onClick={() => setActiveTab("creditNotes")}
          className={`py-3 px-5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "creditNotes"
              ? "border-blue-600 text-blue-600 font-semibold"
              : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
          }`}
        >
          Credit Notes ({creditNotes.length})
        </button>
        <button
          onClick={() => setActiveTab("salesReturns")}
          className={`py-3 px-5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "salesReturns"
              ? "border-blue-600 text-blue-600 font-semibold"
              : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
          }`}
        >
          Sales Returns ({salesReturns.length})
        </button>
        <button
          onClick={() => setActiveTab("refunds")}
          className={`py-3 px-5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "refunds"
              ? "border-blue-600 text-blue-600 font-semibold"
              : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
          }`}
        >
          Customer Refunds ({refunds.length})
        </button>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-4 items-center justify-between">
        <div className="relative w-full sm:w-96">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search by number, customer, or invoice..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </div>

        {activeTab === "creditNotes" && (
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <span className="text-sm text-gray-500">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="ALL">All Statuses</option>
              <option value="Issued">Issued</option>
              <option value="Draft">Draft</option>
              <option value="Void">Void</option>
            </select>
          </div>
        )}
      </div>

      {/* TAB 1: CREDIT NOTES TABLE */}
      {activeTab === "creditNotes" && (
        <Card className="overflow-hidden border border-gray-200">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-gray-600 font-medium border-b border-gray-200">
                <tr>
                  <th className="py-3 px-4">Credit Note #</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Invoice Ref</th>
                  <th className="py-3 px-4">Credit Date</th>
                  <th className="py-3 px-4 text-right">Credit Amount</th>
                  <th className="py-3 px-4 text-right">Refunded</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-gray-500">
                      <Loader2 className="w-6 h-6 animate-spin mx-auto text-blue-600 mb-2" />
                      Loading credit notes...
                    </td>
                  </tr>
                ) : filteredCreditNotes.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-gray-500">
                      <FileText className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                      <p className="font-medium text-gray-700">No credit notes found</p>
                      <p className="text-xs text-gray-400 mt-1">Issue a credit note against an invoice to get started.</p>
                    </td>
                  </tr>
                ) : (
                  filteredCreditNotes.map((cn) => {
                    const remainingBalance = Math.max(0, cn.total - cn.refundedAmount);
                    return (
                      <tr key={cn.id} className="hover:bg-gray-50/50 transition-colors">
                        <td className="py-3 px-4 font-semibold text-blue-600">
                          <button
                            type="button"
                            onClick={() => handleOpenCreditPreview(cn)}
                            className="hover:underline text-left cursor-pointer"
                            title="Quick View Credit Note"
                          >
                            {cn.creditNoteNumber}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-gray-900">{cn.client.name}</td>
                        <td className="py-3 px-4">
                          <Link
                            href={`/invoices`}
                            className="text-gray-600 hover:text-blue-600 underline font-mono text-xs"
                          >
                            {cn.invoice.invoiceNumber}
                          </Link>
                        </td>
                        <td className="py-3 px-4 text-gray-500">
                          {new Date(cn.creditNoteDate).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-4 text-right font-medium text-gray-900">
                          {cn.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}{" "}
                          <span className="text-xs text-gray-500">{cn.currency}</span>
                        </td>
                        <td className="py-3 px-4 text-right text-gray-600">
                          {cn.refundedAmount > 0 ? (
                            <span className="text-emerald-600 font-medium">
                              {cn.refundedAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}{" "}
                              <span className="text-xs text-gray-400">{cn.currency}</span>
                            </span>
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <Badge
                            variant={
                              cn.status === "Issued"
                                ? "success"
                                : cn.status === "Void"
                                ? "danger"
                                : "neutral"
                            }
                          >
                            {cn.status}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenCreditPreview(cn)}
                              className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded"
                              title="Quick View Details"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <a
                              href={`/api/credit-notes/pdf?id=${cn.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded"
                              title="Download PDF"
                            >
                              <Download className="w-4 h-4" />
                            </a>
                            {cn.status === "Issued" && remainingBalance > 0 && (
                              <button
                                onClick={() => handleOpenRefund(cn)}
                                className="px-2 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded"
                                title="Record Cash Refund"
                              >
                                Refund
                              </button>
                            )}
                            {cn.status === "Issued" && cn.refundedAmount === 0 && (
                              <button
                                onClick={() => handleVoidCreditNote(cn.id, cn.creditNoteNumber)}
                                className="px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded"
                                title="Void Credit Note"
                              >
                                Void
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

      {/* TAB 2: SALES RETURNS TABLE */}
      {activeTab === "salesReturns" && (
        <Card className="overflow-hidden border border-gray-200">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-gray-600 font-medium border-b border-gray-200">
                <tr>
                  <th className="py-3 px-4">Return #</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Invoice Ref</th>
                  <th className="py-3 px-4">Warehouse</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Items Count</th>
                  <th className="py-3 px-4">Reason</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {salesReturns.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-gray-500">
                      <RotateCcw className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                      <p className="font-medium text-gray-700">No sales returns recorded</p>
                      <p className="text-xs text-gray-400 mt-1">Record a product return to manage inventory restock.</p>
                    </td>
                  </tr>
                ) : (
                  salesReturns.map((sr) => (
                    <tr key={sr.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="py-3 px-4 font-semibold text-amber-700">
                        <button
                          type="button"
                          onClick={() => handleOpenReturnPreview(sr)}
                          className="hover:underline text-left cursor-pointer"
                          title="Quick View Return"
                        >
                          {sr.returnNumber}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-gray-900">{sr.client.name}</td>
                      <td className="py-3 px-4 font-mono text-xs text-gray-600">
                        <Link href="/invoices" className="hover:underline hover:text-blue-600">
                          {sr.invoice.invoiceNumber}
                        </Link>
                      </td>
                      <td className="py-3 px-4 text-gray-700 font-medium text-xs">
                        {(sr as any).warehouse?.name || "Default Warehouse"}
                      </td>
                      <td className="py-3 px-4 text-gray-500">
                        {new Date(sr.returnDate).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4">{sr.items.length} items</td>
                      <td className="py-3 px-4 text-gray-600 text-xs">{sr.reason || "—"}</td>
                      <td className="py-3 px-4 text-center">
                        <Badge
                          variant={
                            sr.status === "Confirmed"
                              ? "success"
                              : sr.status === "Cancelled"
                              ? "danger"
                              : "neutral"
                          }
                        >
                          {sr.status}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenReturnPreview(sr)}
                            className="p-1.5 text-gray-500 hover:text-amber-600 hover:bg-amber-50 rounded"
                            title="Quick View Details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {sr.status === "Draft" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleConfirmReturn(sr.id, sr.returnNumber)}
                              className="text-xs h-7"
                            >
                              Confirm Return
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* TAB 3: CUSTOMER REFUNDS TABLE */}
      {activeTab === "refunds" && (
        <Card className="overflow-hidden border border-gray-200">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-gray-600 font-medium border-b border-gray-200">
                <tr>
                  <th className="py-3 px-4">Refund #</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Credit Note</th>
                  <th className="py-3 px-4">Invoice</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4 text-right">Refund Amount</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {refunds.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-gray-500">
                      <DollarSign className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                      <p className="font-medium text-gray-700">No customer refunds recorded</p>
                      <p className="text-xs text-gray-400 mt-1">Disburse refunds from eligible credit notes.</p>
                    </td>
                  </tr>
                ) : (
                  refunds.map((rf) => (
                    <tr key={rf.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="py-3 px-4 font-semibold text-emerald-700">
                        <button
                          type="button"
                          onClick={() => handleOpenRefundPreview(rf)}
                          className="hover:underline text-left cursor-pointer"
                          title="Quick View Refund"
                        >
                          {rf.refundNumber}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-gray-900">{rf.client.name}</td>
                      <td className="py-3 px-4 font-mono text-xs text-blue-600">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab("creditNotes");
                            setSearchQuery(rf.creditNote.creditNoteNumber);
                          }}
                          className="hover:underline text-left cursor-pointer"
                          title="Filter Credit Notes"
                        >
                          {rf.creditNote.creditNoteNumber}
                        </button>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-gray-600">
                        {rf.invoice ? (
                          <Link href="/invoices" className="hover:underline hover:text-blue-600">
                            {rf.invoice.invoiceNumber}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-3 px-4 text-gray-500">
                        {new Date(rf.refundDate).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4 text-xs text-gray-600">{rf.paymentMethod}</td>
                      <td className="py-3 px-4 text-right font-semibold text-emerald-700">
                        {rf.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}{" "}
                        <span className="text-xs text-gray-500">{rf.currency}</span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenRefundPreview(rf)}
                            className="p-1.5 text-gray-500 hover:text-emerald-600 hover:bg-emerald-50 rounded"
                            title="Quick View Details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* MODAL 1: CREATE CREDIT NOTE */}
      {showCreateCreditModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col my-8">
            <div className="p-5 border-b border-gray-200 flex justify-between items-center bg-gray-50 rounded-t-xl">
              <div>
                <h3 className="font-semibold text-gray-900 text-lg">Issue Credit Note</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Select an eligible invoice and specify items or amounts to credit.
                </p>
              </div>
              <button
                onClick={() => setShowCreateCreditModal(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              {creditError && (
                <div className="p-3 bg-red-50 text-red-700 text-sm rounded-lg flex items-center gap-2 border border-red-200">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{creditError}</span>
                </div>
              )}

              {/* Invoice Selector */}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-xs font-semibold uppercase text-gray-500">
                    Target Invoice
                  </label>
                  {invoicesLoading && (
                    <span className="text-[11px] text-blue-600 flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" /> Loading invoices...
                    </span>
                  )}
                </div>

                {invoicesError && (
                  <div className="mb-2 p-2 bg-red-50 text-red-700 text-xs rounded-md flex items-center justify-between border border-red-200">
                    <span>Failed to load invoices: {invoicesError}</span>
                    <button
                      onClick={fetchData}
                      className="underline font-semibold hover:text-red-900"
                    >
                      Retry
                    </button>
                  </div>
                )}

                <select
                  value={selectedInvoiceId}
                  onChange={(e) => setSelectedInvoiceId(e.target.value)}
                  disabled={invoicesLoading}
                  className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500/20 disabled:bg-gray-50 disabled:text-gray-400"
                >
                  <option value="">
                    {invoicesLoading
                      ? "-- Loading available invoices... --"
                      : invoices.length === 0
                      ? "-- No available invoices found --"
                      : "-- Select an Invoice to Credit --"}
                  </option>
                  {invoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} — {inv.client?.name} ({inv.total} {inv.currency} • {inv.status})
                    </option>
                  ))}
                </select>

                {!invoicesLoading && invoices.length === 0 && (
                  <p className="text-xs text-gray-500 mt-1.5">
                    No active invoices found in workspace. Create or send an invoice first.
                  </p>
                )}
              </div>

              {invoiceCreditEligibility && (
                <div className="p-3 bg-blue-50/70 border border-blue-100 rounded-lg text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-gray-600">Original Invoice Total:</span>
                    <span className="font-semibold text-gray-900">
                      {invoiceCreditEligibility.invoiceTotal} {invoiceCreditEligibility.currency}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Previously Credited:</span>
                    <span className="text-gray-900">
                      {invoiceCreditEligibility.previouslyCreditedTotal} {invoiceCreditEligibility.currency}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-blue-200/60 pt-1 font-medium">
                    <span className="text-blue-900">Remaining Creditable Amount:</span>
                    <span className="text-blue-900 font-bold">
                      {invoiceCreditEligibility.remainingCreditableAmount} {invoiceCreditEligibility.currency}
                    </span>
                  </div>
                </div>
              )}

              {/* Line Items Table */}
              {creditItems.length > 0 && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold uppercase text-gray-500">
                    Credited Line Items
                  </label>
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-gray-50 text-gray-600 border-b border-gray-200">
                        <tr>
                          <th className="p-2 text-center w-8">Credit</th>
                          <th className="p-2 text-left">Description</th>
                          <th className="p-2 text-right">Max Qty</th>
                          <th className="p-2 text-right w-28">Credit Qty</th>
                          <th className="p-2 text-right">Rate</th>
                          <th className="p-2 text-right">Tax %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {creditItems.map((item, idx) => {
                          const isCountUnit = isCountBasedUnit(item.unit);
                          const qtyVal = Number(item.quantity);
                          const qtyCheck = validateQuantityForUnit(qtyVal, item.unit);
                          const isExceedingMax = qtyVal > (item.maxQuantity || 0) + 1e-6;
                          const hasInvalidQty = item.selected && (!qtyCheck.valid || isExceedingMax);
                          const isInteger = Math.abs(qtyVal - Math.round(qtyVal)) < 1e-6;

                          let errorMsg = "";
                          if (hasInvalidQty) {
                            if (isExceedingMax) {
                              errorMsg = `Max: ${item.maxQuantity}`;
                            } else if (isCountUnit && !isInteger) {
                              errorMsg = "Whole number only";
                            } else if (qtyVal <= 0 || isNaN(qtyVal)) {
                              errorMsg = "Must be > 0";
                            } else if (qtyCheck.error) {
                              errorMsg = qtyCheck.error;
                            }
                          }

                          return (
                            <tr key={idx} className={item.selected ? "bg-white" : "bg-gray-50 opacity-60"}>
                              <td className="p-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={item.selected}
                                  onChange={(e) => {
                                    const updated = [...creditItems];
                                    updated[idx].selected = e.target.checked;
                                    setCreditItems(updated);
                                  }}
                                />
                              </td>
                              <td className="p-2 font-medium text-gray-900">{item.description}</td>
                              <td className="p-2 text-right text-gray-500">
                                {item.maxQuantity} {item.unit}
                              </td>
                              <td className="p-2 text-right">
                                <div>
                                  <input
                                    type="number"
                                    min={isCountUnit ? "1" : "0.0001"}
                                    max={item.maxQuantity}
                                    step={isCountUnit ? "1" : "any"}
                                    disabled={!item.selected}
                                    value={item.quantity}
                                    onChange={(e) => {
                                      const updated = [...creditItems];
                                      const val = e.target.value;
                                      updated[idx].quantity = val === "" ? "" : Number(val);
                                      setCreditItems(updated);
                                    }}
                                    className={`w-24 text-right border rounded px-1.5 py-1 text-xs focus:outline-none ${
                                      hasInvalidQty
                                        ? "border-red-500 bg-red-50/40 focus:border-red-600"
                                        : "border-gray-300 focus:border-blue-500"
                                    }`}
                                  />
                                  {hasInvalidQty && errorMsg && (
                                    <span className="block text-[10px] text-red-600 mt-0.5 text-right font-medium">
                                      {errorMsg}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="p-2 text-right text-gray-900 font-mono">{item.rate}</td>
                              <td className="p-2 text-right text-gray-500">{item.taxRate}%</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Reason & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Reason for Credit</label>
                  <input
                    type="text"
                    placeholder="e.g. Returned merchandise, Pricing correction, Rebate"
                    value={creditReason}
                    onChange={(e) => setCreditReason(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg p-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Internal Notes</label>
                  <input
                    type="text"
                    placeholder="Optional notes..."
                    value={creditNotesText}
                    onChange={(e) => setCreditNotesText(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg p-2 text-xs"
                  />
                </div>
              </div>
            </div>

            {(() => {
              const selectedCreditItems = creditItems.filter((i) => i.selected);
              const hasInvalidCreditQty = selectedCreditItems.some((it) => {
                const numQty = Number(it.quantity);
                if (isNaN(numQty) || numQty <= 0) return true;
                if (!validateQuantityForUnit(numQty, it.unit).valid) return true;
                if (numQty > (it.maxQuantity || 0) + 1e-6) return true;
                return false;
              });
              const isCreditDisabled =
                submittingCredit ||
                !selectedInvoiceId ||
                selectedCreditItems.length === 0 ||
                hasInvalidCreditQty;

              return (
                <div className="p-4 border-t border-gray-200 bg-gray-50 flex justify-end gap-2 rounded-b-xl">
                  <Button variant="outline" onClick={() => setShowCreateCreditModal(false)}>
                    Cancel
                  </Button>
                  <Button
                    onClick={handleSaveCreditNote}
                    disabled={isCreditDisabled}
                    className="bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
                  >
                    {submittingCredit ? "Issuing..." : "Confirm & Issue Credit Note"}
                  </Button>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* MODAL 2: CREATE SALES RETURN */}
      {showCreateReturnModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col my-8">
            <div className="p-5 border-b border-gray-200 flex justify-between items-center bg-gray-50 rounded-t-xl">
              <div>
                <h3 className="font-semibold text-gray-900 text-lg">New Sales Return</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Record returned products against an invoice and reconcile physical inventory.
                </p>
              </div>
              <button
                onClick={() => setShowCreateReturnModal(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              {returnError && (
                <div className="p-3 bg-red-50 text-red-700 text-sm rounded-lg flex items-center gap-2 border border-red-200">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{returnError}</span>
                </div>
              )}

              {/* Invoice Selector */}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-xs font-semibold uppercase text-gray-500">
                    Original Invoice
                  </label>
                  {invoicesLoading && (
                    <span className="text-[11px] text-blue-600 flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" /> Loading eligible invoices...
                    </span>
                  )}
                </div>

                {invoicesError && (
                  <div className="mb-2 p-2 bg-red-50 text-red-700 text-xs rounded-md flex items-center justify-between border border-red-200">
                    <span>Failed to load invoices: {invoicesError}</span>
                    <button
                      onClick={fetchData}
                      className="underline font-semibold hover:text-red-900"
                    >
                      Retry
                    </button>
                  </div>
                )}

                <select
                  value={returnInvoiceId}
                  onChange={(e) => setReturnInvoiceId(e.target.value)}
                  disabled={invoicesLoading}
                  className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500/20 disabled:bg-gray-50 disabled:text-gray-400"
                >
                  <option value="">
                    {invoicesLoading
                      ? "-- Loading eligible invoices... --"
                      : eligibleReturnInvoices.length === 0
                      ? "-- No eligible invoices found for return --"
                      : "-- Select Invoice for Return --"}
                  </option>
                  {eligibleReturnInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} — {inv.clientName || inv.client?.name} (
                      {inv.fulfillmentStatus === "FULFILLED"
                        ? "Fulfilled"
                        : inv.fulfillmentStatus || "Fulfilled"}{" "}
                      • {inv.status} • {inv.currency})
                    </option>
                  ))}
                </select>

                {!invoicesLoading && eligibleReturnInvoices.length === 0 && (
                  <div className="mt-2 p-2.5 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-600">
                    <p className="font-medium text-gray-800">No eligible invoices available for return.</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      Invoices must be Sent, Paid, or Partially Paid and contain unreturned catalog items. Invoices where all quantities were already returned cannot be selected.
                    </p>
                  </div>
                )}
              </div>

              {returnEligibility && (
                <div
                  className={`p-3.5 border rounded-lg text-xs space-y-1.5 ${
                    returnEligibility.isFulfilled
                      ? "bg-emerald-50/80 border-emerald-200 text-emerald-950"
                      : "bg-amber-50/80 border-amber-200 text-amber-950"
                  }`}
                >
                  <div className="flex justify-between items-center">
                    <span className="font-semibold text-gray-700">Fulfillment Status:</span>
                    <Badge
                      variant={
                        returnEligibility.fulfillmentStatus === "FULFILLED"
                          ? "success"
                          : returnEligibility.fulfillmentStatus === "REVERSED"
                          ? "warning"
                          : "neutral"
                      }
                    >
                      {returnEligibility.fulfillmentStatus}
                    </Badge>
                  </div>
                  {returnEligibility.isFulfilled ? (
                    <p className="text-emerald-800 text-[11px]">
                      ✓ Goods were dispatched from inventory. Selecting "Resaleable (Restock)" will automatically restore product stock and record audit movements.
                    </p>
                  ) : (
                    <p className="text-amber-800 text-[11px]">
                      Notice: Goods were never dispatched from inventory for this invoice. Confirming a return will record the return without manufacturing false physical stock movements.
                    </p>
                  )}
                </div>
              )}

              {/* Restock Warehouse Selector */}
              {warehouses.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">
                    Restock Destination Warehouse
                  </label>
                  <select
                    value={returnWarehouseId}
                    onChange={(e) => setReturnWarehouseId(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500/20"
                  >
                    {warehouses
                      .filter((w: any) => w.status === "Active")
                      .map((w: any) => (
                        <option key={w.id} value={w.id}>
                          {w.name} {w.isDefault ? "(Default)" : ""}
                          {returnEligibility?.fulfillmentWarehouseId === w.id
                            ? " — Dispatched From Here"
                            : ""}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {/* Items Table */}
              {returnItems.length > 0 && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold uppercase text-gray-500">
                    Returned Items
                  </label>
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-gray-50 text-gray-600 border-b border-gray-200">
                        <tr>
                          <th className="p-2 text-center w-8">Return</th>
                          <th className="p-2 text-left">Item Description</th>
                          <th className="p-2 text-right">Eligible</th>
                          <th className="p-2 text-right w-28">Return Qty</th>
                          <th className="p-2 text-left">Condition</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {returnItems.map((item, idx) => {
                          const isCountUnit = isCountBasedUnit(item.unit);
                          const qtyVal = Number(item.quantity);
                          const qtyCheck = validateQuantityForUnit(qtyVal, item.unit);
                          const isExceedingMax = qtyVal > (item.maxQuantity || 0) + 1e-6;
                          const hasInvalidQty = item.selected && (!qtyCheck.valid || isExceedingMax);
                          const isInteger = Math.abs(qtyVal - Math.round(qtyVal)) < 1e-6;

                          let errorMsg = "";
                          if (hasInvalidQty) {
                            if (isExceedingMax) {
                              errorMsg = `Max: ${item.maxQuantity}`;
                            } else if (isCountUnit && !isInteger) {
                              errorMsg = "Whole number only";
                            } else if (qtyVal <= 0 || isNaN(qtyVal)) {
                              errorMsg = "Must be > 0";
                            } else if (qtyCheck.error) {
                              errorMsg = qtyCheck.error;
                            }
                          }

                          return (
                            <tr key={idx} className={item.selected ? "bg-white" : "bg-gray-50 opacity-60"}>
                              <td className="p-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={item.selected}
                                  onChange={(e) => {
                                    const updated = [...returnItems];
                                    updated[idx].selected = e.target.checked;
                                    setReturnItems(updated);
                                  }}
                                />
                              </td>
                              <td className="p-2 font-medium text-gray-900">{item.description}</td>
                              <td className="p-2 text-right text-gray-500">
                                {item.maxQuantity} {item.unit}
                              </td>
                              <td className="p-2 text-right">
                                <div>
                                  <input
                                    type="number"
                                    min={isCountUnit ? "1" : "0.0001"}
                                    max={item.maxQuantity}
                                    step={isCountUnit ? "1" : "any"}
                                    disabled={!item.selected}
                                    value={item.quantity}
                                    onChange={(e) => {
                                      const updated = [...returnItems];
                                      const val = e.target.value;
                                      updated[idx].quantity = val === "" ? "" : Number(val);
                                      setReturnItems(updated);
                                    }}
                                    className={`w-24 text-right border rounded px-1.5 py-1 text-xs focus:outline-none ${
                                      hasInvalidQty
                                        ? "border-red-500 bg-red-50/40 focus:border-red-600"
                                        : "border-gray-300 focus:border-blue-500"
                                    }`}
                                  />
                                  {hasInvalidQty && errorMsg && (
                                    <span className="block text-[10px] text-red-600 mt-0.5 text-right font-medium">
                                      {errorMsg}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="p-2">
                                <select
                                  value={item.condition}
                                  onChange={(e) => {
                                    const updated = [...returnItems];
                                    updated[idx].condition = e.target.value;
                                    updated[idx].restockAction = e.target.value === "Damaged" ? "DISCARD" : "RESTOCK";
                                    setReturnItems(updated);
                                  }}
                                  className="border border-gray-300 rounded px-1.5 py-0.5 text-xs"
                                >
                                  <option value="Resaleable">Resaleable (Restock)</option>
                                  <option value="Damaged">Damaged (Do Not Restock)</option>
                                </select>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Reason */}
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Return Reason</label>
                <input
                  type="text"
                  placeholder="e.g. Defective unit, customer cancellation, incorrect model"
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg p-2 text-xs"
                />
              </div>
            </div>

            {(() => {
              const selectedReturnItems = returnItems.filter((i) => i.selected);
              const hasInvalidReturnQty = selectedReturnItems.some((it) => {
                const numQty = Number(it.quantity);
                if (isNaN(numQty) || numQty <= 0) return true;
                if (!validateQuantityForUnit(numQty, it.unit).valid) return true;
                if (numQty > (it.maxQuantity || 0) + 1e-6) return true;
                return false;
              });
              const isReturnDisabled =
                submittingReturn ||
                !returnInvoiceId ||
                selectedReturnItems.length === 0 ||
                hasInvalidReturnQty;

              return (
                <div className="p-4 border-t border-gray-200 bg-gray-50 flex justify-end gap-2 rounded-b-xl">
                  <Button variant="outline" onClick={() => setShowCreateReturnModal(false)}>
                    Cancel
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => handleSaveSalesReturn(false)}
                    disabled={isReturnDisabled}
                  >
                    Save as Draft
                  </Button>
                  <Button
                    onClick={() => handleSaveSalesReturn(true)}
                    disabled={isReturnDisabled}
                    className="bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50"
                  >
                    {submittingReturn ? "Saving..." : "Confirm & Restock"}
                  </Button>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* MODAL 3: CUSTOMER REFUND */}
      {showRefundModal && selectedCreditNote && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md">
            <div className="p-5 border-b border-gray-200 flex justify-between items-center bg-gray-50 rounded-t-xl">
              <div>
                <h3 className="font-semibold text-gray-900 text-base">Record Customer Refund</h3>
                <p className="text-xs text-gray-500">
                  Credit Note: <span className="font-semibold text-blue-600">{selectedCreditNote.creditNoteNumber}</span>
                </p>
              </div>
              <button onClick={() => setShowRefundModal(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {refundError && (
                <div className="p-3 bg-red-50 text-red-700 text-xs rounded-lg flex items-center gap-2 border border-red-200">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{refundError}</span>
                </div>
              )}

              {refundEligibility && !refundEligibility.canRefund && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs flex items-start gap-2.5 text-amber-900">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-amber-600" />
                  <div className="space-y-1">
                    <p className="font-semibold text-amber-900">Cash Refund Ineligible</p>
                    <p className="text-amber-800 leading-relaxed">{refundEligibility.reasonNotRefundable}</p>
                  </div>
                </div>
              )}

              {refundEligibility && refundEligibility.canRefund ? (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-gray-600">Remaining Credit Balance:</span>
                    <span className="font-semibold text-gray-900">
                      {refundEligibility.remainingCreditBalance} {refundEligibility.currency}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Customer Cash Overpayment:</span>
                    <span className="font-semibold text-emerald-800">
                      {refundEligibility.customerOverpayment} {refundEligibility.currency}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-emerald-300 pt-1 font-bold text-emerald-900">
                    <span>Max Refundable:</span>
                    <span>
                      {refundEligibility.maxRefundableAmount} {refundEligibility.currency}
                    </span>
                  </div>
                </div>
              ) : refundEligibility ? (
                <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-gray-600">Credit Note Reduction:</span>
                    <span className="font-semibold text-gray-900">
                      {refundEligibility.creditNoteTotal} {refundEligibility.currency} (Reduces Invoice AR)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Customer Cash Received:</span>
                    <span className="font-semibold text-gray-700">
                      {refundEligibility.invoicePaidAmount || 0} {refundEligibility.currency}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-gray-200 pt-1 font-bold text-gray-500">
                    <span>Max Cash Refundable:</span>
                    <span>0.00 {refundEligibility.currency}</span>
                  </div>
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Refund Amount ({selectedCreditNote.currency})
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  disabled={!refundEligibility?.canRefund}
                  max={refundEligibility?.maxRefundableAmount || selectedCreditNote.total}
                  value={refundEligibility?.canRefund ? refundAmount : 0}
                  onChange={(e) => setRefundAmount(Number(e.target.value))}
                  className={`w-full border rounded-lg p-2 text-sm font-semibold ${
                    !refundEligibility?.canRefund
                      ? "border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed"
                      : "border-gray-300 text-gray-900"
                  }`}
                />
                {!refundEligibility?.canRefund && (
                  <p className="text-[11px] text-gray-500 mt-1">
                    Disabled: This credit note reduces an unpaid invoice balance; no customer cash was collected.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Payment Method</label>
                <select
                  value={refundMethod}
                  disabled={!refundEligibility?.canRefund}
                  onChange={(e) => setRefundMethod(e.target.value)}
                  className={`w-full border rounded-lg p-2 text-xs ${
                    !refundEligibility?.canRefund ? "border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed" : "border-gray-300"
                  }`}
                >
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Credit Card">Credit Card</option>
                  <option value="Cash">Cash</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Transaction Reference</label>
                <input
                  type="text"
                  disabled={!refundEligibility?.canRefund}
                  placeholder="e.g. Wire transfer ref, Check number"
                  value={refundRef}
                  onChange={(e) => setRefundRef(e.target.value)}
                  className={`w-full border rounded-lg p-2 text-xs ${
                    !refundEligibility?.canRefund ? "border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed" : "border-gray-300"
                  }`}
                />
              </div>
            </div>

            <div className="p-4 border-t border-gray-200 bg-gray-50 flex justify-end gap-2 rounded-b-xl">
              <Button variant="outline" onClick={() => setShowRefundModal(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleSaveRefund}
                disabled={
                  submittingRefund ||
                  !refundEligibility?.canRefund ||
                  refundAmount <= 0 ||
                  refundAmount > (refundEligibility?.maxRefundableAmount || 0)
                }
                className={
                  !refundEligibility?.canRefund
                    ? "bg-gray-400 text-white cursor-not-allowed hover:bg-gray-400"
                    : "bg-emerald-600 hover:bg-emerald-700 text-white"
                }
              >
                {!refundEligibility?.canRefund
                  ? "Refund Ineligible (Unpaid Invoice)"
                  : submittingRefund
                  ? "Recording..."
                  : "Record Refund"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* DRAWER 0: CREDIT NOTE PREVIEW */}
      {viewCreditNote && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setViewCreditNote(null)}
          />

          <div className="relative w-full max-w-2xl bg-white shadow-2xl h-full flex flex-col z-10 overflow-y-auto">
            {/* Drawer Header */}
            <div className="p-5 border-b border-gray-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2.5">
                <FileText className="w-5 h-5 text-blue-600" />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-gray-900">
                      Credit Note {viewCreditNote.creditNoteNumber}
                    </h3>
                    <Badge
                      variant={
                        viewCreditNote.status === "Issued"
                          ? "success"
                          : viewCreditNote.status === "Void"
                          ? "danger"
                          : "neutral"
                      }
                      className="text-[10px]"
                    >
                      {viewCreditNote.status}
                    </Badge>
                  </div>
                  <span className="text-xs text-gray-500">
                    Issued on {new Date(viewCreditNote.creditNoteDate).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <a
                  href={`/api/credit-notes/pdf?id=${viewCreditNote.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Button size="sm" variant="outline" className="text-xs h-8">
                    <Download className="w-3.5 h-3.5 mr-1" />
                    <span>Download PDF</span>
                  </Button>
                </a>
                <button
                  type="button"
                  onClick={() => setViewCreditNote(null)}
                  className="p-1.5 text-gray-400 hover:text-gray-600 rounded-md"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Drawer Document Body */}
            <div className="p-6 space-y-6">
              {/* Parties Header Box */}
              <div className="grid grid-cols-2 gap-4 pb-4 border-b border-gray-100">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 block">
                    Credited By
                  </span>
                  <p className="text-sm font-bold text-gray-900 mt-1">
                    {businessProfile?.name || "Workspace Business"}
                  </p>
                  <p className="text-xs text-gray-500">
                    {businessProfile?.city ? `${businessProfile.city}, ` : ""}{businessProfile?.country || "Morocco"}
                  </p>
                  {businessProfile?.taxId && (
                    <p className="text-xs text-gray-500">Tax ID: {businessProfile.taxId}</p>
                  )}
                </div>

                <div className="text-right">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 block">
                    Credited To (Customer)
                  </span>
                  <p className="text-sm font-bold text-gray-900 mt-1">{viewCreditNote.client?.name || "Customer"}</p>
                  <p className="text-xs text-gray-500">
                    {viewCreditNote.client?.email || viewCreditNote.client?.phone || "No contact info"}
                  </p>
                </div>
              </div>

              {/* Financial KPI & Settlement Highlights */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200">
                  <span className="text-[11px] font-medium text-blue-800 block">
                    Total Credited
                  </span>
                  <p className="text-xl font-bold text-blue-700 mt-1">
                    {viewCreditNote.currency} {viewCreditNote.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  <span className="text-[10px] text-blue-600 block mt-0.5">
                    Reduces Invoice Balance Due (AR)
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200">
                  <span className="text-[11px] font-medium text-emerald-800 block">
                    Actually Refunded
                  </span>
                  <p className="text-xl font-bold text-emerald-700 mt-1">
                    {viewCreditNote.currency} {(viewCreditNote.refundedAmount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  <span className="text-[10px] text-emerald-600 block mt-0.5">
                    Cash Outflow Disbursed
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200">
                  <span className="text-[11px] font-medium text-gray-500 block">
                    Remaining Refundable
                  </span>
                  <p className="text-xl font-bold text-gray-900 mt-1">
                    {viewCreditNote.currency} {Math.max(0, viewCreditNote.total - (viewCreditNote.refundedAmount || 0)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  <span className="text-[10px] text-gray-500 block mt-0.5">
                    Unrefunded Credit Balance
                  </span>
                </div>
              </div>

              {/* Document Linkages */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Document Linkages & Relationships
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                    <span className="text-[10px] uppercase font-bold text-gray-400 block">Original Invoice</span>
                    {viewCreditNote.invoice ? (
                      <Link
                        href="/invoices"
                        className="text-xs font-bold text-blue-600 hover:underline mt-0.5 block truncate"
                        title="View Invoices"
                      >
                        {viewCreditNote.invoice.invoiceNumber}
                      </Link>
                    ) : (
                      <span className="text-xs text-gray-400 mt-0.5 block">Unlinked</span>
                    )}
                    <span className="text-[10px] text-gray-500 block mt-0.5">
                      Inv Total: {viewCreditNote.currency} {(viewCreditNote.invoice?.total || 0).toLocaleString()}
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                    <span className="text-[10px] uppercase font-bold text-gray-400 block">Linked Sales Return</span>
                    {viewCreditNote.salesReturn ? (
                      <button
                        type="button"
                        onClick={() => {
                          setViewCreditNote(null);
                          setActiveTab("salesReturns");
                          setSearchQuery(viewCreditNote.salesReturn!.returnNumber);
                        }}
                        className="text-xs font-bold text-amber-600 hover:underline mt-0.5 block truncate text-left cursor-pointer"
                        title="View Sales Return"
                      >
                        {viewCreditNote.salesReturn.returnNumber}
                      </button>
                    ) : (
                      <span className="text-xs text-gray-400 mt-0.5 block">Direct Credit (No Return)</span>
                    )}
                    <span className="text-[10px] text-gray-500 block mt-0.5">
                      {viewCreditNote.salesReturn ? `Status: ${viewCreditNote.salesReturn.status}` : "Issued without return"}
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                    <span className="text-[10px] uppercase font-bold text-gray-400 block">Settlement Status</span>
                    <span className="text-xs font-bold text-gray-900 mt-0.5 block">
                      {viewCreditNote.refundedAmount >= viewCreditNote.total - 1e-4
                        ? "Fully Refunded"
                        : viewCreditNote.refundedAmount > 0
                        ? "Partially Refunded"
                        : "Balance Due Reduction"}
                    </span>
                    <span className="text-[10px] text-gray-500 block mt-0.5">
                      {viewCreditNote.refunds?.length || 0} Cash Refund(s)
                    </span>
                  </div>
                </div>
              </div>

              {/* Reason & Notes */}
              {(viewCreditNote.reason || viewCreditNote.notes) && (
                <div className="p-3.5 bg-blue-50/60 border border-blue-200 rounded-lg text-xs space-y-1.5 text-blue-900">
                  {viewCreditNote.reason && (
                    <p>
                      <span className="font-semibold text-blue-950">Reason for Credit:</span>{" "}
                      {viewCreditNote.reason}
                    </p>
                  )}
                  {viewCreditNote.notes && (
                    <p>
                      <span className="font-semibold text-blue-950">Internal Notes:</span>{" "}
                      {viewCreditNote.notes}
                    </p>
                  )}
                </div>
              )}

              {/* Credited Line Items Table */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Credited Line Items
                </h4>
                <div className="border border-gray-200 rounded-lg overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-gray-50 text-gray-600 border-b border-gray-200 font-medium">
                      <tr>
                        <th className="p-2.5">Item Description</th>
                        <th className="p-2.5 text-center">Qty</th>
                        <th className="p-2.5 text-right">Rate</th>
                        <th className="p-2.5 text-center">Tax</th>
                        <th className="p-2.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {viewCreditNote.items && viewCreditNote.items.length > 0 ? (
                        viewCreditNote.items.map((it) => (
                          <tr key={it.id}>
                            <td className="p-2.5 font-medium text-gray-900">
                              {it.description}
                            </td>
                            <td className="p-2.5 text-center font-semibold text-gray-900">
                              {it.quantity} {it.unit}
                            </td>
                            <td className="p-2.5 text-right text-gray-700">
                              {viewCreditNote.currency} {it.rate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-2.5 text-center text-gray-500">
                              {it.taxRate}%
                            </td>
                            <td className="p-2.5 text-right font-bold text-gray-900">
                              {viewCreditNote.currency} {it.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={5} className="p-4 text-center text-gray-400">
                            No credited item lines recorded.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Totals Breakdown */}
              <div className="flex justify-end">
                <div className="w-full max-w-xs space-y-1.5 text-xs text-gray-600 pt-2">
                  <div className="flex justify-between">
                    <span>Subtotal:</span>
                    <strong className="text-gray-900">
                      {viewCreditNote.currency} {viewCreditNote.subtotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </div>
                  {viewCreditNote.discountTotal > 0 && (
                    <div className="flex justify-between text-rose-600">
                      <span>Discount Total:</span>
                      <strong>
                        - {viewCreditNote.currency} {viewCreditNote.discountTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </div>
                  )}
                  {viewCreditNote.taxTotal > 0 && (
                    <div className="flex justify-between">
                      <span>Tax / VAT:</span>
                      <strong className="text-gray-900">
                        + {viewCreditNote.currency} {viewCreditNote.taxTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-bold text-gray-900 border-t border-gray-200 pt-1.5">
                    <span>Total Credited:</span>
                    <span className="text-blue-700">
                      {viewCreditNote.currency} {viewCreditNote.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  {viewCreditNote.refundedAmount > 0 && (
                    <div className="flex justify-between text-emerald-700 pt-1 border-t border-dashed border-gray-200">
                      <span>Cash Refunded:</span>
                      <strong>
                        - {viewCreditNote.currency} {viewCreditNote.refundedAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </div>
                  )}
                  <div className="flex justify-between text-[11px] text-gray-500">
                    <span>Remaining Unrefunded:</span>
                    <strong>
                      {viewCreditNote.currency} {Math.max(0, viewCreditNote.total - viewCreditNote.refundedAmount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Related Customer Refunds Section */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Customer Cash Refunds Disbursed
                </h4>
                {viewCreditNote.refunds && viewCreditNote.refunds.length > 0 ? (
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-gray-50 text-gray-600 border-b border-gray-200 font-medium">
                        <tr>
                          <th className="p-2.5">Refund #</th>
                          <th className="p-2.5">Date</th>
                          <th className="p-2.5">Payment Method</th>
                          <th className="p-2.5">Reference</th>
                          <th className="p-2.5 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {viewCreditNote.refunds.map((rf) => (
                          <tr key={rf.id} className="hover:bg-gray-50/50">
                            <td className="p-2.5 font-mono font-bold text-emerald-700">
                              <button
                                type="button"
                                onClick={() => {
                                  setViewCreditNote(null);
                                  setActiveTab("refunds");
                                  setSearchQuery(rf.refundNumber);
                                }}
                                className="hover:underline text-left cursor-pointer"
                                title="View in Refunds Tab"
                              >
                                {rf.refundNumber}
                              </button>
                            </td>
                            <td className="p-2.5 text-gray-500">
                              {new Date(rf.refundDate).toLocaleDateString()}
                            </td>
                            <td className="p-2.5 text-gray-600">
                              {rf.paymentMethod || "Bank Transfer"}
                            </td>
                            <td className="p-2.5 text-gray-500 font-mono text-[11px]">
                              {rf.reference || "—"}
                            </td>
                            <td className="p-2.5 text-right font-bold text-emerald-700">
                              {viewCreditNote.currency} {rf.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-500">
                    No cash refunds disbursed on this credit note yet. This credit note reduces the outstanding invoice balance due.
                  </div>
                )}
              </div>
            </div>

            {/* Drawer Footer Actions */}
            <div className="p-4 border-t border-gray-200 bg-gray-50 flex items-center justify-between sticky bottom-0 z-10">
              <span className="text-xs text-gray-500">
                Credit Note • Accounts Receivable Adjustment Record
              </span>
              <div className="flex items-center gap-2">
                {viewCreditNote.status === "Issued" && (viewCreditNote.total - viewCreditNote.refundedAmount) > 0 && (
                  <Button
                    size="sm"
                    onClick={() => {
                      const cn = viewCreditNote;
                      setViewCreditNote(null);
                      handleOpenRefund(cn);
                    }}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
                  >
                    Record Refund
                  </Button>
                )}
                {viewCreditNote.status === "Issued" && viewCreditNote.refundedAmount === 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const id = viewCreditNote.id;
                      const num = viewCreditNote.creditNoteNumber;
                      setViewCreditNote(null);
                      handleVoidCreditNote(id, num);
                    }}
                    className="text-xs text-rose-600 hover:bg-rose-50 border-rose-200"
                  >
                    Void Credit Note
                  </Button>
                )}
                <a
                  href={`/api/credit-notes/pdf?id=${viewCreditNote.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Button size="sm" variant="outline" className="text-xs">
                    <Download className="w-3.5 h-3.5 mr-1" />
                    <span>Download PDF</span>
                  </Button>
                </a>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setViewCreditNote(null)}
                  className="text-xs"
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DRAWER 1: SALES RETURN PREVIEW */}
      {viewSalesReturn && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setViewSalesReturn(null)}
          />

          <div className="relative w-full max-w-2xl bg-white shadow-2xl h-full flex flex-col z-10 overflow-y-auto">
            {/* Drawer Header */}
            <div className="p-5 border-b border-gray-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2.5">
                <RotateCcw className="w-5 h-5 text-amber-600" />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-gray-900">
                      Sales Return {viewSalesReturn.returnNumber}
                    </h3>
                    <Badge
                      variant={
                        viewSalesReturn.status === "Confirmed"
                          ? "success"
                          : viewSalesReturn.status === "Cancelled"
                          ? "danger"
                          : "neutral"
                      }
                      className="text-[10px]"
                    >
                      {viewSalesReturn.status}
                    </Badge>
                  </div>
                  <span className="text-xs text-gray-500">
                    Return Date: {new Date(viewSalesReturn.returnDate).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewSalesReturn(null)}
                  className="p-1.5 text-gray-400 hover:text-gray-600 rounded-md"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Drawer Document Body */}
            <div className="p-6 space-y-6">
              {/* Parties Header Box */}
              <div className="grid grid-cols-2 gap-4 pb-4 border-b border-gray-100">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 block">
                    Returned To (Business)
                  </span>
                  <p className="text-sm font-bold text-gray-900 mt-1">
                    {businessProfile?.name || "Workspace Business"}
                  </p>
                  <p className="text-xs text-gray-500">
                    {businessProfile?.city ? `${businessProfile.city}, ` : ""}{businessProfile?.country || "Warehouse"}
                  </p>
                </div>

                <div className="text-right">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 block">
                    Returned By (Customer)
                  </span>
                  <p className="text-sm font-bold text-gray-900 mt-1">{viewSalesReturn.client?.name || "Customer"}</p>
                  <p className="text-xs text-gray-500">
                    {viewSalesReturn.client?.email || viewSalesReturn.client?.phone || "No contact info"}
                  </p>
                </div>
              </div>

              {/* Summary Metadata Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Original Invoice</span>
                  <Link
                    href="/invoices"
                    className="text-xs font-bold text-blue-600 hover:underline mt-0.5 block truncate"
                    title="View Invoices"
                  >
                    {viewSalesReturn.invoice?.invoiceNumber || "Unlinked"}
                  </Link>
                </div>

                <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Restock Warehouse</span>
                  <span className="text-xs font-bold text-gray-900 mt-0.5 block truncate">
                    {(viewSalesReturn as any).warehouse?.name || "Default Warehouse"}
                  </span>
                </div>

                <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Related Credit Note</span>
                  {viewSalesReturn.creditNotes && viewSalesReturn.creditNotes.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setViewSalesReturn(null);
                        setActiveTab("creditNotes");
                        setSearchQuery(viewSalesReturn.creditNotes![0].creditNoteNumber);
                      }}
                      className="text-xs font-bold text-blue-600 hover:underline mt-0.5 block truncate text-left cursor-pointer"
                      title="Filter Credit Notes"
                    >
                      {viewSalesReturn.creditNotes[0].creditNoteNumber}
                    </button>
                  ) : (
                    <span className="text-xs text-gray-400 mt-0.5 block">None Issued</span>
                  )}
                </div>

                <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Return Status</span>
                  <span className="text-xs font-bold text-gray-900 mt-0.5 block">
                    {viewSalesReturn.status}
                  </span>
                </div>

                <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">Total Items</span>
                  <span className="text-xs font-bold text-gray-900 mt-0.5 block">
                    {viewSalesReturn.items.reduce((s, i) => s + i.quantity, 0)} Units ({viewSalesReturn.items.length} Lines)
                  </span>
                </div>
              </div>

              {/* Reason & Notes */}
              {(viewSalesReturn.reason || viewSalesReturn.notes) && (
                <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-lg text-xs space-y-1.5 text-amber-900">
                  {viewSalesReturn.reason && (
                    <p>
                      <span className="font-semibold text-amber-950">Reason for Return:</span>{" "}
                      {viewSalesReturn.reason}
                    </p>
                  )}
                  {viewSalesReturn.notes && (
                    <p>
                      <span className="font-semibold text-amber-950">Internal Notes:</span>{" "}
                      {viewSalesReturn.notes}
                    </p>
                  )}
                </div>
              )}

              {/* Returned Line Items Table */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Returned Products & Physical Inspection
                </h4>
                <div className="border border-gray-200 rounded-lg overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-gray-50 text-gray-600 border-b border-gray-200 font-medium">
                      <tr>
                        <th className="p-2.5">Product / Item</th>
                        <th className="p-2.5 text-center">Qty Returned</th>
                        <th className="p-2.5 text-center">Condition</th>
                        <th className="p-2.5 text-center">Action</th>
                        <th className="p-2.5 text-right">Physical Restock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {viewSalesReturn.items.map((it) => (
                        <tr key={it.id}>
                          <td className="p-2.5 font-medium text-gray-900">
                            <div>{it.description}</div>
                            {it.product && (
                              <div className="text-[10px] text-gray-400">
                                Catalog Product: {it.product.name}
                              </div>
                            )}
                          </td>
                          <td className="p-2.5 text-center font-semibold text-gray-900">
                            {it.quantity} {it.unit}
                          </td>
                          <td className="p-2.5 text-center">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                it.condition === "Resaleable"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-rose-50 text-rose-700 border border-rose-200"
                              }`}
                            >
                              {it.condition}
                            </span>
                          </td>
                          <td className="p-2.5 text-center">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                it.restockAction === "RESTOCK"
                                  ? "bg-blue-50 text-blue-700 border border-blue-200"
                                  : "bg-gray-100 text-gray-700 border border-gray-200"
                              }`}
                            >
                              {it.restockAction}
                            </span>
                          </td>
                          <td className="p-2.5 text-right">
                            {it.restocked ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Restocked
                              </span>
                            ) : it.condition === "Damaged" || it.restockAction === "DISCARD" ? (
                              <span className="text-gray-400">Discarded (No Restock)</span>
                            ) : viewSalesReturn.status === "Draft" ? (
                              <span className="text-amber-600 font-medium">Pending Confirmation</span>
                            ) : (
                              <span className="text-gray-400">Not Restocked</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Linked Inventory Movements Audit */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Inventory Audit Trail (Stock Movements)
                </h4>
                {viewSalesReturn.stockMovements && viewSalesReturn.stockMovements.length > 0 ? (
                  <div className="space-y-2">
                    {viewSalesReturn.stockMovements.map((sm) => (
                      <div
                        key={sm.id}
                        className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-blue-600">
                            {sm.reference}
                          </span>
                          <span className="font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            +{sm.quantity} Stock IN
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-gray-500 text-[11px]">
                          <span>
                            Balance: {sm.previousStock} → <strong className="text-gray-900">{sm.newStock}</strong>
                          </span>
                          <span>{new Date(sm.createdAt).toLocaleString()}</span>
                        </div>
                        {sm.reason && (
                          <p className="text-[11px] text-gray-500 italic">{sm.reason}</p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-500">
                    {viewSalesReturn.status === "Draft"
                      ? "This return is currently in Draft status. Inventory stock movements will be automatically recorded when confirmed."
                      : "No inventory stock movements were generated (items were marked Damaged/Discarded or are non-catalog products)."}
                  </div>
                )}
              </div>
            </div>

            {/* Drawer Footer Actions */}
            <div className="p-4 border-t border-gray-200 bg-gray-50 flex items-center justify-between sticky bottom-0 z-10">
              <span className="text-xs text-gray-500">
                {viewSalesReturn.status === "Draft"
                  ? "Draft return — goods not yet restored to warehouse inventory"
                  : "Confirmed return — stock adjustments finalized"}
              </span>
              <div className="flex items-center gap-2">
                {viewSalesReturn.status === "Draft" && (
                  <Button
                    size="sm"
                    onClick={() => {
                      const id = viewSalesReturn.id;
                      const num = viewSalesReturn.returnNumber;
                      setViewSalesReturn(null);
                      handleConfirmReturn(id, num);
                    }}
                    className="bg-amber-600 hover:bg-amber-700 text-white text-xs"
                  >
                    Confirm & Restock
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setViewSalesReturn(null)}
                  className="text-xs"
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DRAWER 2: CUSTOMER REFUND PREVIEW */}
      {viewRefund && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setViewRefund(null)}
          />

          <div className="relative w-full max-w-2xl bg-white shadow-2xl h-full flex flex-col z-10 overflow-y-auto">
            {/* Drawer Header */}
            <div className="p-5 border-b border-gray-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2.5">
                <DollarSign className="w-5 h-5 text-emerald-600" />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-gray-900">
                      Customer Refund {viewRefund.refundNumber}
                    </h3>
                    <Badge variant="success" className="text-[10px]">
                      Completed
                    </Badge>
                  </div>
                  <span className="text-xs text-gray-500">
                    Disbursed on {new Date(viewRefund.refundDate).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewRefund(null)}
                  className="p-1.5 text-gray-400 hover:text-gray-600 rounded-md"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Drawer Document Body */}
            <div className="p-6 space-y-6">
              {/* Header Parties Box */}
              <div className="grid grid-cols-2 gap-4 pb-4 border-b border-gray-100">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 block">
                    Disbursed By
                  </span>
                  <p className="text-sm font-bold text-gray-900 mt-1">
                    {businessProfile?.name || "Workspace Business"}
                  </p>
                  <p className="text-xs text-gray-500">
                    {businessProfile?.city ? `${businessProfile.city}, ` : ""}{businessProfile?.country || "Morocco"}
                  </p>
                  {businessProfile?.taxId && (
                    <p className="text-xs text-gray-500">Tax ID: {businessProfile.taxId}</p>
                  )}
                </div>

                <div className="text-right">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 block">
                    Refunded To (Customer)
                  </span>
                  <p className="text-sm font-bold text-gray-900 mt-1">{viewRefund.client?.name || "Customer"}</p>
                  <p className="text-xs text-gray-500">
                    {viewRefund.client?.email || viewRefund.client?.phone || "No contact info"}
                  </p>
                </div>
              </div>

              {/* Refund KPI Highlights */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200">
                  <span className="text-[11px] font-medium text-emerald-800 block">
                    This Refund Disbursed
                  </span>
                  <p className="text-xl font-bold text-emerald-700 mt-1">
                    {viewRefund.currency} {viewRefund.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  <span className="text-[10px] text-emerald-600 block mt-0.5">
                    Cash settlement paid out
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200">
                  <span className="text-[11px] font-medium text-gray-500 block">
                    Payment Method
                  </span>
                  <p className="text-sm font-bold text-gray-900 mt-1">{viewRefund.paymentMethod}</p>
                  <span className="text-[10px] text-gray-500 block mt-0.5">
                    Ref: {viewRefund.reference || "None specified"}
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200">
                  <span className="text-[11px] font-medium text-gray-500 block">
                    Settlement Status
                  </span>
                  <p className="text-sm font-bold text-emerald-700 mt-1">Cash Outflow Recorded</p>
                  <span className="text-[10px] text-gray-500 block mt-0.5">
                    Reconciled with Cash Flow
                  </span>
                </div>
              </div>

              {/* Document Linkages */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Document Relationships & Settlement Trace
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-lg border border-gray-200 bg-gray-50 space-y-1.5">
                    <span className="text-[10px] font-bold uppercase text-gray-400 block">
                      Linked Credit Note
                    </span>
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          setViewRefund(null);
                          setActiveTab("creditNotes");
                          setSearchQuery(viewRefund.creditNote.creditNoteNumber);
                        }}
                        className="text-sm font-bold text-blue-600 hover:underline cursor-pointer text-left"
                        title="Filter Credit Notes"
                      >
                        {viewRefund.creditNote.creditNoteNumber}
                      </button>
                      <Badge variant="trial" className="text-[9px]">
                        Credit Note
                      </Badge>
                    </div>
                    <div className="text-xs text-gray-600 pt-1 border-t border-gray-200 space-y-0.5">
                      <div className="flex justify-between">
                        <span>Credit Note Total:</span>
                        <strong className="text-gray-900">
                          {viewRefund.currency} {(viewRefund.creditNote.total ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Cumulative Refunded:</span>
                        <strong className="text-emerald-700">
                          {viewRefund.currency} {(viewRefund.creditNote.refundedAmount ?? viewRefund.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-lg border border-gray-200 bg-gray-50 space-y-1.5">
                    <span className="text-[10px] font-bold uppercase text-gray-400 block">
                      Original Invoice Reference
                    </span>
                    <div className="flex items-center justify-between">
                      {viewRefund.invoice ? (
                        <Link
                          href="/invoices"
                          className="text-sm font-bold text-blue-600 hover:underline"
                          title="View Invoices"
                        >
                          {viewRefund.invoice.invoiceNumber}
                        </Link>
                      ) : (
                        <span className="text-sm font-medium text-gray-400">Unlinked Invoice</span>
                      )}
                      <Badge variant="default" className="text-[9px]">
                        Sales Invoice
                      </Badge>
                    </div>
                    <div className="text-xs text-gray-600 pt-1 border-t border-gray-200 space-y-0.5">
                      <div className="flex justify-between">
                        <span>Invoice Total:</span>
                        <strong className="text-gray-900">
                          {viewRefund.invoice?.total
                            ? `${viewRefund.currency} ${viewRefund.invoice.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : "N/A"}
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Invoice Paid Cash:</span>
                        <strong className="text-emerald-700">
                          {typeof viewRefund.invoice?.paidAmount === "number"
                            ? `${viewRefund.currency} ${viewRefund.invoice.paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : "N/A"}
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Credit Note Refunds Breakdown (Distinction between this refund and all refunds) */}
              {viewRefund.creditNote.refunds && viewRefund.creditNote.refunds.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                    All Refunds on Credit Note {viewRefund.creditNote.creditNoteNumber}
                  </h4>
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-gray-50 text-gray-600 border-b border-gray-200 font-medium">
                        <tr>
                          <th className="p-2.5">Refund #</th>
                          <th className="p-2.5">Date</th>
                          <th className="p-2.5">Payment Method</th>
                          <th className="p-2.5 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {viewRefund.creditNote.refunds.map((rf) => {
                          const isCurrent = rf.id === viewRefund.id || rf.refundNumber === viewRefund.refundNumber;
                          return (
                            <tr
                              key={rf.id}
                              className={isCurrent ? "bg-emerald-50/70 font-semibold text-emerald-900" : ""}
                            >
                              <td className="p-2.5 font-mono">
                                <span className="flex items-center gap-1.5">
                                  <span>{rf.refundNumber}</span>
                                  {isCurrent && (
                                    <span className="text-[9px] bg-emerald-200 text-emerald-800 px-1.5 py-0.5 rounded font-bold">
                                      Active Preview
                                    </span>
                                  )}
                                </span>
                              </td>
                              <td className="p-2.5 text-gray-500">
                                {new Date(rf.refundDate).toLocaleDateString()}
                              </td>
                              <td className="p-2.5 text-gray-500">
                                {rf.paymentMethod || "Bank Transfer"}
                              </td>
                              <td className="p-2.5 text-right font-bold text-emerald-700">
                                {viewRefund.currency} {rf.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Notes */}
              {viewRefund.notes && (
                <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-lg text-xs space-y-1">
                  <span className="font-semibold text-gray-900 block">Refund Notes:</span>
                  <p className="text-gray-600 leading-relaxed">{viewRefund.notes}</p>
                </div>
              )}
            </div>

            {/* Drawer Footer Actions */}
            <div className="p-4 border-t border-gray-200 bg-gray-50 flex items-center justify-between sticky bottom-0 z-10">
              <span className="text-xs text-gray-500">
                Completed Customer Cash Refund • Non-Reversible Financial Record
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setViewRefund(null)}
                className="text-xs"
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CreditNotesPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-gray-500">
          <Loader2 className="w-6 h-6 animate-spin mx-auto text-blue-600 mb-2" />
          Loading...
        </div>
      }
    >
      <CreditNotesContent />
    </Suspense>
  );
}
