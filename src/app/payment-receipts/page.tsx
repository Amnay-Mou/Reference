"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  FileCheck2,
  Plus,
  Search,
  Filter,
  Download,
  Trash2,
  Edit2,
  X,
  Building,
  Calendar,
  DollarSign,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Eye,
  FileText,
  CreditCard,
  Receipt,
  ArrowRight,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { generatePaymentReceiptPDF } from "@/lib/pdf-generator";

interface ClientOption {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  taxId: string | null;
  address: string | null;
  city: string | null;
  country: string;
}

interface InvoiceOption {
  id: string;
  invoiceNumber: string;
  clientId: string;
  total: number;
  paidAmount: number;
  status: string;
  currency: string;
  invoiceDate: string;
}

interface PaymentReceipt {
  id: string;
  receiptNumber: string;
  clientId: string;
  invoiceId: string | null;
  paymentDate: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  reference: string | null;
  notes: string | null;
  createdAt: string;
  client: ClientOption;
  invoice: InvoiceOption | null;
}

interface SummaryData {
  totalReceived: number;
  count: number;
  currency: string;
}

const PAYMENT_METHODS = [
  "Bank Transfer",
  "Credit Card",
  "Cash",
  "Cheque",
  "Direct Debit",
];

function PaymentReceiptsContent() {
  const searchParams = useSearchParams();
  const urlInvoiceId = searchParams.get("invoiceId");
  const urlClientId = searchParams.get("clientId");
  const urlRecordNew = searchParams.get("recordNew");

  const [receipts, setReceipts] = useState<PaymentReceipt[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [invoices, setInvoices] = useState<InvoiceOption[]>([]);
  const [businessProfile, setBusinessProfile] = useState<any>(null);

  const [summary, setSummary] = useState<SummaryData>({
    totalReceived: 0,
    count: 0,
    currency: "MAD",
  });

  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [methodFilter, setMethodFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Drawer states
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [viewDrawerOpen, setViewDrawerOpen] = useState(false);
  const [editingReceipt, setEditingReceipt] = useState<PaymentReceipt | null>(null);
  const [viewReceipt, setViewReceipt] = useState<PaymentReceipt | null>(null);

  // Form state
  const [formData, setFormData] = useState({
    receiptNumber: "",
    clientId: "",
    invoiceId: "",
    paymentDate: new Date().toISOString().split("T")[0],
    amount: "",
    currency: "MAD",
    paymentMethod: "Bank Transfer",
    reference: "",
    notes: "",
  });

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fetchReceipts = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (searchQuery) params.set("q", searchQuery);
      if (methodFilter !== "ALL") params.set("paymentMethod", methodFilter);
      if (urlClientId) params.set("clientId", urlClientId);
      if (urlInvoiceId) params.set("invoiceId", urlInvoiceId);

      const [rRes, cRes, iRes, bRes] = await Promise.all([
        fetch(`/api/payment-receipts?${params.toString()}`),
        fetch("/api/clients"),
        fetch("/api/invoices"),
        fetch("/api/business"),
      ]);

      const rJson = await rRes.json();
      const cJson = await cRes.json();
      const iJson = await iRes.json();
      const bJson = await bRes.json();

      if (rJson.success) {
        setReceipts(rJson.data);
        if (rJson.summary) setSummary(rJson.summary);
      }
      if (cJson.success) setClients(cJson.data);
      if (iJson.success) setInvoices(iJson.data);
      if (bJson.success) setBusinessProfile(bJson.data);
    } catch (err) {
      console.error("Failed to load payment receipts:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReceipts();
  }, [searchQuery, methodFilter, urlClientId, urlInvoiceId]);

  useEffect(() => {
    if (urlRecordNew === "true") {
      openCreateDrawer(urlClientId || undefined, urlInvoiceId || undefined);
    }
  }, [urlRecordNew, urlClientId, urlInvoiceId]);

  const openCreateDrawer = async (presetClientId?: string, presetInvoiceId?: string) => {
    setEditingReceipt(null);
    setErrorMsg(null);

    let nextNumber = "PR-00001";
    try {
      const res = await fetch("/api/payment-receipts?action=next-number");
      const json = await res.json();
      if (json.success && json.nextNumber) nextNumber = json.nextNumber;
    } catch (e) {
      console.error("Error fetching next receipt number:", e);
    }

    const businessDefaultCurrency = businessProfile?.currency || "MAD";
    let defaultClientId = presetClientId || "";
    let defaultAmount = "";
    let initialCurrency = businessDefaultCurrency;

    if (presetInvoiceId) {
      let matchedInv = invoices.find((i) => i.id === presetInvoiceId);
      if (!matchedInv) {
        try {
          const invRes = await fetch(`/api/invoices?id=${presetInvoiceId}`);
          const invJson = await invRes.json();
          if (invJson.success && invJson.data) {
            matchedInv = invJson.data;
          }
        } catch {}
      }
      if (matchedInv) {
        defaultClientId = matchedInv.clientId;
        const balance = Math.max(0, matchedInv.total - (matchedInv.paidAmount || 0));
        defaultAmount = balance > 0 ? String(balance) : String(matchedInv.total);
        initialCurrency = matchedInv.currency || businessDefaultCurrency;
      }
    }

    setFormData({
      receiptNumber: nextNumber,
      clientId: defaultClientId,
      invoiceId: presetInvoiceId || "",
      paymentDate: new Date().toISOString().split("T")[0],
      amount: defaultAmount,
      currency: initialCurrency,
      paymentMethod: "Bank Transfer",
      reference: "",
      notes: "Payment acknowledged with thanks.",
    });

    setDrawerOpen(true);
  };

  const openEditDrawer = (receipt: PaymentReceipt) => {
    setEditingReceipt(receipt);
    setErrorMsg(null);
    setFormData({
      receiptNumber: receipt.receiptNumber,
      clientId: receipt.clientId,
      invoiceId: receipt.invoiceId || "",
      paymentDate: new Date(receipt.paymentDate).toISOString().split("T")[0],
      amount: String(receipt.amount),
      currency: receipt.currency,
      paymentMethod: receipt.paymentMethod,
      reference: receipt.reference || "",
      notes: receipt.notes || "",
    });
    setDrawerOpen(true);
  };

  const handleSaveReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const numAmount = Number(formData.amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setErrorMsg("Payment amount must be greater than zero.");
      return;
    }

    if (!formData.clientId) {
      setErrorMsg("Please select a client.");
      return;
    }

    try {
      setSaving(true);
      const method = editingReceipt ? "PUT" : "POST";
      const payload = editingReceipt
        ? { ...formData, id: editingReceipt.id }
        : formData;

      const res = await fetch("/api/payment-receipts", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (json.success) {
        setSuccessMsg(
          editingReceipt
            ? `Receipt ${formData.receiptNumber} updated successfully.`
            : `Payment Receipt ${json.data.receiptNumber} recorded successfully.`
        );
        setTimeout(() => setSuccessMsg(null), 3500);
        setDrawerOpen(false);
        fetchReceipts();
      } else {
        setErrorMsg(json.error || "Failed to save receipt.");
      }
    } catch (err) {
      setErrorMsg("Error communicating with server.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteReceipt = async (id: string, refNum: string) => {
    if (
      !confirm(
        `Are you sure you want to delete payment receipt ${refNum}? The associated invoice balance will be restored.`
      )
    ) {
      return;
    }

    try {
      const res = await fetch(`/api/payment-receipts?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(`Receipt ${refNum} deleted.`);
        setTimeout(() => setSuccessMsg(null), 3000);
        if (viewReceipt?.id === id) setViewDrawerOpen(false);
        fetchReceipts();
      } else {
        setErrorMsg(json.error || "Failed to delete payment receipt.");
      }
    } catch (err) {
      setErrorMsg("Error communicating with server.");
    }
  };

  const handleDownloadPDF = (r: PaymentReceipt) => {
    let invoiceData: any = null;
    if (r.invoice) {
      const remaining = Math.max(0, r.invoice.total - (r.invoice.paidAmount || 0));
      invoiceData = {
        invoiceNumber: r.invoice.invoiceNumber,
        invoiceDate: r.invoice.invoiceDate,
        total: r.invoice.total,
        paidAmount: r.invoice.paidAmount || r.amount,
        remainingBalance: remaining,
      };
    }

    const doc = generatePaymentReceiptPDF({
      receiptNumber: r.receiptNumber,
      paymentDate: r.paymentDate,
      amount: r.amount,
      currency: r.currency,
      paymentMethod: r.paymentMethod,
      reference: r.reference,
      notes: r.notes,
      business: businessProfile || { name: "Amnay all", currency: "MAD" },
      client: r.client,
      invoice: invoiceData,
    });

    doc.save(`Receipt_${r.receiptNumber}.pdf`);
  };

  const handleExportCSV = () => {
    const rows = [
      ["Receipt No.", "Client", "Invoice Ref", "Date", "Payment Method", "Reference", "Amount", "Currency"],
      ...receipts.map((r) => [
        `"${r.receiptNumber}"`,
        `"${r.client.name}"`,
        `"${r.invoice?.invoiceNumber || "General Payment"}"`,
        `"${new Date(r.paymentDate).toLocaleDateString()}"`,
        `"${r.paymentMethod}"`,
        `"${r.reference || ""}"`,
        r.amount,
        `"${r.currency}"`,
      ]),
    ];

    const csvContent =
      "data:text/csv;charset=utf-8," + rows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "refrens_payment_receipts.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === receipts.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(receipts.map((r) => r.id));
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  // Filter client invoices for selection
  const clientInvoices = invoices.filter(
    (i) => i.clientId === formData.clientId
  );

  const selectedInvoice = invoices.find((i) => i.id === formData.invoiceId);
  const selectedInvoiceRemaining = selectedInvoice
    ? Math.max(0, selectedInvoice.total - (selectedInvoice.paidAmount || 0))
    : null;

  return (
    <div className="space-y-5">
      {/* Notifications */}
      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-600 hover:text-emerald-800">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-red-500 hover:text-red-700">
            <X className="w-3.5 h-3.5" />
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
            {urlInvoiceId && (
              <>
                <span>/</span>
                <span className="text-brand-primary font-medium">Filtered by Invoice</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl md:text-2xl font-bold text-text-primary tracking-tight">
              Payment Receipts
            </h1>
            <Badge variant="brand" className="font-semibold">
              {summary.count} Receipts
            </Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Record customer invoice payments, reconcile receivables, and issue official PDF payment vouchers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {urlInvoiceId && (
            <Link href="/payment-receipts">
              <Button variant="secondary" size="sm" className="text-xs">
                <span>Clear Filter</span>
              </Button>
            </Link>
          )}

          <Button variant="secondary" size="sm" onClick={handleExportCSV}>
            <Download className="w-3.5 h-3.5 mr-1 text-text-secondary" />
            <span>Export CSV</span>
          </Button>

          <Button size="sm" onClick={() => openCreateDrawer()}>
            <Plus className="w-4 h-4 mr-1" />
            <span>Record Payment</span>
          </Button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4 border-l-4 border-l-brand-primary">
          <div className="flex items-center justify-between text-xs text-text-secondary mb-1">
            <span>Total Payments Received</span>
            <DollarSign className="w-4 h-4 text-brand-primary" />
          </div>
          <div className="text-xl font-bold text-text-primary">
            {summary.currency}{" "}
            {summary.totalReceived.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="text-[11px] text-text-muted mt-1">
            Cumulative settled customer disbursements
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-emerald-500">
          <div className="flex items-center justify-between text-xs text-text-secondary mb-1">
            <span>Total Receipts Issued</span>
            <FileCheck2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-xl font-bold text-text-primary">
            {summary.count} Receipts
          </div>
          <div className="text-[11px] text-text-muted mt-1">
            Official payment acknowledgements
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-blue-500">
          <div className="flex items-center justify-between text-xs text-text-secondary mb-1">
            <span>Average Payment Size</span>
            <CreditCard className="w-4 h-4 text-blue-500" />
          </div>
          <div className="text-xl font-bold text-text-primary">
            {summary.currency}{" "}
            {(summary.count > 0 ? summary.totalReceived / summary.count : 0).toLocaleString(
              undefined,
              { minimumFractionDigits: 2, maximumFractionDigits: 2 }
            )}
          </div>
          <div className="text-[11px] text-text-muted mt-1">
            Average transaction settlement amount
          </div>
        </Card>
      </div>

      {/* Search & Filter Toolbar */}
      <Card className="p-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-text-muted absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search receipts by ref, client, or invoice..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-surface-subtle border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto">
            <span className="text-xs text-text-muted">Method:</span>
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="h-8 px-2.5 text-xs bg-surface-subtle border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
            >
              <option value="ALL">All Methods</option>
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {/* Receipts Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
              <tr>
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    checked={receipts.length > 0 && selectedIds.length === receipts.length}
                    onChange={toggleSelectAll}
                    className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                  />
                </th>
                <th className="p-3">Receipt No.</th>
                <th className="p-3">Client</th>
                <th className="p-3">Invoice Reference</th>
                <th className="p-3">Date</th>
                <th className="p-3">Payment Method</th>
                <th className="p-3">Reference / Cheque</th>
                <th className="p-3 text-right">Amount Received</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-text-muted">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto text-brand-primary mb-2" />
                    <span>Loading payment receipts...</span>
                  </td>
                </tr>
              ) : receipts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-12 text-center">
                    <div className="max-w-md mx-auto space-y-3">
                      <FileCheck2 className="w-8 h-8 text-text-muted mx-auto" />
                      <h3 className="text-sm font-bold text-text-primary">
                        No payment receipts found
                      </h3>
                      <p className="text-xs text-text-secondary">
                        {searchQuery || methodFilter !== "ALL"
                          ? "Try resetting filters to display all records."
                          : "Record client payments against open invoices to settle balances."}
                      </p>
                      <Button size="sm" onClick={() => openCreateDrawer()}>
                        <Plus className="w-4 h-4 mr-1" />
                        <span>Record First Payment</span>
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : (
                receipts.map((r) => {
                  const isSelected = selectedIds.includes(r.id);
                  return (
                    <tr
                      key={r.id}
                      className={`hover:bg-surface-subtle/50 transition-colors ${
                        isSelected ? "bg-brand-light/20" : ""
                      }`}
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(r.id)}
                          className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                        />
                      </td>

                      <td className="p-3 font-semibold text-text-primary">
                        <button
                          type="button"
                          onClick={() => {
                            setViewReceipt(r);
                            setViewDrawerOpen(true);
                          }}
                          className="hover:text-brand-primary hover:underline text-left"
                        >
                          {r.receiptNumber}
                        </button>
                      </td>

                      <td className="p-3">
                        <div className="font-medium text-text-primary flex items-center gap-1.5">
                          <Building className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
                          <span>{r.client.name}</span>
                        </div>
                        {r.client.email && (
                          <span className="block text-[10px] text-text-muted">
                            {r.client.email}
                          </span>
                        )}
                      </td>

                      <td className="p-3">
                        {r.invoice ? (
                          <div className="flex items-center gap-1.5">
                            <Link
                              href="/invoices"
                              className="font-medium text-brand-primary hover:underline"
                            >
                              {r.invoice.invoiceNumber}
                            </Link>
                            <Badge
                              variant={
                                r.invoice.status === "Paid"
                                  ? "success"
                                  : r.invoice.status === "Partially Paid"
                                  ? "warning"
                                  : "default"
                              }
                            >
                              {r.invoice.status}
                            </Badge>
                          </div>
                        ) : (
                          <span className="text-text-muted font-normal italic">
                            Unallocated / Advance
                          </span>
                        )}
                      </td>

                      <td className="p-3 text-text-secondary whitespace-nowrap">
                        {new Date(r.paymentDate).toLocaleDateString()}
                      </td>

                      <td className="p-3 text-text-secondary whitespace-nowrap">
                        {r.paymentMethod}
                      </td>

                      <td className="p-3 text-text-secondary">
                        {r.reference || "—"}
                      </td>

                      <td className="p-3 text-right font-bold text-text-primary whitespace-nowrap">
                        {r.currency}{" "}
                        {r.amount.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })}
                      </td>

                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setViewReceipt(r);
                              setViewDrawerOpen(true);
                            }}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Quick View Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDownloadPDF(r)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Download Receipt PDF"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditDrawer(r)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Edit Receipt"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteReceipt(r.id, r.receiptNumber)}
                            className="p-1.5 rounded text-text-muted hover:text-red-600 hover:bg-red-50"
                            title="Delete Receipt"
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

      {/* Record / Edit Payment Receipt Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
          />

          <div className="relative w-full max-w-lg bg-white shadow-2xl h-full flex flex-col z-10">
            <div className="p-4 border-b border-border-light flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-text-primary">
                  {editingReceipt ? "Edit Payment Receipt" : "Record Customer Payment"}
                </h3>
                <p className="text-xs text-text-secondary">
                  Reconciles customer receivables and updates invoice settlement status.
                </p>
              </div>
              <button
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-md text-text-muted hover:text-text-primary"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveReceipt} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {errorMsg && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Receipt Number
                  </label>
                  <input
                    type="text"
                    value={formData.receiptNumber}
                    onChange={(e) =>
                      setFormData({ ...formData, receiptNumber: e.target.value })
                    }
                    placeholder="PR-00001"
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary font-mono text-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Payment Date <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.paymentDate}
                    onChange={(e) =>
                      setFormData({ ...formData, paymentDate: e.target.value })
                    }
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-text-primary mb-1">
                  Client <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={formData.clientId}
                  onChange={(e) => {
                    const newClientId = e.target.value;
                    const businessDefaultCurrency = businessProfile?.currency || "MAD";
                    const currencyChanged = formData.currency !== businessDefaultCurrency;
                    setFormData({
                      ...formData,
                      clientId: newClientId,
                      invoiceId: "", // reset invoice selection on client change
                      currency: businessDefaultCurrency,
                      amount: currencyChanged ? "" : formData.amount,
                    });
                  }}
                  className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs"
                >
                  <option value="">Select Client...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-text-primary mb-1">
                  Linked Invoice (Optional)
                </label>
                <select
                  value={formData.invoiceId}
                  onChange={(e) => {
                    const invId = e.target.value;
                    const businessDefaultCurrency = businessProfile?.currency || "MAD";
                    const inv = invoices.find((i) => i.id === invId);
                    const targetCurrency = inv?.currency || businessDefaultCurrency;
                    const currencyChanged = targetCurrency !== formData.currency;

                    let newAmount = "";
                    if (inv) {
                      const balance = Math.max(0, inv.total - (inv.paidAmount || 0));
                      newAmount = currencyChanged ? "" : (formData.amount || (balance > 0 ? String(balance) : String(inv.total)));
                    } else {
                      newAmount = currencyChanged ? "" : formData.amount;
                    }

                    setFormData({
                      ...formData,
                      invoiceId: invId,
                      currency: targetCurrency,
                      amount: newAmount,
                    });
                  }}
                  className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs"
                >
                  <option value="">No specific invoice (Advance / General)</option>
                  {clientInvoices.map((inv) => {
                    const balance = Math.max(0, inv.total - (inv.paidAmount || 0));
                    return (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} — Total: {inv.currency} {inv.total.toLocaleString()} (Bal: {inv.currency} {balance.toLocaleString()}) [{inv.status}]
                      </option>
                    );
                  })}
                </select>

                {selectedInvoiceRemaining !== null && (
                  <div className="mt-1.5 p-2 bg-purple-50 rounded-lg border border-purple-100 flex items-center justify-between text-[11px] text-brand-primary">
                    <span>Remaining Unpaid Balance:</span>
                    <span className="font-bold">
                      {selectedInvoice?.currency} {selectedInvoiceRemaining.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Currency {formData.invoiceId && <span className="text-text-muted text-[10px] font-normal">(Invoice)</span>}
                  </label>
                  {formData.invoiceId ? (
                    <input
                      type="text"
                      disabled
                      value={`${formData.currency} (Locked)`}
                      className="w-full h-9 px-2.5 border border-border-neutral rounded-lg bg-surface-subtle text-text-muted font-semibold text-xs cursor-not-allowed"
                    />
                  ) : (
                    <select
                      value={formData.currency}
                      onChange={(e) =>
                        setFormData({ ...formData, currency: e.target.value })
                      }
                      className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs font-semibold"
                    >
                      {!["MAD", "USD", "EUR", "GBP", "CAD", "AUD", "INR", "AED", "SAR", "CHF", "JPY"].includes(formData.currency) && (
                        <option value={formData.currency}>{formData.currency}</option>
                      )}
                      <option value="MAD">MAD</option>
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="GBP">GBP</option>
                      <option value="CAD">CAD</option>
                      <option value="AUD">AUD</option>
                      <option value="INR">INR</option>
                      <option value="AED">AED</option>
                      <option value="SAR">SAR</option>
                      <option value="CHF">CHF</option>
                      <option value="JPY">JPY</option>
                    </select>
                  )}
                </div>

                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Amount Received ({formData.currency}) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    min="0.01"
                    value={formData.amount}
                    onChange={(e) =>
                      setFormData({ ...formData, amount: e.target.value })
                    }
                    placeholder="0.00"
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-sm font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Payment Method
                  </label>
                  <select
                    value={formData.paymentMethod}
                    onChange={(e) =>
                      setFormData({ ...formData, paymentMethod: e.target.value })
                    }
                    className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Cheque / Reference
                  </label>
                  <input
                    type="text"
                    value={formData.reference}
                    onChange={(e) =>
                      setFormData({ ...formData, reference: e.target.value })
                    }
                    placeholder="e.g. Wire #992019 / Cheque #004"
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-text-primary mb-1">
                  Acknowledgement Notes
                </label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) =>
                    setFormData({ ...formData, notes: e.target.value })
                  }
                  placeholder="e.g. Received with thanks against milestone 1 deployment..."
                  className="w-full p-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-xs"
                />
              </div>

              <div className="pt-4 border-t border-border-light flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setDrawerOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>{editingReceipt ? "Update Receipt" : "Save Payment Receipt"}</span>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Slide-over View Receipt Drawer */}
      {viewDrawerOpen && viewReceipt && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setViewDrawerOpen(false)}
          />

          <div className="relative w-full max-w-lg bg-white shadow-2xl h-full flex flex-col z-10 overflow-y-auto">
            <div className="p-5 border-b border-border-light flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2.5">
                <FileCheck2 className="w-5 h-5 text-brand-primary" />
                <div>
                  <h3 className="text-base font-bold text-text-primary">
                    Receipt {viewReceipt.receiptNumber}
                  </h3>
                  <span className="text-xs text-text-secondary">
                    Issued to {viewReceipt.client.name}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleDownloadPDF(viewReceipt)}
                  className="text-xs"
                >
                  <Download className="w-3.5 h-3.5 mr-1" />
                  <span>PDF</span>
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setViewDrawerOpen(false);
                    openEditDrawer(viewReceipt);
                  }}
                  className="text-xs"
                >
                  <Edit2 className="w-3.5 h-3.5 mr-1" />
                  <span>Edit</span>
                </Button>

                <button
                  onClick={() => setViewDrawerOpen(false)}
                  className="p-1.5 text-text-muted hover:text-text-primary"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-6 flex-1 text-xs">
              <div className="p-4 rounded-xl bg-purple-50 border border-purple-100 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-medium text-purple-700 uppercase tracking-wider block">
                    Amount Received
                  </span>
                  <div className="text-2xl font-bold text-brand-primary mt-0.5">
                    {viewReceipt.currency}{" "}
                    {viewReceipt.amount.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-text-secondary block">Date Received</span>
                  <span className="font-bold text-text-primary">
                    {new Date(viewReceipt.paymentDate).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 p-4 rounded-xl bg-surface-subtle border border-border-neutral">
                <div>
                  <span className="text-[11px] text-text-muted block">Client</span>
                  <span className="font-semibold text-text-primary">
                    {viewReceipt.client.name}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-text-muted block">Payment Method</span>
                  <span className="font-semibold text-text-primary">
                    {viewReceipt.paymentMethod}
                  </span>
                </div>
                {viewReceipt.reference && (
                  <div className="col-span-2">
                    <span className="text-[11px] text-text-muted block">Reference / Cheque</span>
                    <span className="font-mono text-text-primary">
                      {viewReceipt.reference}
                    </span>
                  </div>
                )}
              </div>

              {viewReceipt.invoice && (
                <div>
                  <h4 className="font-bold text-text-primary text-xs mb-2">
                    Invoice Allocation
                  </h4>
                  <div className="p-3 bg-surface-subtle rounded-lg border border-border-neutral space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-text-secondary">Invoice Number:</span>
                      <span className="font-semibold text-text-primary">
                        {viewReceipt.invoice.invoiceNumber}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-text-secondary">Total Billed:</span>
                      <span className="font-semibold text-text-primary">
                        {viewReceipt.currency} {viewReceipt.invoice.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-text-secondary">Status:</span>
                      <Badge variant={viewReceipt.invoice.status === "Paid" ? "success" : "warning"}>
                        {viewReceipt.invoice.status}
                      </Badge>
                    </div>
                  </div>
                </div>
              )}

              {viewReceipt.notes && (
                <div>
                  <span className="font-semibold text-text-primary block mb-1">
                    Acknowledgement Notes
                  </span>
                  <p className="text-text-secondary whitespace-pre-wrap bg-surface-subtle p-3 rounded-lg border border-border-light">
                    {viewReceipt.notes}
                  </p>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-border-light bg-surface-subtle flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleDeleteReceipt(viewReceipt.id, viewReceipt.receiptNumber)}
                className="text-red-600 hover:bg-red-50"
              >
                <Trash2 className="w-3.5 h-3.5 mr-1" />
                <span>Delete Receipt</span>
              </Button>

              <Button size="sm" onClick={() => handleDownloadPDF(viewReceipt)}>
                <Download className="w-3.5 h-3.5 mr-1" />
                <span>Download PDF</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PaymentReceiptsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-12 text-center text-text-muted">
          <Loader2 className="w-6 h-6 animate-spin mx-auto text-brand-primary mb-2" />
          <span>Loading Payment Receipts...</span>
        </div>
      }
    >
      <PaymentReceiptsContent />
    </Suspense>
  );
}
