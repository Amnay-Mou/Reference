"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  DollarSign,
  TrendingUp,
  TrendingDown,
  CreditCard,
  FileText,
  Calendar,
  ArrowRight,
  RefreshCw,
  Download,
  AlertCircle,
  Clock,
  Layers,
  PieChart,
  BookOpen,
  Receipt,
  Wallet,
  ArrowUpRight,
  ArrowDownLeft,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { exportToCSV } from "@/lib/csv-export";

interface DashboardData {
  currency: string;
  availableCurrencies?: string[];
  multiCurrencySummary?: Record<string, {
    currency: string;
    invoicedRevenue: number;
    cashCollected: number;
    recordedExpenses: number;
    cashDisbursed: number;
    accountsReceivable: number;
    accountsPayable: number;
    netProfitAccrual: number;
    netCashFlow: number;
    invoiceCount: number;
    expenseCount: number;
  }>;
  periodLabel: string;
  generatedAt: string;
  kpis: {
    totalInvoicedRevenue: number;
    totalCashCollected: number;
    totalRecordedExpenses: number;
    totalCashDisbursed: number;
    totalAccountsReceivable: number;
    totalAccountsPayable: number;
    netProfitAccrual: number;
    netCashFlow: number;
    profitMarginAccrual: number;
  };
  agingSummary: {
    current: number;
    days1to30: number;
    days31to60: number;
    days61to90: number;
    days90Plus: number;
    totalReceivables: number;
  };
  expensesByCategory: { category: string; amount: number; percentage: number }[];
  cashMovements: {
    id: string;
    date: string;
    type: "INFLOW" | "OUTFLOW";
    reference: string;
    contact: string;
    method: string;
    amount: number;
  }[];
  recentLedger: {
    id: string;
    date: string;
    docType: string;
    reference: string;
    contact: string;
    description: string;
    amount: number;
    direction: "DEBIT" | "CREDIT";
    status: string;
    sourceHref: string;
  }[];
}

export default function AccountingDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dateRangePreset, setDateRangePreset] = useState<string>("all");
  const [selectedCurrency, setSelectedCurrency] = useState<string>("");

  const fetchDashboard = async (preset: string, currOverride?: string) => {
    setLoading(true);
    setError(null);
    try {
      let start = "";
      let end = "";
      const now = new Date();

      if (preset === "this-month") {
        const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
        start = firstDay.toISOString();
        end = now.toISOString();
      } else if (preset === "last-month") {
        const firstDayLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const lastDayLastMonth = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
        start = firstDayLastMonth.toISOString();
        end = lastDayLastMonth.toISOString();
      } else if (preset === "this-year") {
        const firstDayYear = new Date(now.getFullYear(), 0, 1);
        start = firstDayYear.toISOString();
        end = now.toISOString();
      }

      const activeCurr = currOverride !== undefined ? currOverride : selectedCurrency;
      const params = new URLSearchParams({ type: "dashboard" });
      if (start) params.set("startDate", start);
      if (end) params.set("endDate", end);
      if (activeCurr) params.set("currency", activeCurr);

      const res = await fetch(`/api/reports?${params.toString()}`);
      const json = await res.json();
      if (json.success) {
        setData(json);
        if (!selectedCurrency && json.currency) {
          setSelectedCurrency(json.currency);
        }
      } else {
        setError(json.error || "Failed to load accounting data.");
      }
    } catch (err: any) {
      setError(err.message || "Network error loading dashboard.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard(dateRangePreset);
  }, [dateRangePreset]);

  const currency = data?.currency || "MAD";
  const kpis = data?.kpis;

  const handleExportSummaryCSV = () => {
    if (!data) return;
    const headers = ["Metric / Report Item", "Basis", `Value (${currency})`];
    const rows: (string | number)[][] = [
      ["Invoiced Revenue", "Accrual Basis", data.kpis.totalInvoicedRevenue],
      ["Cash Received", "Cash Basis", data.kpis.totalCashCollected],
      ["Accounts Receivable", "Outstanding Invoices", data.kpis.totalAccountsReceivable],
      ["Operating Profit", "Accrual Basis", data.kpis.netProfitAccrual],
      ["Recorded Expenses", "Accrual Basis", data.kpis.totalRecordedExpenses],
      ["Cash Disbursed", "Cash Basis", data.kpis.totalCashDisbursed],
      ["Accounts Payable", "Outstanding Bills", data.kpis.totalAccountsPayable],
      ["Net Cash Flow", "Cash Basis", data.kpis.netCashFlow],
      ["Operating Margin (%)", "Accrual Margin", `${data.kpis.profitMarginAccrual.toFixed(1)}%`],
      ["", "", ""],
      ["AR Aging: Current", "Within Due Date", data.agingSummary.current],
      ["AR Aging: 1-30 Days", "Overdue", data.agingSummary.days1to30],
      ["AR Aging: 31-60 Days", "Overdue", data.agingSummary.days31to60],
      ["AR Aging: 61-90 Days", "Overdue", data.agingSummary.days61to90],
      ["AR Aging: 90+ Days", "Overdue", data.agingSummary.days90Plus],
    ];
    exportToCSV(`Accounting_Summary_${dateRangePreset}`, headers, rows);
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-text-primary">
              Accounting & Financial Dashboard
            </h1>
            <Badge variant="trial" className="text-xs">
              Live Data
            </Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Real-time financial performance, receivables aging, cash flow, and document ledger.
          </p>
        </div>

        {/* Date & Currency Filters & Refresh */}
        <div className="flex flex-wrap items-center gap-2">
          {data?.availableCurrencies && data.availableCurrencies.length > 1 && (
            <select
              value={selectedCurrency || currency}
              onChange={(e) => {
                const newCurr = e.target.value;
                setSelectedCurrency(newCurr);
                fetchDashboard(dateRangePreset, newCurr);
              }}
              className="text-xs border border-border-neutral rounded-lg px-2.5 py-1.5 bg-white text-text-primary font-medium focus:outline-none focus:border-brand-primary"
            >
              {data.availableCurrencies.map((c) => (
                <option key={c} value={c}>
                  Currency: {c}
                </option>
              ))}
            </select>
          )}

          <select
            value={dateRangePreset}
            onChange={(e) => setDateRangePreset(e.target.value)}
            className="text-xs border border-border-neutral rounded-lg px-2.5 py-1.5 bg-white text-text-primary font-medium focus:outline-none focus:border-brand-primary"
          >
            <option value="all">All Time</option>
            <option value="this-month">This Month</option>
            <option value="last-month">Last Month</option>
            <option value="this-year">This Fiscal Year</option>
          </select>

          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchDashboard(dateRangePreset, selectedCurrency)}
            disabled={loading}
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportSummaryCSV}
            disabled={!data || loading}
          >
            <Download className="w-3.5 h-3.5 mr-1" />
            <span>Export CSV</span>
          </Button>
        </div>
      </div>

      {/* Multi-Currency Overview Banner if multiple currencies are present in workspace */}
      {data?.availableCurrencies && data.availableCurrencies.length > 1 && data.multiCurrencySummary && (
        <Card className="p-4 border border-purple-200 bg-purple-50/40 rounded-xl space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-brand-primary uppercase tracking-wider">
              <Layers className="w-3.5 h-3.5" />
              <span>Multi-Currency Accounting Isolation</span>
            </div>
            <span className="text-[11px] text-text-muted">
              Totals are strictly isolated per currency without ungrounded cross-currency blending.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {Object.values(data.multiCurrencySummary).map((currSummary) => {
              const isCurrent = (selectedCurrency || currency) === currSummary.currency;
              return (
                <div
                  key={currSummary.currency}
                  onClick={() => {
                    setSelectedCurrency(currSummary.currency);
                    fetchDashboard(dateRangePreset, currSummary.currency);
                  }}
                  className={`p-3 rounded-lg border text-xs cursor-pointer transition-all ${
                    isCurrent
                      ? "bg-white border-brand-primary shadow-xs ring-1 ring-brand-primary"
                      : "bg-white/80 border-border-neutral hover:border-brand-primary/60"
                  }`}
                >
                  <div className="flex items-center justify-between font-bold text-text-primary mb-1.5">
                    <span className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-brand-light text-brand-primary text-[10px]">
                        {currSummary.currency}
                      </span>
                      <span>Workspace Portfolio</span>
                    </span>
                    {isCurrent && (
                      <Badge variant="trial" className="text-[9px] py-0 px-1">
                        Active View
                      </Badge>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] text-text-secondary">
                    <div>
                      Invoiced: <strong className="text-text-primary">{currSummary.currency} {currSummary.invoicedRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                    </div>
                    <div>
                      Cash: <strong className="text-emerald-700">{currSummary.currency} {currSummary.cashCollected.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                    </div>
                    <div>
                      Expenses: <strong className="text-text-primary">{currSummary.currency} {currSummary.recordedExpenses.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                    </div>
                    <div>
                      Net Profit: <strong className={currSummary.netProfitAccrual >= 0 ? "text-emerald-700" : "text-rose-600"}>{currSummary.currency} {currSummary.netProfitAccrual.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Quick Navigation Hub to Detailed Reports */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <Link href="/reports/pl">
          <div className="p-3 bg-white rounded-lg border border-border-neutral hover:border-brand-primary transition-all group cursor-pointer shadow-xs">
            <div className="flex items-center justify-between text-brand-primary mb-1">
              <TrendingUp className="w-4 h-4" />
              <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <div className="text-xs font-bold text-text-primary group-hover:text-brand-primary">Profit & Loss</div>
            <div className="text-[11px] text-text-muted">Accrual & Cash basis</div>
          </div>
        </Link>

        <Link href="/reports/receivables">
          <div className="p-3 bg-white rounded-lg border border-border-neutral hover:border-brand-primary transition-all group cursor-pointer shadow-xs">
            <div className="flex items-center justify-between text-blue-600 mb-1">
              <DollarSign className="w-4 h-4" />
              <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <div className="text-xs font-bold text-text-primary group-hover:text-brand-primary">Receivables</div>
            <div className="text-[11px] text-text-muted">Aging & unpaid invoices</div>
          </div>
        </Link>

        <Link href="/reports/payables">
          <div className="p-3 bg-white rounded-lg border border-border-neutral hover:border-brand-primary transition-all group cursor-pointer shadow-xs">
            <div className="flex items-center justify-between text-rose-600 mb-1">
              <CreditCard className="w-4 h-4" />
              <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <div className="text-xs font-bold text-text-primary group-hover:text-brand-primary">Payables</div>
            <div className="text-[11px] text-text-muted">Vendor bills due</div>
          </div>
        </Link>

        <Link href="/reports/cashflow">
          <div className="p-3 bg-white rounded-lg border border-border-neutral hover:border-brand-primary transition-all group cursor-pointer shadow-xs">
            <div className="flex items-center justify-between text-emerald-600 mb-1">
              <Wallet className="w-4 h-4" />
              <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <div className="text-xs font-bold text-text-primary group-hover:text-brand-primary">Cash Flow</div>
            <div className="text-[11px] text-text-muted">Inflows vs Outflows</div>
          </div>
        </Link>

        <Link href="/accounts/ledgers">
          <div className="p-3 bg-white rounded-lg border border-border-neutral hover:border-brand-primary transition-all group cursor-pointer shadow-xs">
            <div className="flex items-center justify-between text-indigo-600 mb-1">
              <BookOpen className="w-4 h-4" />
              <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <div className="text-xs font-bold text-text-primary group-hover:text-brand-primary">Transaction Ledger</div>
            <div className="text-[11px] text-text-muted">Dated activity stream</div>
          </div>
        </Link>
      </div>

      {/* Accounting Basis Education Banner */}
      <div className="p-3.5 bg-gradient-to-r from-purple-50/60 via-brand-light/30 to-blue-50/50 border border-brand-primary/20 rounded-xl text-xs flex items-start gap-3">
        <AlertCircle className="w-4 h-4 text-brand-primary shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-semibold text-text-primary">
            Educational Accounting Guide: Accrual vs. Cash Accounting
          </div>
          <div className="text-text-secondary leading-relaxed text-[11.5px]">
            <strong>Invoiced Revenue (Accrual)</strong> recognizes income when sales invoices are issued to clients, regardless of when payment is collected. In contrast, <strong>Cash Inflow (Cash Basis)</strong> tracks funds actually received into accounts via payment receipts. Uncollected amounts are tracked as <strong>Accounts Receivable</strong>. Similarly, recorded vendor bills are tracked as <strong>Accounts Payable</strong> until settled via payout receipts.
          </div>
        </div>
      </div>

      {/* 8 Primary Financial KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Invoiced Revenue */}
        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Invoiced Revenue (Accrual)</span>
            <div className="w-7 h-7 rounded-lg bg-purple-50 text-brand-primary flex items-center justify-center">
              <FileText className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-text-primary">
            {currency} {kpis?.totalInvoicedRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border-light text-text-muted">
            <span>Recognized upon issuance</span>
            <Link href="/invoices" className="text-brand-primary hover:underline font-medium">
              View Invoices
            </Link>
          </div>
        </Card>

        {/* 2. Cash Collected */}
        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Cash Received (Cash Basis)</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ArrowDownLeft className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-emerald-700">
            {currency} {kpis?.totalCashCollected.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border-light text-text-muted">
            <span>Actual client payments</span>
            <Link href="/payment-receipts" className="text-brand-primary hover:underline font-medium">
              Payment Receipts
            </Link>
          </div>
        </Card>

        {/* 3. Accounts Receivable */}
        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Accounts Receivable (AR)</span>
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <DollarSign className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-blue-700">
            {currency} {kpis?.totalAccountsReceivable.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border-light text-text-muted">
            <span>Outstanding client balances</span>
            <Link href="/reports/receivables" className="text-brand-primary hover:underline font-medium">
              Aging Breakdown
            </Link>
          </div>
        </Card>

        {/* 4. Net Profit (Accrual) */}
        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Operating Profit (Accrual)</span>
            <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <TrendingUp className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className={`text-xl font-bold ${(kpis?.netProfitAccrual ?? 0) >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
            {currency} {kpis?.netProfitAccrual.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border-light text-text-muted">
            <span>Margin: {kpis?.profitMarginAccrual.toFixed(1) ?? 0}%</span>
            <Link href="/reports/pl" className="text-brand-primary hover:underline font-medium">
              P&L Statement
            </Link>
          </div>
        </Card>

        {/* 5. Recorded Expenses */}
        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Recorded Expenses (Accrual)</span>
            <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <CreditCard className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-text-primary">
            {currency} {kpis?.totalRecordedExpenses.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border-light text-text-muted">
            <span>Logged vendor bills</span>
            <Link href="/expenditures" className="text-brand-primary hover:underline font-medium">
              View Bills
            </Link>
          </div>
        </Card>

        {/* 6. Cash Paid Out */}
        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Cash Disbursed (Cash Basis)</span>
            <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <ArrowUpRight className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-text-primary">
            {currency} {kpis?.totalCashDisbursed.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border-light text-text-muted">
            <span>Actual settlements</span>
            <Link href="/payout-receipts" className="text-brand-primary hover:underline font-medium">
              Payout Receipts
            </Link>
          </div>
        </Card>

        {/* 7. Accounts Payable */}
        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Accounts Payable (AP)</span>
            <div className="w-7 h-7 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center">
              <Receipt className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-orange-700">
            {currency} {kpis?.totalAccountsPayable.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border-light text-text-muted">
            <span>Unpaid vendor liabilities</span>
            <Link href="/reports/payables" className="text-brand-primary hover:underline font-medium">
              Payables Ledger
            </Link>
          </div>
        </Card>

        {/* 8. Net Cash Flow */}
        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Net Cash Flow (Cash Basis)</span>
            <div className="w-7 h-7 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center">
              <Wallet className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className={`text-xl font-bold ${(kpis?.netCashFlow ?? 0) >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
            {currency} {kpis?.netCashFlow.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border-light text-text-muted">
            <span>Cash in minus cash out</span>
            <Link href="/reports/cashflow" className="text-brand-primary hover:underline font-medium">
              Cash Flow
            </Link>
          </div>
        </Card>
      </div>

      {/* Middle Row: AR Aging Distribution & Expense Categories */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* AR Aging Overview */}
        <Card className="p-5 border border-border-neutral bg-white space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-text-primary">Accounts Receivable Aging</h2>
              <p className="text-[11px] text-text-secondary">Distribution of uncollected customer invoices</p>
            </div>
            <Link href="/reports/receivables">
              <Button variant="ghost" size="sm" className="text-xs text-brand-primary">
                View Full Aging Report
              </Button>
            </Link>
          </div>

          <div className="space-y-3">
            {[
              { label: "Current (Not Overdue)", val: data?.agingSummary.current ?? 0, color: "bg-emerald-500" },
              { label: "1 - 30 Days Overdue", val: data?.agingSummary.days1to30 ?? 0, color: "bg-blue-500" },
              { label: "31 - 60 Days Overdue", val: data?.agingSummary.days31to60 ?? 0, color: "bg-amber-500" },
              { label: "61 - 90 Days Overdue", val: data?.agingSummary.days61to90 ?? 0, color: "bg-orange-500" },
              { label: "90+ Days Overdue", val: data?.agingSummary.days90Plus ?? 0, color: "bg-rose-500" },
            ].map((bucket, idx) => {
              const totalAr = data?.agingSummary.totalReceivables || 1;
              const pct = (bucket.val / totalAr) * 100;
              return (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-text-secondary">{bucket.label}</span>
                    <span className="font-bold text-text-primary">
                      {currency} {bucket.val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-surface-subtle rounded-full overflow-hidden">
                    <div
                      className={`h-full ${bucket.color} transition-all duration-300`}
                      style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        {/* Expenses by Category Breakdown */}
        <Card className="p-5 border border-border-neutral bg-white space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-text-primary">Operating Expense Distribution</h2>
              <p className="text-[11px] text-text-secondary">Categorized vendor expenditure</p>
            </div>
            <Link href="/reports/pl">
              <Button variant="ghost" size="sm" className="text-xs text-brand-primary">
                View P&L Details
              </Button>
            </Link>
          </div>

          <div className="space-y-3">
            {data?.expensesByCategory && data.expensesByCategory.length > 0 ? (
              data.expensesByCategory.slice(0, 5).map((cat, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-text-secondary">{cat.category}</span>
                    <span className="font-bold text-text-primary">
                      {currency} {cat.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({cat.percentage.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="w-full h-2 bg-surface-subtle rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand-primary transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(0, cat.percentage))}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <div className="text-xs text-text-muted py-6 text-center">
                No recorded expenses found for this period.
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Recent Transaction Stream Table */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-text-primary">Recent Financial Activity</h2>
            <p className="text-xs text-text-secondary">Combined ledger of invoices, receipts, and settlements</p>
          </div>
          <Link href="/accounts/ledgers">
            <Button variant="outline" size="sm" className="text-xs">
              <BookOpen className="w-3.5 h-3.5 mr-1" />
              <span>Full Transaction Ledger</span>
            </Button>
          </Link>
        </div>

        <Card className="overflow-hidden border border-border-neutral bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
                <tr>
                  <th className="p-3">Date</th>
                  <th className="p-3">Document</th>
                  <th className="p-3">Reference</th>
                  <th className="p-3">Contact Person / Entity</th>
                  <th className="p-3">Description</th>
                  <th className="p-3 text-right">Amount</th>
                  <th className="p-3">Direction</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-light">
                {data?.recentLedger && data.recentLedger.length > 0 ? (
                  data.recentLedger.map((row) => (
                    <tr key={row.id} className="hover:bg-surface-subtle/50 transition-colors">
                      <td className="p-3 text-text-secondary whitespace-nowrap">
                        {new Date(row.date).toLocaleDateString()}
                      </td>
                      <td className="p-3 font-medium text-text-primary">
                        <Badge
                          variant={
                            row.docType === "INVOICE"
                              ? "info"
                              : row.docType === "PAYMENT_RECEIPT"
                              ? "success"
                              : row.docType === "EXPENSE"
                              ? "default"
                              : "trial"
                          }
                          className="text-[10px]"
                        >
                          {row.docType.replace("_", " ")}
                        </Badge>
                      </td>
                      <td className="p-3 font-semibold text-text-primary">{row.reference}</td>
                      <td className="p-3 text-text-secondary font-medium">{row.contact}</td>
                      <td className="p-3 text-text-muted truncate max-w-[200px]">{row.description}</td>
                      <td className="p-3 text-right font-bold text-text-primary whitespace-nowrap">
                        {currency} {row.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="p-3">
                        <span
                          className={`text-[11px] font-semibold ${
                            row.direction === "DEBIT" ? "text-emerald-700" : "text-rose-600"
                          }`}
                        >
                          {row.direction === "DEBIT" ? "+ Inflow / Asset" : "- Outflow / Expense"}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        <Link href={row.sourceHref}>
                          <Button variant="ghost" size="sm" className="text-xs">
                            View
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-text-muted">
                      No financial records found.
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
