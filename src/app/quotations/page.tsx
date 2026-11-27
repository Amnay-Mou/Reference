"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileCheck2,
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
  Building,
  Loader2,
  AlertCircle,
  ArrowRight,
  FileText,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { generateQuotationPDF } from "@/lib/pdf-generator";

interface QuotationItem {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  rate: number;
  taxRate: number;
  discount: number;
  amount: number;
}

interface Quotation {
  id: string;
  quotationNumber: string;
  quotationDate: string;
  validUntil: string;
  status: string;
  subtotal: number;
  discountType: string;
  discountValue: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  currency: string;
  notes: string | null;
  terms: string | null;
  convertedInvoiceId: string | null;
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
  items: QuotationItem[];
}

export default function QuotationsPage() {
  const router = useRouter();
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [counts, setCounts] = useState({
    all: 0,
    draft: 0,
    sent: 0,
    accepted: 0,
    rejected: 0,
    expired: 0,
    converted: 0,
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // View Drawer State
  const [viewQuotation, setViewQuotation] = useState<Quotation | null>(null);
  const [businessProfile, setBusinessProfile] = useState<any>(null);

  // Notifications
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);

  const fetchQuotations = async (search = "", status = "ALL") => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (search) params.set("q", search);
      if (status !== "ALL") params.set("status", status);

      const [quoteRes, bizRes] = await Promise.all([
        fetch(`/api/quotations?${params.toString()}`),
        fetch("/api/business"),
      ]);

      const quoteJson = await quoteRes.json();
      const bizJson = await bizRes.json();

      if (quoteJson.success) {
        setQuotations(quoteJson.data);
        if (quoteJson.counts) setCounts(quoteJson.counts);
      }
      if (bizJson.success) {
        setBusinessProfile(bizJson.data);
      }
    } catch (err) {
      console.error("Failed to load quotations:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchQuotations(searchQuery, statusFilter);
  }, [searchQuery, statusFilter]);

  const handleDelete = async (id: string, num: string) => {
    if (
      !confirm(
        `Are you sure you want to delete quotation ${num}? This action cannot be undone.`
      )
    ) {
      return;
    }

    try {
      const res = await fetch(`/api/quotations?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(`Quotation ${num} deleted.`);
        setTimeout(() => setSuccessMsg(null), 3000);
        if (viewQuotation?.id === id) setViewQuotation(null);
        fetchQuotations(searchQuery, statusFilter);
      } else {
        setErrorMsg(json.error || "Failed to delete quotation.");
      }
    } catch (err) {
      setErrorMsg("Error communicating with server.");
    }
  };

  const handleDuplicate = async (id: string) => {
    try {
      const res = await fetch("/api/quotations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "duplicate" }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(
          `Cloned quotation as new draft: ${json.data.quotationNumber}`
        );
        setTimeout(() => setSuccessMsg(null), 3000);
        fetchQuotations(searchQuery, statusFilter);
      } else {
        setErrorMsg(json.error || "Failed to duplicate.");
      }
    } catch (err) {
      setErrorMsg("Error duplicating quotation.");
    }
  };

  const handleStatusChange = async (id: string, newStatus: string) => {
    try {
      const res = await fetch("/api/quotations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "status", status: newStatus }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(`Status updated to ${newStatus}.`);
        setTimeout(() => setSuccessMsg(null), 3000);
        if (viewQuotation && viewQuotation.id === id) {
          setViewQuotation({ ...viewQuotation, status: newStatus });
        }
        fetchQuotations(searchQuery, statusFilter);
      } else {
        setErrorMsg(json.error || "Failed to update status.");
      }
    } catch (err) {
      setErrorMsg("Error updating status.");
    }
  };

  const handleConvertToInvoice = async (quote: Quotation) => {
    if (
      !confirm(
        `Convert quotation ${quote.quotationNumber} into a new draft Invoice for ${quote.client.name}?`
      )
    ) {
      return;
    }

    try {
      setActionInProgress(quote.id);
      const res = await fetch("/api/quotations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: quote.id, action: "convert-to-invoice" }),
      });
      const json = await res.json();
      if (json.success) {
        const invNum = json.data?.invoice?.invoiceNumber;
        setSuccessMsg(
          `Successfully converted ${quote.quotationNumber} to Invoice ${invNum || ""}!`
        );
        setTimeout(() => setSuccessMsg(null), 4000);
        if (viewQuotation && viewQuotation.id === quote.id) {
          setViewQuotation({
            ...viewQuotation,
            status: "Converted",
            convertedInvoiceId: json.data?.invoice?.id || null,
          });
        }
        fetchQuotations(searchQuery, statusFilter);
      } else {
        setErrorMsg(json.error || "Failed to convert quotation into invoice.");
      }
    } catch (err) {
      setErrorMsg("Error converting quotation into invoice.");
    } finally {
      setActionInProgress(null);
    }
  };

  const handleDownloadPDF = async (quote: Quotation) => {
    try {
      const res = await fetch(`/api/quotations/pdf?id=${quote.id}`);
      if (res.ok) {
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Quotation_${quote.quotationNumber}.pdf`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
        return;
      }
    } catch (e) {
      console.warn("Server PDF download failed, falling back to client jsPDF:", e);
    }

    const doc = generateQuotationPDF({
      quotationNumber: quote.quotationNumber,
      quotationDate: quote.quotationDate,
      validUntil: quote.validUntil,
      status: quote.status,
      currency: quote.currency,
      subtotal: quote.subtotal,
      discountTotal: quote.discountTotal,
      taxTotal: quote.taxTotal,
      total: quote.total,
      notes: quote.notes,
      terms: quote.terms,
      business: {
        ...(businessProfile || { name: "Amnay all", currency: "MAD" }),
        logoBase64: businessProfile?.logoBase64,
      },
      client: quote.client,
      items: quote.items.map((it) => ({
        description: it.description,
        quantity: it.quantity,
        unit: it.unit,
        rate: it.rate,
        taxRate: it.taxRate,
        discount: it.discount,
        amount: it.amount,
      })),
    });

    doc.save(`Quotation_${quote.quotationNumber}.pdf`);
  };

  const handleExportCSV = () => {
    const rows = [
      [
        "Quotation Number",
        "Client",
        "Issue Date",
        "Valid Until",
        "Amount",
        "Currency",
        "Status",
        "Converted Invoice ID",
      ],
      ...quotations.map((q) => [
        `"${q.quotationNumber}"`,
        `"${q.client.name}"`,
        `"${new Date(q.quotationDate).toLocaleDateString()}"`,
        `"${new Date(q.validUntil).toLocaleDateString()}"`,
        q.total,
        `"${q.currency}"`,
        `"${q.status}"`,
        `"${q.convertedInvoiceId || ""}"`,
      ]),
    ];

    const csvContent =
      "data:text/csv;charset=utf-8," + rows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "refrens_quotations.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === quotations.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(quotations.map((q) => q.id));
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const isExpired = (validUntil: string, status: string) => {
    if (status === "Converted" || status === "Accepted") return false;
    return new Date(validUntil).getTime() < new Date().setHours(0, 0, 0, 0);
  };

  return (
    <div className="space-y-5">
      {/* Notifications */}
      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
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
            <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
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
              Quotations & Estimates
            </h1>
            <Badge variant="brand">{counts.all} Estimates</Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Issue quotes to prospective clients and convert them directly into
            invoices upon acceptance.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={handleExportCSV}>
            <Download className="w-3.5 h-3.5 mr-1 text-text-secondary" />
            <span>Export CSV</span>
          </Button>

          <Link href="/quotations/new">
            <Button size="sm">
              <Plus className="w-4 h-4 mr-1" />
              <span>Create Quotation</span>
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
              placeholder="Search by quote number or client..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-surface-subtle border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
            />
          </div>

          {/* Status Filter Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {[
              { id: "ALL", label: "All", count: counts.all },
              { id: "DRAFT", label: "Draft", count: counts.draft },
              { id: "SENT", label: "Sent", count: counts.sent },
              { id: "ACCEPTED", label: "Accepted", count: counts.accepted },
              { id: "REJECTED", label: "Rejected", count: counts.rejected },
              { id: "EXPIRED", label: "Expired", count: counts.expired },
              { id: "CONVERTED", label: "Converted", count: counts.converted },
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
                    statusFilter === tab.id
                      ? "bg-white/20 text-white"
                      : "bg-border-light text-text-muted"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Quotations Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
              <tr>
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    checked={
                      quotations.length > 0 &&
                      selectedIds.length === quotations.length
                    }
                    onChange={toggleSelectAll}
                    className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                  />
                </th>
                <th className="p-3">Quote No.</th>
                <th className="p-3">Client / Prospect</th>
                <th className="p-3">Issue Date</th>
                <th className="p-3">Valid Until</th>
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
                    <span>Loading quotations...</span>
                  </td>
                </tr>
              ) : quotations.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-12 text-center">
                    <div className="max-w-md mx-auto space-y-3">
                      <FileCheck2 className="w-8 h-8 text-text-muted mx-auto" />
                      <h3 className="text-sm font-bold text-text-primary">
                        No quotations match this filter
                      </h3>
                      <p className="text-xs text-text-secondary">
                        {searchQuery
                          ? "Try searching for a different keyword or resetting status filter."
                          : "Create and send your first professional price estimate."}
                      </p>
                      <Link href="/quotations/new">
                        <Button size="sm">
                          <Plus className="w-4 h-4 mr-1" />
                          <span>Create Quotation</span>
                        </Button>
                      </Link>
                    </div>
                  </td>
                </tr>
              ) : (
                quotations.map((quote) => {
                  const isSelected = selectedIds.includes(quote.id);
                  const expired = isExpired(quote.validUntil, quote.status);

                  return (
                    <tr
                      key={quote.id}
                      className={`hover:bg-surface-subtle/50 transition-colors ${
                        isSelected ? "bg-brand-light/20" : ""
                      }`}
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(quote.id)}
                          className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                        />
                      </td>

                      <td className="p-3 font-semibold text-text-primary">
                        <button
                          type="button"
                          onClick={() => setViewQuotation(quote)}
                          className="hover:text-brand-primary hover:underline text-left flex items-center gap-1.5"
                        >
                          <span>{quote.quotationNumber}</span>
                          {quote.convertedInvoiceId && (
                            <span
                              title="Converted to Invoice"
                              className="px-1.5 py-0.2 rounded text-[10px] bg-purple-50 text-brand-primary border border-purple-200"
                            >
                              INV
                            </span>
                          )}
                        </button>
                      </td>

                      <td className="p-3">
                        <div className="flex items-center gap-1.5 font-medium text-text-primary">
                          <Building className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
                          <span>{quote.client.name}</span>
                        </div>
                        {quote.client.email && (
                          <span className="block text-[10px] text-text-muted">
                            {quote.client.email}
                          </span>
                        )}
                      </td>

                      <td className="p-3 text-text-secondary">
                        {new Date(quote.quotationDate).toLocaleDateString()}
                      </td>

                      <td className="p-3 text-text-secondary">
                        <div className="flex items-center gap-1">
                          <span>
                            {new Date(quote.validUntil).toLocaleDateString()}
                          </span>
                          {expired && (
                            <span
                              title="Quote validity has passed"
                              className="text-[10px] text-amber-600 bg-amber-50 px-1 py-0.2 rounded flex items-center"
                            >
                              Expired
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-3 text-right font-bold text-text-primary whitespace-nowrap">
                        {quote.currency}{" "}
                        {quote.total.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })}
                      </td>

                      <td className="p-3">
                        <select
                          value={quote.status}
                          onChange={(e) =>
                            handleStatusChange(quote.id, e.target.value)
                          }
                          className={`text-xs font-semibold px-2 py-0.5 rounded-full border cursor-pointer ${
                            quote.status === "Accepted"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : quote.status === "Sent"
                              ? "bg-blue-50 text-blue-700 border-blue-200"
                              : quote.status === "Converted"
                              ? "bg-purple-50 text-purple-700 border-purple-200"
                              : quote.status === "Rejected"
                              ? "bg-red-50 text-red-700 border-red-200"
                              : quote.status === "Expired"
                              ? "bg-amber-50 text-amber-700 border-amber-200"
                              : "bg-gray-100 text-gray-700 border-gray-200"
                          }`}
                        >
                          <option value="Draft">Draft</option>
                          <option value="Sent">Sent</option>
                          <option value="Accepted">Accepted</option>
                          <option value="Rejected">Rejected</option>
                          <option value="Expired">Expired</option>
                          <option value="Converted">Converted</option>
                        </select>
                      </td>

                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {/* Quick View */}
                          <button
                            type="button"
                            onClick={() => setViewQuotation(quote)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Quick View Estimate"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          {/* Download PDF */}
                          <button
                            type="button"
                            onClick={() => handleDownloadPDF(quote)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Download Quotation PDF"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>

                          {/* Convert to Invoice */}
                          {quote.status !== "Converted" && (
                            <button
                              type="button"
                              disabled={actionInProgress === quote.id}
                              onClick={() => handleConvertToInvoice(quote)}
                              className="p-1.5 rounded text-brand-primary hover:bg-purple-50 transition-colors"
                              title="Convert directly to Invoice"
                            >
                              {actionInProgress === quote.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <ArrowRight className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}

                          {/* Edit */}
                          <Link href={`/quotations/new?edit=${quote.id}`}>
                            <button
                              type="button"
                              className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                              title="Edit Quotation"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          </Link>

                          {/* Duplicate */}
                          <button
                            type="button"
                            onClick={() => handleDuplicate(quote.id)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Duplicate Quotation"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>

                          {/* Delete */}
                          <button
                            type="button"
                            onClick={() =>
                              handleDelete(quote.id, quote.quotationNumber)
                            }
                            className="p-1.5 rounded text-text-muted hover:text-red-600 hover:bg-red-50"
                            title="Delete Quotation"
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

      {/* Detailed Quotation Slide-over Preview Drawer */}
      {viewQuotation && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setViewQuotation(null)}
          />

          <div className="relative w-full max-w-2xl bg-white shadow-2xl h-full flex flex-col z-10 overflow-y-auto">
            {/* Drawer Header */}
            <div className="p-5 border-b border-border-light flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2.5">
                <FileCheck2 className="w-5 h-5 text-brand-primary" />
                <div>
                  <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
                    <span>Quotation {viewQuotation.quotationNumber}</span>
                    <Badge
                      variant={
                        viewQuotation.status === "Accepted"
                          ? "success"
                          : viewQuotation.status === "Converted"
                          ? "brand"
                          : viewQuotation.status === "Sent"
                          ? "info"
                          : "default"
                      }
                    >
                      {viewQuotation.status}
                    </Badge>
                  </h3>
                  <span className="text-xs text-text-secondary">
                    Prepared for {viewQuotation.client.name}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {viewQuotation.status !== "Converted" && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => handleConvertToInvoice(viewQuotation)}
                    disabled={actionInProgress === viewQuotation.id}
                    className="text-xs"
                  >
                    {actionInProgress === viewQuotation.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5 mr-1" />
                    )}
                    <span>Convert to Invoice</span>
                  </Button>
                )}

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleDownloadPDF(viewQuotation)}
                  className="text-xs"
                >
                  <Download className="w-3.5 h-3.5 mr-1" />
                  <span>PDF</span>
                </Button>

                <Link href={`/quotations/new?edit=${viewQuotation.id}`}>
                  <Button size="sm" variant="secondary" className="text-xs">
                    <Edit2 className="w-3.5 h-3.5 mr-1" />
                    <span>Edit</span>
                  </Button>
                </Link>

                <button
                  onClick={() => setViewQuotation(null)}
                  className="p-1.5 text-text-muted hover:text-text-primary rounded-md"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Converted Banner if already converted */}
            {viewQuotation.status === "Converted" && (
              <div className="p-3 bg-purple-50 border-b border-purple-100 flex items-center justify-between text-xs text-purple-900">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-primary" />
                  <span>
                    This estimate was converted into an Invoice. Line items and
                    client are linked.
                  </span>
                </div>
                <Link
                  href="/invoices"
                  className="font-semibold text-brand-primary hover:underline flex items-center gap-1"
                >
                  <span>Go to Invoices</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            )}

            {/* Drawer Body Preview Content */}
            <div className="p-6 space-y-6 flex-1">
              {/* Top Business / Client Card */}
              <div className="grid grid-cols-2 gap-4 p-4 rounded-xl bg-surface-subtle border border-border-neutral text-xs">
                <div>
                  <h4 className="font-semibold text-text-primary text-[11px] uppercase tracking-wider mb-2 text-brand-primary">
                    From
                  </h4>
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
                  <p className="font-bold text-text-primary">
                    {businessProfile?.name || "Amnay all"}
                  </p>
                  {businessProfile?.taxId && (
                    <p className="text-text-secondary text-[11px]">
                      Tax ID: {businessProfile.taxId}
                    </p>
                  )}
                  {businessProfile?.address && (
                    <p className="text-text-secondary text-[11px]">
                      {businessProfile.address}
                    </p>
                  )}
                  {businessProfile?.email && (
                    <p className="text-text-secondary text-[11px]">
                      {businessProfile.email}
                    </p>
                  )}
                </div>

                <div>
                  <h4 className="font-semibold text-text-primary text-[11px] uppercase tracking-wider mb-2 text-brand-primary">
                    Quoted To
                  </h4>
                  <p className="font-bold text-text-primary">
                    {viewQuotation.client.name}
                  </p>
                  {viewQuotation.client.contactPerson && (
                    <p className="text-text-secondary text-[11px]">
                      Attn: {viewQuotation.client.contactPerson}
                    </p>
                  )}
                  {viewQuotation.client.taxId && (
                    <p className="text-text-secondary text-[11px]">
                      Tax ID: {viewQuotation.client.taxId}
                    </p>
                  )}
                  {viewQuotation.client.email && (
                    <p className="text-text-secondary text-[11px]">
                      {viewQuotation.client.email}
                    </p>
                  )}
                  {viewQuotation.client.address && (
                    <p className="text-text-secondary text-[11px]">
                      {viewQuotation.client.address}
                    </p>
                  )}
                </div>
              </div>

              {/* Quotation Dates Summary */}
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="p-3 bg-surface-subtle rounded-lg border border-border-light">
                  <span className="text-text-secondary block mb-1">
                    Quotation Date
                  </span>
                  <span className="font-semibold text-text-primary">
                    {new Date(viewQuotation.quotationDate).toLocaleDateString(
                      undefined,
                      {
                        year: "numeric",
                        month: "long",
                        day: "numeric",
                      }
                    )}
                  </span>
                </div>

                <div className="p-3 bg-surface-subtle rounded-lg border border-border-light">
                  <span className="text-text-secondary block mb-1">
                    Valid Until
                  </span>
                  <span className="font-semibold text-text-primary">
                    {new Date(viewQuotation.validUntil).toLocaleDateString(
                      undefined,
                      {
                        year: "numeric",
                        month: "long",
                        day: "numeric",
                      }
                    )}
                  </span>
                </div>
              </div>

              {/* Items Breakdown */}
              <div>
                <h4 className="text-xs font-semibold text-text-primary mb-2">
                  Line Items ({viewQuotation.items.length})
                </h4>
                <div className="border border-border-neutral rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
                      <tr>
                        <th className="p-2.5">Item Description</th>
                        <th className="p-2.5 text-right">Qty</th>
                        <th className="p-2.5 text-right">Rate</th>
                        <th className="p-2.5 text-right">Tax</th>
                        <th className="p-2.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-light">
                      {viewQuotation.items.map((item) => (
                        <tr key={item.id}>
                          <td className="p-2.5 font-medium text-text-primary">
                            {item.description}
                          </td>
                          <td className="p-2.5 text-right text-text-secondary">
                            {item.quantity} {item.unit}
                          </td>
                          <td className="p-2.5 text-right text-text-secondary">
                            {viewQuotation.currency} {item.rate.toLocaleString()}
                          </td>
                          <td className="p-2.5 text-right text-text-secondary">
                            {item.taxRate}%
                          </td>
                          <td className="p-2.5 text-right font-semibold text-text-primary">
                            {viewQuotation.currency}{" "}
                            {item.amount.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Financial Calculation Summary */}
              <div className="flex justify-end">
                <div className="w-64 space-y-2 text-xs">
                  <div className="flex justify-between text-text-secondary">
                    <span>Subtotal:</span>
                    <span>
                      {viewQuotation.currency}{" "}
                      {viewQuotation.subtotal.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>

                  {viewQuotation.discountTotal > 0 && (
                    <div className="flex justify-between text-emerald-600">
                      <span>Discount:</span>
                      <span>
                        - {viewQuotation.currency}{" "}
                        {viewQuotation.discountTotal.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })}
                      </span>
                    </div>
                  )}

                  <div className="flex justify-between text-text-secondary">
                    <span>Tax Total:</span>
                    <span>
                      {viewQuotation.currency}{" "}
                      {viewQuotation.taxTotal.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>

                  <div className="pt-2 border-t border-border-neutral flex justify-between font-bold text-sm text-text-primary">
                    <span>Estimated Total:</span>
                    <span className="text-brand-primary">
                      {viewQuotation.currency}{" "}
                      {viewQuotation.total.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                </div>
              </div>

              {/* Notes & Terms */}
              {(viewQuotation.notes || viewQuotation.terms) && (
                <div className="pt-4 border-t border-border-light space-y-3 text-xs">
                  {viewQuotation.notes && (
                    <div>
                      <span className="font-semibold text-text-primary block mb-1">
                        Notes:
                      </span>
                      <p className="text-text-secondary whitespace-pre-wrap bg-surface-subtle p-3 rounded-lg border border-border-light">
                        {viewQuotation.notes}
                      </p>
                    </div>
                  )}

                  {viewQuotation.terms && (
                    <div>
                      <span className="font-semibold text-text-primary block mb-1">
                        Terms & Conditions:
                      </span>
                      <p className="text-text-secondary whitespace-pre-wrap bg-surface-subtle p-3 rounded-lg border border-border-light">
                        {viewQuotation.terms}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Drawer Footer Actions */}
            <div className="p-4 border-t border-border-light bg-surface-subtle flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  handleDelete(
                    viewQuotation.id,
                    viewQuotation.quotationNumber
                  )
                }
                className="text-red-600 hover:bg-red-50"
              >
                <Trash2 className="w-3.5 h-3.5 mr-1" />
                <span>Delete</span>
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleDuplicate(viewQuotation.id)}
                >
                  <Copy className="w-3.5 h-3.5 mr-1" />
                  <span>Duplicate</span>
                </Button>

                {viewQuotation.status !== "Converted" && (
                  <Button
                    size="sm"
                    onClick={() => handleConvertToInvoice(viewQuotation)}
                    disabled={actionInProgress === viewQuotation.id}
                  >
                    {actionInProgress === viewQuotation.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5 mr-1" />
                    )}
                    <span>Convert to Invoice</span>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
