"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileText,
  Plus,
  Download,
  Filter,
  Search,
  Eye,
  Edit2,
  Copy,
  Trash2,
  CheckCircle2,
  Clock,
  Send,
  MoreVertical,
  X,
  FileCheck,
  Building,
  Loader2,
  AlertCircle,
  Package,
  RotateCcw,
  Repeat,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { generateInvoicePDF } from "@/lib/pdf-generator";

interface InvoiceItem {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  rate: number;
  taxRate: number;
  discount: number;
  amount: number;
}

interface Invoice {
  id: string;
  invoiceNumber: string;
  poNumber: string | null;
  invoiceDate: string;
  dueDate: string;
  status: string;
  fulfillmentStatus?: "UNFULFILLED" | "FULFILLED" | "REVERSED";
  returnStatus?: "NOT RETURNED" | "PARTIALLY RETURNED" | "FULLY RETURNED";
  creditStatus?: "NOT CREDITED" | "PARTIALLY CREDITED" | "FULLY CREDITED";
  refundStatus?: "NOT REFUNDED" | "PARTIALLY REFUNDED" | "FULLY REFUNDED";
  totalCreditedAmount?: number;
  totalRefundedAmount?: number;
  subtotal: number;
  discountType: string;
  discountValue: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  currency: string;
  notes: string | null;
  terms: string | null;
  createdAt: string;
  client: {
    id: string;
    name: string;
    contactPerson: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
    city: string | null;
    country: string;
    taxId: string | null;
  };
  items: InvoiceItem[];
}

export default function InvoicesPage() {
  const router = useRouter();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [counts, setCounts] = useState({ all: 0, draft: 0, sent: 0, paid: 0, overdue: 0 });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // View Drawer State
  const [viewInvoice, setViewInvoice] = useState<Invoice | null>(null);
  const [businessProfile, setBusinessProfile] = useState<any>(null);

  // Fulfillment State
  const [fulfillmentData, setFulfillmentData] = useState<any | null>(null);
  const [fulfillmentLoading, setFulfillmentLoading] = useState(false);
  const [actionProcessing, setActionProcessing] = useState(false);
  const [fulfillmentWarehouses, setFulfillmentWarehouses] = useState<any[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>("");
  const [lineItemTracking, setLineItemTracking] = useState<{ [productId: string]: { batchId?: string; quantity?: number; serialIds?: string[] } }>({});
  const [isFulfillModalOpen, setIsFulfillModalOpen] = useState(false);
  const [isReverseModalOpen, setIsReverseModalOpen] = useState(false);
  const [reverseReason, setReverseReason] = useState("");

  // Notifications
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchFulfillmentData = async (invoiceId: string, warehouseId?: string) => {
    try {
      setFulfillmentLoading(true);
      const whParam = warehouseId ? `&warehouseId=${warehouseId}` : "";
      const res = await fetch(`/api/invoices/fulfillment?invoiceId=${invoiceId}${whParam}`);
      const json = await res.json();
      if (json.success) {
        setFulfillmentData(json.data);
      } else {
        setFulfillmentData(null);
      }
    } catch (e) {
      console.error("Failed to load fulfillment data:", e);
      setFulfillmentData(null);
    } finally {
      setFulfillmentLoading(false);
    }
  };

  const loadWarehouses = async () => {
    try {
      const res = await fetch("/api/warehouses");
      const json = await res.json();
      if (json.success) {
        const list = (json.data || json.warehouses || []).filter((w: any) => w.status === "Active");
        setFulfillmentWarehouses(list);
        if (list.length > 0) {
          setSelectedWarehouseId((prev) => {
            const exists = list.some((w: any) => w.id === prev);
            if (exists && prev) return prev;
            const def = list.find((w: any) => w.isDefault) || list[0];
            return def ? def.id : "";
          });
        }
      }
    } catch (e) {
      console.error("Failed to load warehouses:", e);
    }
  };

  useEffect(() => {
    loadWarehouses();
  }, []);

  useEffect(() => {
    setFulfillmentData(null);
    if (viewInvoice) {
      if (fulfillmentWarehouses.length === 0) {
        loadWarehouses();
      }
      fetchFulfillmentData(viewInvoice.id, selectedWarehouseId || undefined);
    } else {
      setIsFulfillModalOpen(false);
      setIsReverseModalOpen(false);
    }
  }, [viewInvoice?.id, selectedWarehouseId]);

  const selectedWarehouse =
    fulfillmentWarehouses.find((w: any) => w.id === selectedWarehouseId) ||
    fulfillmentWarehouses[0] ||
    null;

  const handleOpenFulfillModal = () => {
    setErrorMsg(null);
    setIsFulfillModalOpen(true);
  };

  const handleOpenReverseModal = () => {
    setErrorMsg(null);
    setReverseReason("");
    setIsReverseModalOpen(true);
  };

  const executeFulfill = async () => {
    if (!viewInvoice) return;
    const targetWhId = selectedWarehouseId || selectedWarehouse?.id;
    if (!targetWhId) {
      setErrorMsg("Please select a valid source warehouse for fulfillment.");
      return;
    }
    try {
      setActionProcessing(true);
      setErrorMsg(null);
      const res = await fetch("/api/invoices/fulfillment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: viewInvoice.id,
          action: "FULFILL",
          warehouseId: targetWhId,
          lineItemTracking: Object.keys(lineItemTracking).length > 0 ? lineItemTracking : undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message);
        setIsFulfillModalOpen(false);
        await fetchFulfillmentData(viewInvoice.id, targetWhId);
        await fetchInvoices(searchQuery, statusFilter);
      } else {
        setErrorMsg(json.error || "Failed to fulfill invoice.");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "An error occurred during fulfillment.");
    } finally {
      setActionProcessing(false);
    }
  };

  const executeReverse = async () => {
    if (!viewInvoice) return;
    try {
      setActionProcessing(true);
      setErrorMsg(null);
      const res = await fetch("/api/invoices/fulfillment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: viewInvoice.id,
          action: "REVERSE",
          reason: reverseReason.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message);
        setIsReverseModalOpen(false);
        setReverseReason("");
        await fetchFulfillmentData(viewInvoice.id, selectedWarehouseId || undefined);
        await fetchInvoices(searchQuery, statusFilter);
      } else {
        setErrorMsg(json.error || "Failed to reverse fulfillment.");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "An error occurred during reversal.");
    } finally {
      setActionProcessing(false);
    }
  };

  const fetchInvoices = async (search = "", status = "ALL") => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (search) params.set("q", search);
      if (status !== "ALL") params.set("status", status);

      const [invRes, bizRes] = await Promise.all([
        fetch(`/api/invoices?${params.toString()}`),
        fetch("/api/business"),
      ]);

      const invJson = await invRes.json();
      const bizJson = await bizRes.json();

      if (invJson.success) {
        setInvoices(invJson.data);
        if (invJson.counts) setCounts(invJson.counts);
      }
      if (bizJson.success) {
        setBusinessProfile(bizJson.data);
      }
    } catch (err) {
      console.error("Failed to load invoices:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInvoices(searchQuery, statusFilter);
  }, [searchQuery, statusFilter]);

  const handleDelete = async (id: string, num: string) => {
    if (!confirm(`Are you sure you want to delete invoice ${num}? This action cannot be undone.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/invoices?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(`Invoice ${num} deleted.`);
        setTimeout(() => setSuccessMsg(null), 3000);
        if (viewInvoice?.id === id) setViewInvoice(null);
        fetchInvoices(searchQuery, statusFilter);
      } else {
        setErrorMsg(json.error || "Failed to delete.");
      }
    } catch (err) {
      setErrorMsg("Error communicating with server.");
    }
  };

  const handleDuplicate = async (id: string) => {
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "duplicate" }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(`Cloned invoice as new draft: ${json.data.invoiceNumber}`);
        setTimeout(() => setSuccessMsg(null), 3000);
        fetchInvoices(searchQuery, statusFilter);
      } else {
        setErrorMsg(json.error || "Failed to duplicate.");
      }
    } catch (err) {
      setErrorMsg("Error duplicating invoice.");
    }
  };

  const handleStatusChange = async (id: string, newStatus: string) => {
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "status", status: newStatus }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(`Status updated to ${newStatus}.`);
        setTimeout(() => setSuccessMsg(null), 3000);
        if (viewInvoice && viewInvoice.id === id) {
          setViewInvoice({ ...viewInvoice, status: newStatus });
        }
        fetchInvoices(searchQuery, statusFilter);
      } else {
        setErrorMsg(json.error || "Failed to update status.");
      }
    } catch (err) {
      setErrorMsg("Error updating status.");
    }
  };

  const handleDownloadPDF = async (inv: Invoice) => {
    try {
      const res = await fetch(`/api/invoices/pdf?id=${inv.id}`);
      if (res.ok) {
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Invoice_${inv.invoiceNumber}.pdf`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
        return;
      }
    } catch (e) {
      console.warn("Server PDF download failed, falling back to client jsPDF:", e);
    }

    const doc = generateInvoicePDF({
      invoiceNumber: inv.invoiceNumber,
      poNumber: inv.poNumber,
      invoiceDate: inv.invoiceDate,
      dueDate: inv.dueDate,
      status: inv.status,
      currency: inv.currency,
      subtotal: inv.subtotal,
      discountTotal: inv.discountTotal,
      taxTotal: inv.taxTotal,
      total: inv.total,
      notes: inv.notes,
      terms: inv.terms,
      business: {
        ...(businessProfile || { name: "Amnay all", currency: "MAD" }),
        logoBase64: businessProfile?.logoBase64,
      },
      client: inv.client,
      items: inv.items.map((it) => ({
        description: it.description,
        quantity: it.quantity,
        unit: it.unit,
        rate: it.rate,
        taxRate: it.taxRate,
        discount: it.discount,
        amount: it.amount,
      })),
    });

    doc.save(`Invoice_${inv.invoiceNumber}.pdf`);
  };

  const handleExportCSV = () => {
    const rows = [
      ["Invoice Number", "PO Number", "Client", "Date", "Due Date", "Amount", "Currency", "Status"],
      ...invoices.map((i) => [
        `"${i.invoiceNumber}"`,
        `"${i.poNumber || ""}"`,
        `"${i.client.name}"`,
        `"${new Date(i.invoiceDate).toLocaleDateString()}"`,
        `"${new Date(i.dueDate).toLocaleDateString()}"`,
        i.total,
        `"${i.currency}"`,
        `"${i.status}"`,
      ]),
    ];

    const csvContent = "data:text/csv;charset=utf-8," + rows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "refrens_invoices.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === invoices.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(invoices.map((i) => i.id));
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-5">
      {/* Notifications */}
      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)}>
            <X className="w-3.5 h-3.5 text-emerald-600" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-500" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)}>
            <X className="w-3.5 h-3.5 text-red-500" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-text-secondary mb-1">
            <Link href="/" className="hover:text-brand-primary">
              Dashboard
            </Link>
            <span>/</span>
            <span>Sales & Invoices</span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl md:text-2xl font-bold text-text-primary tracking-tight">
              Invoices Dashboard
            </h1>
            <Badge variant="brand">{counts.all} Total Invoices</Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Create, track, and manage client tax invoices and payment settlement statuses.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link href="/invoices/recurring">
            <Button variant="secondary" size="sm" className="border-purple-200 text-purple-700 hover:bg-purple-50">
              <Repeat className="w-3.5 h-3.5 mr-1 text-purple-600" />
              <span>Recurring Invoices</span>
            </Button>
          </Link>

          <Button variant="secondary" size="sm" onClick={handleExportCSV}>
            <Download className="w-3.5 h-3.5 mr-1 text-text-secondary" />
            <span>Export CSV</span>
          </Button>

          <Link href="/invoices/new">
            <Button size="sm">
              <Plus className="w-4 h-4 mr-1" />
              <span>Create New Invoice</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <Card className="p-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-text-muted absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by invoice number, PO, or client..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-surface-subtle border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {[
              { id: "ALL", label: "All", count: counts.all },
              { id: "DRAFT", label: "Draft", count: counts.draft },
              { id: "SENT", label: "Sent", count: counts.sent },
              { id: "PAID", label: "Paid", count: counts.paid },
              { id: "OVERDUE", label: "Overdue", count: counts.overdue },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  statusFilter === tab.id
                    ? "bg-brand-primary text-white"
                    : "bg-surface-subtle text-text-secondary hover:bg-border-light"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    statusFilter === tab.id ? "bg-white/20 text-white" : "bg-border-light text-text-muted"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Invoices Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
              <tr>
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    checked={invoices.length > 0 && selectedIds.length === invoices.length}
                    onChange={toggleSelectAll}
                    className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                  />
                </th>
                <th className="p-3">Invoice No.</th>
                <th className="p-3">Client</th>
                <th className="p-3">Issue Date</th>
                <th className="p-3">Due Date</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-text-muted">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto text-brand-primary mb-2" />
                    <span>Loading invoices...</span>
                  </td>
                </tr>
              ) : invoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-12 text-center">
                    <div className="max-w-md mx-auto space-y-3">
                      <FileText className="w-8 h-8 text-text-muted mx-auto" />
                      <h3 className="text-sm font-bold text-text-primary">
                        No invoices match this filter
                      </h3>
                      <p className="text-xs text-text-secondary">
                        {searchQuery
                          ? "Try searching for a different keyword or resetting filters."
                          : "Create your first customized client tax invoice."}
                      </p>
                      <Link href="/invoices/new">
                        <Button size="sm">
                          <Plus className="w-4 h-4 mr-1" />
                          <span>Create Invoice</span>
                        </Button>
                      </Link>
                    </div>
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => {
                  const isSelected = selectedIds.includes(inv.id);
                  return (
                    <tr
                      key={inv.id}
                      className={`hover:bg-surface-subtle/50 transition-colors ${
                        isSelected ? "bg-brand-light/20" : ""
                      }`}
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(inv.id)}
                          className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                        />
                      </td>

                      <td className="p-3 font-semibold text-text-primary">
                        <button
                          type="button"
                          onClick={() => setViewInvoice(inv)}
                          className="hover:text-brand-primary hover:underline text-left"
                        >
                          {inv.invoiceNumber}
                        </button>
                        {inv.poNumber && (
                          <span className="block text-[10px] text-text-muted">PO: {inv.poNumber}</span>
                        )}
                      </td>

                      <td className="p-3">
                        <div className="flex items-center gap-1.5 font-medium text-text-primary">
                          <Building className="w-3.5 h-3.5 text-text-muted" />
                          <span>{inv.client.name}</span>
                        </div>
                        {inv.client.email && (
                          <span className="block text-[10px] text-text-muted">{inv.client.email}</span>
                        )}
                      </td>

                      <td className="p-3 text-text-secondary">
                        {new Date(inv.invoiceDate).toLocaleDateString()}
                      </td>

                      <td className="p-3 text-text-secondary">
                        {new Date(inv.dueDate).toLocaleDateString()}
                      </td>

                      <td className="p-3 text-right font-bold text-text-primary whitespace-nowrap">
                        {inv.currency} {inv.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>

                      <td className="p-3">
                        <select
                          value={inv.status}
                          onChange={(e) => handleStatusChange(inv.id, e.target.value)}
                          className={`text-xs font-semibold px-2 py-0.5 rounded-full border cursor-pointer ${
                            inv.status === "Paid"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : inv.status === "Sent"
                              ? "bg-blue-50 text-blue-700 border-blue-200"
                              : inv.status === "Overdue"
                              ? "bg-amber-50 text-amber-700 border-amber-200"
                              : "bg-gray-100 text-gray-700 border-gray-200"
                          }`}
                        >
                          <option value="Draft">Draft</option>
                          <option value="Sent">Sent</option>
                          <option value="Paid">Paid</option>
                          <option value="Overdue">Overdue</option>
                        </select>
                        {inv.fulfillmentStatus === "FULFILLED" && (
                          <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                            ✓ Fulfilled
                          </span>
                        )}
                        {inv.fulfillmentStatus === "REVERSED" && (
                          <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-semibold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full border border-purple-200">
                            ↺ Reversed
                          </span>
                        )}
                      </td>

                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setViewInvoice(inv)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Quick View Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDownloadPDF(inv)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Download PDF"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>

                          <Link href={`/invoices/new?edit=${inv.id}`}>
                            <button
                              type="button"
                              className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                              title="Edit Invoice"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          </Link>

                          <button
                            type="button"
                            onClick={() => handleDuplicate(inv.id)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Duplicate Invoice"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDelete(inv.id, inv.invoiceNumber)}
                            className="p-1.5 rounded text-text-muted hover:text-red-600 hover:bg-red-50"
                            title="Delete Invoice"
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

      {/* Detailed Invoice Slide-over Preview Drawer */}
      {viewInvoice && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setViewInvoice(null)}
          />

          <div className="relative w-full max-w-2xl bg-white shadow-2xl h-full flex flex-col z-10 overflow-y-auto">
            {/* Drawer Header */}
            <div className="p-5 border-b border-border-light flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2.5">
                <FileText className="w-5 h-5 text-brand-primary" />
                <div>
                  <h3 className="text-base font-bold text-text-primary">
                    Invoice {viewInvoice.invoiceNumber}
                  </h3>
                  <span className="text-xs text-text-secondary">
                    Issued to {viewInvoice.client.name}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleDownloadPDF(viewInvoice)}
                  className="text-xs"
                >
                  <Download className="w-3.5 h-3.5 mr-1" />
                  <span>Download PDF</span>
                </Button>

                <Link href={`/invoices/new?edit=${viewInvoice.id}`}>
                  <Button size="sm" variant="secondary" className="text-xs">
                    <Edit2 className="w-3.5 h-3.5 mr-1" />
                    <span>Edit</span>
                  </Button>
                </Link>

                <button
                  onClick={() => setViewInvoice(null)}
                  className="p-1.5 text-text-muted hover:text-text-primary"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Drawer Document Body */}
            <div className="p-6 space-y-6">
              {/* Header Box */}
              <div className="grid grid-cols-2 gap-4 pb-4 border-b border-border-light">
                <div>
                  {businessProfile?.logoUrl && (
                    <div className="mb-2.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={businessProfile.logoUrl}
                        alt="Business Logo"
                        className="h-10 max-w-[140px] object-contain rounded border border-border-light bg-white p-1"
                      />
                    </div>
                  )}
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted block">
                    Billed By
                  </span>
                  <p className="text-sm font-bold text-text-primary mt-1">
                    {businessProfile?.name || "Amnay all"}
                  </p>
                  <p className="text-xs text-text-secondary">
                    {businessProfile?.city}, {businessProfile?.country}
                  </p>
                  {businessProfile?.taxId && (
                    <p className="text-xs text-text-secondary">Tax ID: {businessProfile.taxId}</p>
                  )}
                </div>

                <div className="text-right">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted block">
                    Billed To
                  </span>
                  <p className="text-sm font-bold text-text-primary mt-1">{viewInvoice.client.name}</p>
                  <p className="text-xs text-text-secondary">
                    {viewInvoice.client.email || viewInvoice.client.phone || "No contact info"}
                  </p>
                  {viewInvoice.client.city && (
                    <p className="text-xs text-text-secondary">
                      {viewInvoice.client.city}, {viewInvoice.client.country}
                    </p>
                  )}
                </div>
              </div>

              {/* Dates & Status */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-surface-subtle p-3 rounded-lg text-xs">
                <div>
                  <span className="text-text-muted block">Invoice Date</span>
                  <span className="font-semibold text-text-primary">
                    {new Date(viewInvoice.invoiceDate).toLocaleDateString()}
                  </span>
                </div>

                <div>
                  <span className="text-text-muted block">Payment Due</span>
                  <span className="font-semibold text-text-primary">
                    {new Date(viewInvoice.dueDate).toLocaleDateString()}
                  </span>
                </div>

                <div>
                  <span className="text-text-muted block">Payment Status</span>
                  <Badge
                    variant={
                      viewInvoice.status === "Paid"
                        ? "success"
                        : viewInvoice.status === "Sent"
                        ? "info"
                        : "default"
                    }
                  >
                    {viewInvoice.status}
                  </Badge>
                </div>

                <div>
                  <span className="text-text-muted block">Fulfillment</span>
                  <Badge
                    variant={
                      fulfillmentData?.fulfillmentStatus === "FULFILLED"
                        ? "success"
                        : fulfillmentData?.fulfillmentStatus === "REVERSED"
                        ? "warning"
                        : "default"
                    }
                  >
                    {fulfillmentData?.fulfillmentStatus || "UNFULFILLED"}
                  </Badge>
                </div>

                <div>
                  <span className="text-text-muted block">Sales Returns</span>
                  <Badge
                    variant={
                      viewInvoice.returnStatus === "FULLY RETURNED"
                        ? "warning"
                        : viewInvoice.returnStatus === "PARTIALLY RETURNED"
                        ? "info"
                        : "default"
                    }
                  >
                    {viewInvoice.returnStatus || "NOT RETURNED"}
                  </Badge>
                </div>

                <div>
                  <span className="text-text-muted block">Credit Notes</span>
                  <Badge
                    variant={
                      viewInvoice.creditStatus === "FULLY CREDITED"
                        ? "warning"
                        : viewInvoice.creditStatus === "PARTIALLY CREDITED"
                        ? "info"
                        : "default"
                    }
                  >
                    {viewInvoice.creditStatus || "NOT CREDITED"}
                  </Badge>
                  {typeof viewInvoice.totalCreditedAmount === "number" && viewInvoice.totalCreditedAmount > 0 && (
                    <span className="text-[10px] text-text-muted block mt-0.5 font-medium">
                      {viewInvoice.currency} {viewInvoice.totalCreditedAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / {viewInvoice.currency} {viewInvoice.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  )}
                </div>

                <div>
                  <span className="text-text-muted block">Cash Refunds</span>
                  <Badge
                    variant={
                      viewInvoice.refundStatus === "FULLY REFUNDED"
                        ? "danger"
                        : viewInvoice.refundStatus === "PARTIALLY REFUNDED"
                        ? "warning"
                        : "default"
                    }
                  >
                    {viewInvoice.refundStatus || "NOT REFUNDED"}
                  </Badge>
                  {typeof viewInvoice.totalRefundedAmount === "number" && viewInvoice.totalRefundedAmount > 0 && (
                    <span className="text-[10px] text-text-muted block mt-0.5 font-medium">
                      {viewInvoice.currency} {viewInvoice.totalRefundedAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / {viewInvoice.currency} {viewInvoice.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  )}
                </div>
              </div>

              {/* Items Table */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-text-muted mb-2">
                  Line Items
                </h4>
                <div className="border border-border-neutral rounded-lg overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-surface-subtle text-text-secondary border-b border-border-neutral">
                      <tr>
                        <th className="p-2.5">Item</th>
                        <th className="p-2.5 text-center">Qty</th>
                        <th className="p-2.5 text-right">Rate</th>
                        <th className="p-2.5 text-center">Tax</th>
                        <th className="p-2.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-light">
                      {viewInvoice.items.map((it) => (
                        <tr key={it.id}>
                          <td className="p-2.5 font-medium text-text-primary">{it.description}</td>
                          <td className="p-2.5 text-center text-text-secondary">
                            {it.quantity} {it.unit}
                          </td>
                          <td className="p-2.5 text-right text-text-secondary">
                            {viewInvoice.currency} {it.rate.toLocaleString()}
                          </td>
                          <td className="p-2.5 text-center text-text-secondary">{it.taxRate}%</td>
                          <td className="p-2.5 text-right font-semibold text-text-primary">
                            {viewInvoice.currency} {it.amount.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Inventory & Sales Fulfillment Card */}
              <div className="bg-white border border-border-neutral rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Package className="w-4 h-4 text-brand-primary" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                      Inventory Fulfillment
                    </h4>
                  </div>
                  <Badge
                    variant={
                      fulfillmentData?.fulfillmentStatus === "FULFILLED"
                        ? "success"
                        : fulfillmentData?.fulfillmentStatus === "REVERSED"
                        ? "warning"
                        : "default"
                    }
                  >
                    {fulfillmentData?.fulfillmentStatus || "UNFULFILLED"}
                  </Badge>
                </div>

                {fulfillmentLoading ? (
                  <div className="py-4 text-center text-xs text-text-muted flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-brand-primary" />
                    <span>Checking inventory levels...</span>
                  </div>
                ) : fulfillmentData ? (
                  <div className="space-y-3 text-xs">
                    {/* Warehouse Selector when Unfulfilled or Reversed (Eligible for Fulfillment / Re-fulfillment) */}
                    {(fulfillmentData.fulfillmentStatus === "UNFULFILLED" ||
                      fulfillmentData.fulfillmentStatus === "REVERSED") && (
                      <div className="bg-surface-subtle p-3 rounded-lg border border-border-light space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] font-semibold text-text-secondary flex items-center gap-1.5">
                            <Building className="w-3.5 h-3.5 text-brand-primary" />
                            Dispatch Source Warehouse:
                          </label>
                          {selectedWarehouse?.isDefault && (
                            <span className="text-[10px] text-purple-700 font-medium bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200">
                              Default Facility
                            </span>
                          )}
                        </div>
                        {fulfillmentWarehouses.length > 0 ? (
                          <select
                            value={selectedWarehouseId || selectedWarehouse?.id || ""}
                            onChange={(e) => {
                              setSelectedWarehouseId(e.target.value);
                              fetchFulfillmentData(viewInvoice.id, e.target.value);
                            }}
                            className="text-xs border border-border-neutral rounded px-2.5 py-1.5 bg-white w-full focus:outline-none focus:ring-1 focus:ring-brand-primary font-medium"
                          >
                            {fulfillmentWarehouses.map((w: any) => (
                              <option key={w.id} value={w.id}>
                                {w.name} {w.code ? `(${w.code})` : ""} {w.isDefault ? "• Default Facility" : ""}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <p className="text-[11px] text-amber-700 italic">
                            Loading warehouse facilities...
                          </p>
                        )}
                        <p className="text-[10px] text-text-muted">
                          Stock deductions and physical fulfillment will be credited exclusively from this facility.
                        </p>
                      </div>
                    )}

                    {/* Item stock check table */}
                    {fulfillmentData.items && fulfillmentData.items.length > 0 && (
                      <div className="border border-border-light rounded-md overflow-hidden">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-surface-subtle text-text-secondary border-b border-border-light">
                            <tr>
                              <th className="p-2">Catalog Product</th>
                              <th className="p-2 text-center">Req Qty</th>
                              <th className="p-2 text-center">Global Stock</th>
                              <th className="p-2 text-center text-purple-800">
                                {fulfillmentData.fulfillmentStatus === "FULFILLED"
                                  ? `Dispatched (${fulfillmentData.fulfillmentWarehouseName || "Warehouse"})`
                                  : `Wh Stock (${selectedWarehouse?.code || selectedWarehouse?.name || "Facility"})`}
                              </th>
                              <th className="p-2 text-right">Stock Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border-light">
                            {fulfillmentData.items.map((it: any) => (
                              <tr key={it.itemId}>
                                <td className="p-2 font-medium text-text-primary">
                                  {it.productName}
                                  {it.sku && <span className="block text-[10px] text-text-muted font-mono">{it.sku}</span>}
                                </td>
                                <td className="p-2 text-center font-semibold">{it.requestedQty} {it.unit}</td>
                                <td className="p-2 text-center font-mono">
                                  {it.isTrackable ? `${it.availableStock} ${it.unit}` : "N/A (Custom)"}
                                </td>
                                <td className="p-2 text-center font-mono text-purple-700 font-semibold">
                                  {it.isTrackable && it.warehouseStock !== undefined ? `${it.warehouseStock} ${it.unit}` : "—"}
                                </td>
                                <td className="p-2 text-right">
                                  {!it.isTrackable ? (
                                    <span className="text-text-muted text-[10px]">Non-stock item</span>
                                  ) : it.sufficient ? (
                                    <span className="text-emerald-600 font-semibold text-[10px]">✓ In Stock</span>
                                  ) : (
                                    <span className="text-rose-600 font-semibold text-[10px]">
                                      ⚠ Insufficient ({it.warehouseStock !== undefined ? `${it.warehouseStock} in ${selectedWarehouse?.code || selectedWarehouse?.name || "wh"}` : `${it.availableStock} global`})
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Status alerts */}
                    {fulfillmentData.fulfillmentStatus === "FULFILLED" && (
                      <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-xs flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold">Inventory Dispatched & Stock Deducted</p>
                          <p className="text-[11px] text-emerald-700 mt-0.5">
                            Fulfilled on {new Date(fulfillmentData.fulfilledAt).toLocaleString()}. Dispatched from:{" "}
                            <span className="font-bold underline">
                              {fulfillmentData.fulfillmentWarehouseName || (fulfillmentData.fulfillmentWarehouseId ? "Warehouse" : "Legacy Fulfillment")}
                            </span>
                            . Quantities have been deducted from location stock.
                          </p>
                        </div>
                      </div>
                    )}

                    {fulfillmentData.fulfillmentStatus === "REVERSED" && (
                      <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg text-purple-800 text-xs flex items-start gap-2">
                        <RotateCcw className="w-4 h-4 text-purple-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold">Fulfillment Reversed & Restocked</p>
                          <p className="text-[11px] text-purple-700 mt-0.5">
                            Reversed on {new Date(fulfillmentData.reversedAt).toLocaleString()}. Compensating movements returned units to on-hand inventory.
                          </p>
                        </div>
                      </div>
                    )}

                    {(fulfillmentData.fulfillmentStatus === "UNFULFILLED" ||
                      fulfillmentData.fulfillmentStatus === "REVERSED") &&
                      fulfillmentData.reasonNotFulfillable && (
                        <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-[11px] flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>{fulfillmentData.reasonNotFulfillable}</span>
                        </div>
                      )}

                    {/* Actions */}
                    <div className="pt-2 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                      <Link href="/inventory" className="text-[11px] text-brand-primary hover:underline">
                        View Product Catalog & Stock Movements →
                      </Link>

                      <div className="flex items-center gap-2">
                        {(fulfillmentData.fulfillmentStatus === "UNFULFILLED" ||
                          fulfillmentData.fulfillmentStatus === "REVERSED") && (
                          <Button
                            size="sm"
                            disabled={actionProcessing || !fulfillmentData.canFulfill}
                            onClick={handleOpenFulfillModal}
                            className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                            title={
                              !fulfillmentData.canFulfill
                                ? fulfillmentData.reasonNotFulfillable ||
                                  "Insufficient stock in selected warehouse"
                                : fulfillmentData.fulfillmentStatus === "REVERSED"
                                ? "Re-fulfill invoice & deduct stock"
                                : "Confirm fulfillment & deduct stock"
                            }
                          >
                            <Package className="w-3.5 h-3.5 mr-1" />
                            <span>
                              {fulfillmentData.fulfillmentStatus === "REVERSED"
                                ? "Re-fulfill Invoice & Deduct Stock"
                                : "Confirm Fulfillment & Deduct Stock"}
                            </span>
                          </Button>
                        )}

                        {fulfillmentData.canReverse && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={actionProcessing}
                            onClick={handleOpenReverseModal}
                            className="text-xs border-purple-300 text-purple-700 hover:bg-purple-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5 mr-1" />
                            <span>Reverse Fulfillment & Restock</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Totals Summary */}
              <div className="space-y-2 bg-surface-subtle/60 p-4 rounded-lg border border-border-neutral max-w-xs ml-auto text-xs">
                <div className="flex justify-between text-text-secondary">
                  <span>Subtotal:</span>
                  <span>
                    {viewInvoice.currency} {viewInvoice.subtotal.toLocaleString()}
                  </span>
                </div>

                {viewInvoice.discountTotal > 0 && (
                  <div className="flex justify-between text-text-secondary">
                    <span>Discount:</span>
                    <span>
                      - {viewInvoice.currency} {viewInvoice.discountTotal.toLocaleString()}
                    </span>
                  </div>
                )}

                <div className="flex justify-between text-text-secondary">
                  <span>Tax (VAT):</span>
                  <span>
                    + {viewInvoice.currency} {viewInvoice.taxTotal.toLocaleString()}
                  </span>
                </div>

                <div className="pt-2 border-t border-border-neutral flex justify-between text-sm font-bold text-text-primary">
                  <span>Total Amount:</span>
                  <span className="text-brand-primary">
                    {viewInvoice.currency} {viewInvoice.total.toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Notes & Terms */}
              {(viewInvoice.notes || viewInvoice.terms) && (
                <div className="space-y-2 pt-3 border-t border-border-light text-xs text-text-secondary">
                  {viewInvoice.notes && (
                    <div>
                      <span className="font-semibold text-text-primary block">Notes:</span>
                      <p>{viewInvoice.notes}</p>
                    </div>
                  )}
                  {viewInvoice.terms && (
                    <div className="mt-1">
                      <span className="font-semibold text-text-primary block">Terms:</span>
                      <p>{viewInvoice.terms}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: APPLICATION FULFILLMENT CONFIRMATION ================= */}
      {isFulfillModalOpen && viewInvoice && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-xl p-6 space-y-4 text-xs animate-in fade-in zoom-in-95">
            {/* Header */}
            <div className="flex items-center justify-between border-b pb-3 border-border-light">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-text-primary">
                    {fulfillmentData?.fulfillmentStatus === "REVERSED"
                      ? "Confirm Invoice Re-fulfillment (New Cycle)"
                      : "Confirm Inventory Fulfillment"}
                  </h2>
                  <p className="text-[11px] text-text-secondary">
                    Invoice <span className="font-semibold text-text-primary">{viewInvoice.invoiceNumber}</span> • Customer: <span className="font-semibold text-text-primary">{viewInvoice.client?.name || "Customer"}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsFulfillModalOpen(false)}
                className="text-text-muted hover:text-text-primary p-1 rounded-md hover:bg-surface-subtle"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Warehouse Selector in Modal */}
            <div className="space-y-1.5 bg-surface-subtle p-3 rounded-lg border border-border-light">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5 text-brand-primary" />
                  Dispatch Source Warehouse <span className="text-rose-500">*</span>
                </label>
                {selectedWarehouse?.isDefault && (
                  <span className="bg-purple-100 text-purple-700 font-semibold text-[10px] px-2 py-0.5 rounded border border-purple-200">
                    Primary Default
                  </span>
                )}
              </div>
              <p className="text-[11px] text-text-muted">
                Select the physical storage location from which stock quantities will be dispatched and deducted.
              </p>
              <select
                value={selectedWarehouseId || selectedWarehouse?.id || ""}
                onChange={(e) => {
                  setSelectedWarehouseId(e.target.value);
                  fetchFulfillmentData(viewInvoice.id, e.target.value);
                }}
                className="text-xs border border-border-neutral rounded-md px-3 py-2 bg-white w-full focus:outline-none focus:ring-2 focus:ring-brand-primary font-medium"
              >
                {fulfillmentWarehouses.map((w: any) => (
                  <option key={w.id} value={w.id}>
                    {w.name} {w.code ? `(${w.code})` : ""} {w.isDefault ? "• Default Facility" : ""}
                  </option>
                ))}
              </select>
              {selectedWarehouse && (
                <div className="text-[11px] text-text-secondary flex items-center justify-between pt-1">
                  <span>Location: <span className="font-medium text-text-primary">{selectedWarehouse.city ? `${selectedWarehouse.city}, ` : ""}{selectedWarehouse.country || "Morocco"}</span></span>
                  <span className="font-mono text-text-muted">Code: {selectedWarehouse.code || "—"}</span>
                </div>
              )}
            </div>

            {/* Stock Availability Breakdown */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-text-secondary text-[11px]">Physical Stock Availability</span>
                <span className="text-[10px] text-text-muted">
                  Location: <span className="font-semibold text-purple-700">{selectedWarehouse?.name || "Selected Facility"}</span>
                </span>
              </div>

              <div className="border border-border-light rounded-md overflow-hidden">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-surface-subtle text-text-secondary border-b border-border-light">
                    <tr>
                      <th className="p-2">Product</th>
                      <th className="p-2 text-center">Req Qty</th>
                      <th className="p-2 text-center text-purple-900 font-semibold">
                        Wh Stock ({selectedWarehouse?.code || selectedWarehouse?.name || "Loc"})
                      </th>
                      <th className="p-2 text-center">Global Stock</th>
                      <th className="p-2 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-light">
                    {fulfillmentData?.items?.map((it: any) => (
                      <tr key={it.itemId}>
                        <td className="p-2 font-medium text-text-primary">
                          <div className="flex items-center gap-1.5">
                            <span>{it.productName}</span>
                            {it.trackingMode && it.trackingMode !== "NONE" && (
                              <span className={`text-[10px] px-1.5 py-0.2 rounded font-semibold border ${
                                it.trackingMode === "SERIAL"
                                  ? "bg-purple-50 text-purple-700 border-purple-200"
                                  : "bg-blue-50 text-blue-700 border-blue-200"
                              }`}>
                                {it.trackingMode}
                              </span>
                            )}
                          </div>
                          {it.sku && <span className="block text-[10px] text-text-muted font-mono">{it.sku}</span>}

                          {/* BATCH selector */}
                          {it.trackingMode === "BATCH" && it.productId && (
                            <div className="mt-1.5 p-1.5 bg-blue-50/70 border border-blue-200 rounded text-xs">
                              <label className="block text-[10px] font-semibold text-blue-900 mb-0.5">
                                Select Lot / Batch (FEFO):
                              </label>
                              <select
                                value={lineItemTracking[it.productId]?.batchId || ""}
                                onChange={(e) => {
                                  const batchId = e.target.value;
                                  setLineItemTracking({
                                    ...lineItemTracking,
                                    [it.productId]: { batchId, quantity: it.requestedQty },
                                  });
                                }}
                                className="w-full text-[11px] p-1 border border-blue-300 rounded bg-white text-gray-800 focus:outline-none"
                              >
                                <option value="">-- Choose Batch --</option>
                                {(it.availableBatches || []).map((b: any) => (
                                  <option key={b.id} value={b.id} disabled={b.isExpired}>
                                    {b.lotNumber} ({b.quantity} avail) {b.expirationDate ? `exp: ${new Date(b.expirationDate).toISOString().slice(0, 10)}` : ""} {b.isExpired ? "[EXPIRED - BLOCKED]" : ""}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          {/* SERIAL selector */}
                          {it.trackingMode === "SERIAL" && it.productId && (
                            <div className="mt-1.5 p-1.5 bg-purple-50/70 border border-purple-200 rounded text-xs">
                              <label className="block text-[10px] font-semibold text-purple-900 mb-0.5">
                                Select Serials ({((lineItemTracking[it.productId]?.serialIds || []).length)} / {it.requestedQty}):
                              </label>
                              <div className="max-h-20 overflow-y-auto border border-purple-200 rounded p-1 bg-white space-y-1">
                                {(it.availableSerials || []).length === 0 ? (
                                  <span className="text-[10px] text-rose-600 block">No available serials in this warehouse</span>
                                ) : (
                                  (it.availableSerials || []).map((s: any) => {
                                    const currentSelected = lineItemTracking[it.productId]?.serialIds || [];
                                    const isChecked = currentSelected.includes(s.id);
                                    return (
                                      <label key={s.id} className="flex items-center gap-1.5 text-[10px] font-mono cursor-pointer hover:bg-purple-50/50 p-0.5 rounded">
                                        <input
                                          type="checkbox"
                                          checked={isChecked}
                                          onChange={(e) => {
                                            let updatedSerials: string[];
                                            if (e.target.checked) {
                                              updatedSerials = [...currentSelected, s.id];
                                            } else {
                                              updatedSerials = currentSelected.filter((id) => id !== s.id);
                                            }
                                            setLineItemTracking({
                                              ...lineItemTracking,
                                              [it.productId]: { serialIds: updatedSerials },
                                            });
                                          }}
                                          className="rounded text-purple-600 focus:ring-purple-500"
                                        />
                                        <span>{s.serialNumber}</span>
                                      </label>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="p-2 text-center font-semibold">{it.requestedQty} {it.unit}</td>
                        <td className={`p-2 text-center font-mono font-bold ${
                          !it.isTrackable
                            ? "text-text-muted"
                            : (it.warehouseStock !== undefined && it.warehouseStock >= it.requestedQty)
                            ? "text-emerald-700"
                            : "text-rose-600 bg-rose-50/50"
                        }`}>
                          {it.isTrackable && it.warehouseStock !== undefined ? `${it.warehouseStock} ${it.unit}` : "—"}
                        </td>
                        <td className="p-2 text-center font-mono text-text-secondary">
                          {it.isTrackable ? `${it.availableStock} ${it.unit}` : "N/A"}
                        </td>
                        <td className="p-2 text-right">
                          {!it.isTrackable ? (
                            <span className="text-text-muted text-[10px]">Non-stock</span>
                          ) : it.sufficient ? (
                            <span className="text-emerald-600 font-semibold text-[10px]">✓ In Stock</span>
                          ) : (
                            <span className="text-rose-600 font-semibold text-[10px]">⚠ Insufficient</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Warnings if insufficient */}
            {fulfillmentData && !fulfillmentData.canFulfill && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-[11px] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Cannot fulfill from this warehouse</p>
                  <p className="text-[11px] text-rose-700 mt-0.5">
                    {fulfillmentData.reasonNotFulfillable || `Insufficient stock in "${selectedWarehouse?.name || "selected warehouse"}". Please select another warehouse with available inventory or restock.`}
                  </p>
                </div>
              </div>
            )}

            {/* Audit Confirmation Note */}
            {fulfillmentData?.canFulfill && (
              <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-md text-[11px] text-blue-800">
                ✓ Confirming will deduct required quantities directly from <strong>{selectedWarehouse?.name}</strong> and create an audit-compliant OUT movement in the stock ledger.
              </div>
            )}

            {/* Footer Buttons */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-light">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsFulfillModalOpen(false)}
                disabled={actionProcessing}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={executeFulfill}
                disabled={actionProcessing || !fulfillmentData?.canFulfill || !selectedWarehouseId}
                className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
              >
                {actionProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Package className="w-3.5 h-3.5 mr-1.5" />}
                <span>
                  {fulfillmentData?.fulfillmentStatus === "REVERSED"
                    ? "Confirm Re-fulfillment & Deduct Stock"
                    : "Confirm Fulfillment & Deduct Stock"}
                </span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: APPLICATION REVERSAL CONFIRMATION ================= */}
      {isReverseModalOpen && viewInvoice && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md p-6 space-y-4 text-xs animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b pb-3 border-border-light">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center shrink-0">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-text-primary">
                    Reverse Fulfillment & Restock
                  </h2>
                  <p className="text-[11px] text-text-secondary">
                    Invoice <span className="font-semibold text-text-primary">{viewInvoice.invoiceNumber}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsReverseModalOpen(false)}
                className="text-text-muted hover:text-text-primary p-1 rounded-md hover:bg-surface-subtle"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg text-purple-900 text-xs space-y-1">
              <p className="font-semibold">Restoration Target:</p>
              <p className="text-[11px]">
                Stock will be restored directly back to original dispatch facility:{" "}
                <span className="font-bold underline">
                  {fulfillmentData?.fulfillmentWarehouseName || "Original Warehouse"}
                </span>
                .
              </p>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-text-primary">
                Reversal Reason (Optional)
              </label>
              <input
                type="text"
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="e.g. Order cancellation, dispatch error, customer return"
                className="w-full text-xs border border-border-neutral rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-brand-primary"
              >
              </input>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-light">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsReverseModalOpen(false)}
                disabled={actionProcessing}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={executeReverse}
                disabled={actionProcessing}
                className="text-xs bg-purple-600 hover:bg-purple-700 text-white"
              >
                {actionProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <RotateCcw className="w-3.5 h-3.5 mr-1.5" />}
                Confirm Reversal & Restock
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
