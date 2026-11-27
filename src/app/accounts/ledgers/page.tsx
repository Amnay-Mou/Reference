"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  BookOpen,
  FileSpreadsheet,
  Download,
  Search,
  Filter,
  RefreshCw,
  ArrowLeft,
  Calendar,
  ExternalLink,
  ArrowUpRight,
  ArrowDownLeft,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { generateTransactionLedgerPDF } from "@/lib/financial-pdf";
import { exportToCSV } from "@/lib/csv-export";

interface LedgerEntry {
  id: string;
  date: string;
  docType: "INVOICE" | "PAYMENT_RECEIPT" | "EXPENSE" | "PAYOUT_RECEIPT";
  reference: string;
  contact: string;
  description: string;
  category?: string;
  amount: number;
  direction: "DEBIT" | "CREDIT";
  status: string;
  sourceHref: string;
}

interface LedgerData {
  business: any;
  currency: string;
  availableCurrencies?: string[];
  periodLabel: string;
  generatedAt: string;
  totalDebits: number;
  totalCredits: number;
  entries: LedgerEntry[];
}

export default function TransactionLedgerPage() {
  const [data, setData] = useState<LedgerData | null>(null);
  const [loading, setLoading] = useState(true);
  const [datePreset, setDatePreset] = useState("all");
  const [docTypeFilter, setDocTypeFilter] = useState("ALL");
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
        type: "ledger",
        docType: docTypeFilter,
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
      console.error("Failed to load ledger:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [datePreset, docTypeFilter, selectedCurrency]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchData();
  };

  const currency = data?.currency || "MAD";

  const handleDownloadPDF = () => {
    if (!data) return;
    const doc = generateTransactionLedgerPDF({
      business: data.business,
      periodLabel: data.periodLabel,
      generatedAt: data.generatedAt,
      currency,
      totalDebits: data.totalDebits,
      totalCredits: data.totalCredits,
      entries: data.entries,
    });
    doc.save(`Transaction_Ledger_${Date.now()}.pdf`);
  };

  const handleExportCSV = () => {
    if (!data) return;
    const headers = [
      "Date",
      "Document Type",
      "Reference No",
      "Contact Person / Entity",
      "Description",
      `Debit / Inflow (${currency})`,
      `Credit / Outflow (${currency})`,
      "Status",
    ];

    const rows = data.entries.map((entry) => [
      new Date(entry.date).toLocaleDateString(),
      entry.docType.replace("_", " "),
      entry.reference,
      entry.contact,
      entry.description,
      entry.direction === "DEBIT" ? entry.amount : 0,
      entry.direction === "CREDIT" ? entry.amount : 0,
      entry.status,
    ]);

    exportToCSV("General_Transaction_Ledger", headers, rows);
  };

  const netBalance = (data?.totalDebits ?? 0) - (data?.totalCredits ?? 0);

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
              General Transaction Ledger
            </h1>
            <Badge variant="trial" className="text-xs">
              Audit Stream
            </Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Period: <span className="font-semibold text-text-primary">{data?.periodLabel || "All Time"}</span>. Chronological stream of invoices, receipts, and expenditures with document links.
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
            <span className="text-xs font-medium text-text-secondary">Total Debits</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ArrowDownLeft className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-emerald-700">
            {currency} {data?.totalDebits.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <p className="text-[11px] text-text-muted">Invoices & payment receipts</p>
        </Card>

        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Total Credits</span>
            <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <ArrowUpRight className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-rose-600">
            {currency} {data?.totalCredits.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <p className="text-[11px] text-text-muted">Expenses & payout disbursements</p>
        </Card>

        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Net Ledger Balance</span>
            <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <BookOpen className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className={`text-xl font-bold ${netBalance >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
            {currency} {netBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <p className="text-[11px] text-text-muted">Debits minus Credits</p>
        </Card>

        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Ledger Entries</span>
            <div className="w-7 h-7 rounded-lg bg-purple-50 text-brand-primary flex items-center justify-center">
              <Filter className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-text-primary">
            {data?.entries.length ?? 0}
          </div>
          <p className="text-[11px] text-text-muted">Matching current filters</p>
        </Card>
      </div>

      {/* Filter and Search Bar */}
      <Card className="p-4 border border-border-neutral bg-white">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <form onSubmit={handleSearchSubmit} className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              type="text"
              placeholder="Search reference, contact, or note..."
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

            {/* Document Type Filter */}
            <select
              value={docTypeFilter}
              onChange={(e) => setDocTypeFilter(e.target.value)}
              className="text-xs border border-border-neutral rounded-lg px-2.5 py-1.5 bg-white text-text-primary font-medium focus:outline-none focus:border-brand-primary"
            >
              <option value="ALL">All Document Types</option>
              <option value="INVOICE">Invoices</option>
              <option value="PAYMENT_RECEIPT">Payment Receipts</option>
              <option value="EXPENSE">Expenses / Bills</option>
              <option value="PAYOUT_RECEIPT">Payout Receipts</option>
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

      {/* Ledger Table */}
      <Card className="overflow-hidden border border-border-neutral bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
              <tr>
                <th className="p-3">Date</th>
                <th className="p-3">Document Type</th>
                <th className="p-3">Reference #</th>
                <th className="p-3">Client / Vendor</th>
                <th className="p-3">Description</th>
                <th className="p-3 text-right">Debit / Inflow</th>
                <th className="p-3 text-right">Credit / Outflow</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-text-muted">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-brand-primary" />
                    Loading transaction ledger...
                  </td>
                </tr>
              ) : data?.entries && data.entries.length > 0 ? (
                data.entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-surface-subtle/50 transition-colors">
                    <td className="p-3 text-text-secondary whitespace-nowrap">
                      {new Date(entry.date).toLocaleDateString()}
                    </td>
                    <td className="p-3 font-medium text-text-primary">
                      <Badge
                        variant={
                          entry.docType === "INVOICE"
                            ? "info"
                            : entry.docType === "PAYMENT_RECEIPT"
                            ? "success"
                            : entry.docType === "EXPENSE"
                            ? "default"
                            : "trial"
                        }
                        className="text-[10px]"
                      >
                        {entry.docType.replace("_", " ")}
                      </Badge>
                    </td>
                    <td className="p-3 font-semibold text-brand-primary whitespace-nowrap">
                      <Link href={entry.sourceHref} className="hover:underline">
                        {entry.reference}
                      </Link>
                    </td>
                    <td className="p-3 font-medium text-text-primary">{entry.contact}</td>
                    <td className="p-3 text-text-muted truncate max-w-[200px]">{entry.description}</td>
                    <td className="p-3 text-right font-medium text-emerald-700 whitespace-nowrap">
                      {entry.direction === "DEBIT"
                        ? `${currency} ${entry.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : "—"}
                    </td>
                    <td className="p-3 text-right font-medium text-rose-600 whitespace-nowrap">
                      {entry.direction === "CREDIT"
                        ? `${currency} ${entry.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : "—"}
                    </td>
                    <td className="p-3">
                      <span className="text-[11px] text-text-secondary">{entry.status}</span>
                    </td>
                    <td className="p-3 text-right">
                      <Link href={entry.sourceHref}>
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
                    No ledger entries match the current filters.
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
