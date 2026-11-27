"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  TrendingUp,
  FileSpreadsheet,
  Download,
  RefreshCw,
  ArrowLeft,
  Calendar,
  CreditCard,
  Building,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { generateCashFlowPDF } from "@/lib/financial-pdf";
import { exportToCSV } from "@/lib/csv-export";

interface CashMovement {
  id: string;
  date: string;
  type: "INFLOW" | "OUTFLOW";
  reference: string;
  contact: string;
  method: string;
  amount: number;
}

interface CashFlowData {
  business: any;
  currency: string;
  availableCurrencies?: string[];
  periodLabel: string;
  generatedAt: string;
  totalInflows: number;
  totalOutflows: number;
  netCashFlow: number;
  inflowsByMethod: { method: string; amount: number }[];
  outflowsByMethod: { method: string; amount: number }[];
  transactions: CashMovement[];
}

export default function CashFlowStatementPage() {
  const [data, setData] = useState<CashFlowData | null>(null);
  const [loading, setLoading] = useState(true);
  const [datePreset, setDatePreset] = useState("all");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "INFLOW" | "OUTFLOW">("ALL");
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

      const params = new URLSearchParams({ type: "cashflow" });
      if (start) params.set("startDate", start);
      if (end) params.set("endDate", end);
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
      console.error("Failed to load cash flow statement:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [datePreset, selectedCurrency]);

  const currency = data?.currency || "MAD";

  const handleDownloadPDF = () => {
    if (!data) return;
    const doc = generateCashFlowPDF({
      business: data.business,
      periodLabel: data.periodLabel,
      generatedAt: data.generatedAt,
      currency,
      totalInflows: data.totalInflows,
      totalOutflows: data.totalOutflows,
      netCashFlow: data.netCashFlow,
      inflowsByMethod: data.inflowsByMethod,
      outflowsByMethod: data.outflowsByMethod,
      transactions: data.transactions,
    });
    doc.save(`Cash_Flow_Statement_${Date.now()}.pdf`);
  };

  const handleExportCSV = () => {
    if (!data) return;
    const headers = [
      "Date",
      "Type",
      "Receipt / Ref #",
      "Client / Vendor",
      "Payment Method",
      `Amount (${currency})`,
    ];

    const rows = data.transactions.map((tx) => [
      new Date(tx.date).toLocaleDateString(),
      tx.type,
      tx.reference,
      tx.contact,
      tx.method,
      tx.type === "INFLOW" ? tx.amount : -tx.amount,
    ]);

    exportToCSV("Cash_Flow_Statement", headers, rows);
  };

  const filteredTransactions = data?.transactions
    ? typeFilter === "ALL"
      ? data.transactions
      : data.transactions.filter((tx) => tx.type === typeFilter)
    : [];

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
              Cash Flow Statement
            </h1>
            <Badge variant="trial" className="text-xs">
              Cash Basis
            </Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Period: <span className="font-semibold text-text-primary">{data?.periodLabel || "All Time"}</span>. Actual cash receipts collected and outbound disbursements made.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center flex-wrap gap-2">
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

          {/* Date Filter */}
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
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Total Cash Inflows</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ArrowDownLeft className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-bold text-emerald-700">
            {currency} {data?.totalInflows.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <p className="text-[11px] text-text-muted">Customer payments received</p>
        </Card>

        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Total Cash Outflows</span>
            <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <ArrowUpRight className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-bold text-rose-600">
            {currency} {data?.totalOutflows.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <p className="text-[11px] text-text-muted">Vendor payouts & customer refunds</p>
        </Card>

        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Net Cash Flow</span>
            <div className="w-7 h-7 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center">
              <Wallet className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className={`text-2xl font-bold ${(data?.netCashFlow ?? 0) >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
            {currency} {data?.netCashFlow.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <p className="text-[11px] text-text-muted">
            {(data?.netCashFlow ?? 0) >= 0 ? "Net Positive Cash Generation" : "Net Negative Cash Drawdown"}
          </p>
        </Card>
      </div>

      {/* Methods Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Inflows by Method */}
        <Card className="p-5 border border-border-neutral bg-white space-y-4">
          <div className="flex items-center justify-between border-b border-border-light pb-2">
            <h2 className="text-sm font-bold text-text-primary flex items-center gap-1.5">
              <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
              <span>Inflows by Payment Method</span>
            </h2>
            <span className="text-xs font-bold text-emerald-700">
              {currency} {data?.totalInflows.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="space-y-3">
            {data?.inflowsByMethod && data.inflowsByMethod.length > 0 ? (
              data.inflowsByMethod.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between text-xs py-1 border-b border-border-light/60">
                  <span className="font-medium text-text-secondary">{item.method}</span>
                  <span className="font-bold text-text-primary">
                    {currency} {item.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              ))
            ) : (
              <div className="text-xs text-text-muted py-4 text-center">
                No cash inflows recorded in this period.
              </div>
            )}
          </div>
        </Card>

        {/* Outflows by Method */}
        <Card className="p-5 border border-border-neutral bg-white space-y-4">
          <div className="flex items-center justify-between border-b border-border-light pb-2">
            <h2 className="text-sm font-bold text-text-primary flex items-center gap-1.5">
              <ArrowUpRight className="w-4 h-4 text-rose-600" />
              <span>Outflows by Payment Method</span>
            </h2>
            <span className="text-xs font-bold text-rose-600">
              {currency} {data?.totalOutflows.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="space-y-3">
            {data?.outflowsByMethod && data.outflowsByMethod.length > 0 ? (
              data.outflowsByMethod.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between text-xs py-1 border-b border-border-light/60">
                  <span className="font-medium text-text-secondary">{item.method}</span>
                  <span className="font-bold text-text-primary">
                    {currency} {item.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              ))
            ) : (
              <div className="text-xs text-text-muted py-4 text-center">
                No cash disbursements or refunds recorded in this period.
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Chronological Movements Table */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-text-primary">Cash Flow Transactions</h2>
            <p className="text-xs text-text-secondary">Actual payments received, payouts disbursed, and customer refunds paid</p>
          </div>

          {/* Type Filter Buttons */}
          <div className="inline-flex rounded-lg border border-border-neutral bg-white p-0.5">
            <button
              type="button"
              onClick={() => setTypeFilter("ALL")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                typeFilter === "ALL"
                  ? "bg-brand-primary text-white shadow-xs"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              All Movements
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter("INFLOW")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                typeFilter === "INFLOW"
                  ? "bg-brand-primary text-white shadow-xs"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              Inflows Only
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter("OUTFLOW")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                typeFilter === "OUTFLOW"
                  ? "bg-brand-primary text-white shadow-xs"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              Outflows Only
            </button>
          </div>
        </div>

        <Card className="overflow-hidden border border-border-neutral bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
                <tr>
                  <th className="p-3">Date</th>
                  <th className="p-3">Type</th>
                  <th className="p-3">Receipt / Refund Ref</th>
                  <th className="p-3">Client / Vendor</th>
                  <th className="p-3">Payment Method</th>
                  <th className="p-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-light">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-text-muted">
                      <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-brand-primary" />
                      Loading cash flow...
                    </td>
                  </tr>
                ) : filteredTransactions.length > 0 ? (
                  filteredTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-surface-subtle/50 transition-colors">
                      <td className="p-3 text-text-secondary whitespace-nowrap">
                        {new Date(tx.date).toLocaleDateString()}
                      </td>
                      <td className="p-3">
                        <Badge
                          variant={tx.type === "INFLOW" ? "success" : "danger"}
                          className="text-[10px]"
                        >
                          {tx.type === "INFLOW" ? "Cash Inflow" : "Cash Outflow"}
                        </Badge>
                      </td>
                      <td className="p-3 font-semibold text-brand-primary whitespace-nowrap">
                        <Link
                          href={
                            tx.reference.startsWith("RF-")
                              ? "/credit-notes"
                              : tx.type === "INFLOW"
                              ? "/payment-receipts"
                              : "/payout-receipts"
                          }
                          className="hover:underline"
                        >
                          {tx.reference}
                        </Link>
                      </td>
                      <td className="p-3 font-medium text-text-primary">{tx.contact}</td>
                      <td className="p-3 text-text-secondary">{tx.method}</td>
                      <td
                        className={`p-3 text-right font-bold whitespace-nowrap ${
                          tx.type === "INFLOW" ? "text-emerald-700" : "text-rose-600"
                        }`}
                      >
                        {tx.type === "INFLOW" ? "+" : "-"}
                        {currency} {tx.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-text-muted">
                      No cash flow events match the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
