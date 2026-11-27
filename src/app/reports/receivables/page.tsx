"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  DollarSign,
  Clock,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Download,
  Search,
  Filter,
  RefreshCw,
  ArrowLeft,
  Calendar,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { generateAccountsReceivablePDF } from "@/lib/financial-pdf";
import { exportToCSV } from "@/lib/csv-export";

interface ARItem {
  id: string;
  invoiceNumber: string;
  clientName: string;
  clientId: string;
  invoiceDate: string;
  dueDate: string;
  total: number;
  paidAmount: number;
  balanceDue: number;
  daysOverdue: number;
  agingBucket: "current" | "days1to30" | "days31to60" | "days61to90" | "days90Plus";
  status: string;
}

interface ARData {
  business: any;
  currency: string;
  availableCurrencies?: string[];
  periodLabel: string;
  generatedAt: string;
  agingSummary: {
    current: number;
    days1to30: number;
    days31to60: number;
    days61to90: number;
    days90Plus: number;
    totalReceivables: number;
  };
  invoices: ARItem[];
}

export default function AccountsReceivableReportPage() {
  const [data, setData] = useState<ARData | null>(null);
  const [loading, setLoading] = useState(true);
  const [datePreset, setDatePreset] = useState("all");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCurrency, setSelectedCurrency] = useState("");

  const fetchData = async () => {
    setLoading(true);
    try {
      let start = "";
      let end = "";
      const now = new Date();

      if (datePreset === "this-month") {
        start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
        end = now.toISOString();
      } else if (datePreset === "last-month") {
        start = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString();
        end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59).toISOString();
      } else if (datePreset === "this-quarter") {
        const quarterMonth = Math.floor(now.getMonth() / 3) * 3;
        start = new Date(now.getFullYear(), quarterMonth, 1).toISOString();
        end = now.toISOString();
      } else if (datePreset === "this-year") {
        start = new Date(now.getFullYear(), 0, 1).toISOString();
        end = now.toISOString();
      }

      const params = new URLSearchParams({
        type: "receivables",
        status: statusFilter,
      });
      if (start) params.set("startDate", start);
      if (end) params.set("endDate", end);
      if (searchQuery.trim()) params.set("q", searchQuery.trim());
      if (selectedCurrency) params.set("currency", selectedCurrency);

      const res = await fetch(`/api/reports?${params.toString()}`);
      const json = await res.json();
      if (json.success) {
        setData(json);
        if (!selectedCurrency && json.currency) {
          setSelectedCurrency(json.currency);
        }
      }
    } catch (err) {
      console.error("Failed to load receivables report:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [datePreset, statusFilter, selectedCurrency]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchData();
  };

  const currency = data?.currency || "MAD";

  const handleDownloadPDF = () => {
    if (!data) return;
    const doc = generateAccountsReceivablePDF({
      business: data.business,
      periodLabel: data.periodLabel,
      generatedAt: data.generatedAt,
      currency,
      agingSummary: data.agingSummary,
      invoices: data.invoices,
    });
    doc.save(`Accounts_Receivable_${Date.now()}.pdf`);
  };

  const handleExportCSV = () => {
    if (!data) return;
    const headers = [
      "Invoice No",
      "Client Name",
      "Issue Date",
      "Due Date",
      `Total Amount (${currency})`,
      `Paid Amount (${currency})`,
      `Balance Due (${currency})`,
      "Days Overdue",
      "Status",
    ];

    const rows = data.invoices.map((inv) => [
      inv.invoiceNumber,
      inv.clientName,
      new Date(inv.invoiceDate).toLocaleDateString(),
      new Date(inv.dueDate).toLocaleDateString(),
      inv.total,
      inv.paidAmount,
      inv.balanceDue,
      inv.daysOverdue > 0 ? `${inv.daysOverdue} days` : "Current",
      inv.status,
    ]);

    exportToCSV("Accounts_Receivable_Aging", headers, rows);
  };

  const totalOverdue =
    (data?.agingSummary.days1to30 || 0) +
    (data?.agingSummary.days31to60 || 0) +
    (data?.agingSummary.days61to90 || 0) +
    (data?.agingSummary.days90Plus || 0);

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Link href="/accounting">
              <Button variant="ghost" size="sm" className="p-1.5 h-auto text-text-muted hover:text-text-primary">
                <ArrowLeft className="w-4 h-4" />
              </Button>
            </Link>
            <h1 className="text-2xl font-bold tracking-tight text-text-primary">
              Accounts Receivable & Aging Report
            </h1>
            <Badge variant="trial" className="text-xs">
              Live Receivables
            </Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Period: <span className="font-semibold text-text-primary">{data?.periodLabel || "All Time"}</span>. Track client invoice payment statuses, overdue balances, and aging buckets.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={handleExportCSV} disabled={!data || loading}>
            <FileSpreadsheet className="w-3.5 h-3.5 mr-1" />
            <span>CSV</span>
          </Button>

          <Button size="sm" onClick={handleDownloadPDF} disabled={!data || loading}>
            <Download className="w-3.5 h-3.5 mr-1" />
            <span>Download PDF</span>
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Total Receivables</span>
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <DollarSign className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-blue-700">
            {currency} {data?.agingSummary.totalReceivables.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <p className="text-[11px] text-text-muted">Total unpaid client debt</p>
        </Card>

        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Current (Not Due)</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-emerald-700">
            {currency} {data?.agingSummary.current.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <p className="text-[11px] text-text-muted">Within agreed payment terms</p>
        </Card>

        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Total Overdue</span>
            <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <AlertTriangle className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-rose-600">
            {currency} {totalOverdue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <p className="text-[11px] text-text-muted">Past payment due date</p>
        </Card>

        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Tracked Invoices</span>
            <div className="w-7 h-7 rounded-lg bg-purple-50 text-brand-primary flex items-center justify-center">
              <Clock className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-text-primary">
            {data?.invoices.length ?? 0}
          </div>
          <p className="text-[11px] text-text-muted">Matching current filters</p>
        </Card>
      </div>

      {/* Aging Distribution Visual Bar */}
      <Card className="p-5 border border-border-neutral bg-white space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-text-primary">Aging Summary Distribution</h2>
          <span className="text-xs text-text-muted">Breakdown by days past due</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: "Current", val: data?.agingSummary.current ?? 0, color: "text-emerald-700 bg-emerald-50 border-emerald-200" },
            { label: "1 - 30 Days", val: data?.agingSummary.days1to30 ?? 0, color: "text-blue-700 bg-blue-50 border-blue-200" },
            { label: "31 - 60 Days", val: data?.agingSummary.days31to60 ?? 0, color: "text-amber-700 bg-amber-50 border-amber-200" },
            { label: "61 - 90 Days", val: data?.agingSummary.days61to90 ?? 0, color: "text-orange-700 bg-orange-50 border-orange-200" },
            { label: "90+ Days", val: data?.agingSummary.days90Plus ?? 0, color: "text-rose-700 bg-rose-50 border-rose-200" },
          ].map((bucket, idx) => (
            <div key={idx} className={`p-3 rounded-lg border ${bucket.color} space-y-1`}>
              <div className="text-[11px] font-semibold">{bucket.label}</div>
              <div className="text-sm font-bold">
                {currency} {bucket.val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Filter and Search Bar */}
      <Card className="p-4 border border-border-neutral bg-white">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <form onSubmit={handleSearchSubmit} className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              type="text"
              placeholder="Search invoice or client..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-border-neutral bg-white focus:outline-none focus:border-brand-primary"
            />
          </form>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            {/* Currency Filter if multi-currency */}
            {data?.availableCurrencies && data.availableCurrencies.length > 1 && (
              <select
                value={selectedCurrency || currency}
                onChange={(e) => setSelectedCurrency(e.target.value)}
                className="text-xs border border-border-neutral rounded-lg px-2.5 py-1.5 bg-white text-text-primary font-medium focus:outline-none focus:border-brand-primary"
              >
                {data.availableCurrencies.map((c) => (
                  <option key={c} value={c}>
                    Currency: {c}
                  </option>
                ))}
              </select>
            )}

            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-xs border border-border-neutral rounded-lg px-2.5 py-1.5 bg-white text-text-primary font-medium focus:outline-none focus:border-brand-primary"
            >
              <option value="ALL">All Statuses</option>
              <option value="OVERDUE">Overdue Only</option>
              <option value="CURRENT">Current Only</option>
              <option value="PARTIALLY_PAID">Partially Paid</option>
              <option value="SENT">Sent / Unpaid</option>
              <option value="PAID">Fully Paid</option>
            </select>

            {/* Date Preset Filter */}
            <select
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value)}
              className="text-xs border border-border-neutral rounded-lg px-2.5 py-1.5 bg-white text-text-primary font-medium focus:outline-none focus:border-brand-primary"
            >
              <option value="all">All Dates</option>
              <option value="this-month">This Month</option>
              <option value="last-month">Last Month</option>
              <option value="this-quarter">This Quarter</option>
              <option value="this-year">This Year</option>
            </select>

            <Button variant="outline" size="sm" onClick={fetchData} disabled={loading}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </Card>

      {/* Receivables Invoices Table */}
      <Card className="overflow-hidden border border-border-neutral bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
              <tr>
                <th className="p-3">Invoice #</th>
                <th className="p-3">Client</th>
                <th className="p-3">Issue Date</th>
                <th className="p-3">Due Date</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3 text-right">Paid</th>
                <th className="p-3 text-right">Balance Due</th>
                <th className="p-3">Aging Status</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-text-muted">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-brand-primary" />
                    Loading accounts receivable...
                  </td>
                </tr>
              ) : data?.invoices && data.invoices.length > 0 ? (
                data.invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-surface-subtle/50 transition-colors">
                    <td className="p-3 font-semibold text-brand-primary whitespace-nowrap">
                      {inv.invoiceNumber}
                    </td>
                    <td className="p-3 font-medium text-text-primary">{inv.clientName}</td>
                    <td className="p-3 text-text-secondary whitespace-nowrap">
                      {new Date(inv.invoiceDate).toLocaleDateString()}
                    </td>
                    <td className="p-3 text-text-secondary whitespace-nowrap">
                      {new Date(inv.dueDate).toLocaleDateString()}
                    </td>
                    <td className="p-3 text-right font-medium text-text-primary whitespace-nowrap">
                      {currency} {inv.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="p-3 text-right text-emerald-700 whitespace-nowrap">
                      {currency} {inv.paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="p-3 text-right font-bold text-rose-600 whitespace-nowrap">
                      {currency} {inv.balanceDue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="p-3">
                      {inv.balanceDue <= 0 ? (
                        <Badge variant="success" className="text-[10px]">
                          Settled
                        </Badge>
                      ) : inv.daysOverdue > 0 ? (
                        <Badge variant="danger" className="text-[10px]">
                          {inv.daysOverdue}d Overdue
                        </Badge>
                      ) : (
                        <Badge variant="trial" className="text-[10px]">
                          Current
                        </Badge>
                      )}
                    </td>
                    <td className="p-3 text-right">
                      <Link href={`/invoices`}>
                        <Button variant="ghost" size="sm" className="text-xs p-1 h-auto text-brand-primary">
                          <ExternalLink className="w-3.5 h-3.5" />
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-text-muted">
                    No receivable invoices match the current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
