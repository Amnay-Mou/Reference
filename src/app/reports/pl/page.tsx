"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  TrendingUp,
  Download,
  Calendar,
  RefreshCw,
  FileSpreadsheet,
  FileText,
  AlertCircle,
  ArrowLeft,
  PieChart,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { generateProfitAndLossPDF } from "@/lib/financial-pdf";
import { exportToCSV } from "@/lib/csv-export";

interface PLData {
  business: any;
  currency: string;
  availableCurrencies?: string[];
  periodLabel: string;
  basis: "Accrual Basis" | "Cash Basis";
  generatedAt: string;
  income: {
    grossRevenue: number;
    discounts: number;
    taxesCollected: number;
    netRevenue: number;
    totalInvoicedRevenue?: number;
  };
  expensesByCategory: { category: string; amount: number; percentage: number }[];
  totalExpenses: number;
  netProfit: number;
  profitMarginPercent: number;
}

export default function ProfitAndLossReportPage() {
  const [data, setData] = useState<PLData | null>(null);
  const [loading, setLoading] = useState(true);
  const [basis, setBasis] = useState<"accrual" | "cash">("accrual");
  const [datePreset, setDatePreset] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedCurrency, setSelectedCurrency] = useState("");

  const fetchData = async () => {
    setLoading(true);
    try {
      let start = startDate;
      let end = endDate;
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
        type: "pl",
        basis,
      });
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
      console.error("Failed to load P&L:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [basis, datePreset, selectedCurrency]);

  const currency = data?.currency || "MAD";

  const handleDownloadPDF = () => {
    if (!data) return;
    const doc = generateProfitAndLossPDF({
      business: data.business,
      periodLabel: data.periodLabel,
      basis: data.basis,
      generatedAt: data.generatedAt,
      currency,
      income: data.income,
      expensesByCategory: data.expensesByCategory,
      totalExpenses: data.totalExpenses,
      netProfit: data.netProfit,
      profitMarginPercent: data.profitMarginPercent,
    });
    doc.save(`Profit_and_Loss_${data.basis.replace(" ", "_")}_${Date.now()}.pdf`);
  };

  const handleExportCSV = () => {
    if (!data) return;
    const headers = ["Section", "Category / Line Item", "Percentage", `Amount (${currency})`];
    const rows: (string | number)[][] = [
      ["Revenue", "Gross Sales / Invoiced Value", "-", data.income.grossRevenue],
      ["Revenue", "Discounts Allowed", "-", -data.income.discounts],
      ["Revenue", "Tax / VAT Included", "-", data.income.taxesCollected],
      ["Revenue", "Net Operating Revenue", "-", data.income.netRevenue],
      ["", "", "", ""],
      ...data.expensesByCategory.map((cat) => [
        "Operating Expenses",
        cat.category,
        `${cat.percentage.toFixed(1)}%`,
        cat.amount,
      ]),
      ["Operating Expenses", "Total Operating Expenses", "100.0%", data.totalExpenses],
      ["", "", "", ""],
      ["Net Summary", "Net Operating Profit / (Loss)", `${data.profitMarginPercent.toFixed(1)}%`, data.netProfit],
    ];

    exportToCSV(`Profit_and_Loss_${data.basis.replace(" ", "_")}`, headers, rows);
  };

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
              Profit & Loss Statement
            </h1>
            <Badge variant="trial" className="text-xs">
              {data?.basis || "Accrual"}
            </Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Period: <span className="font-semibold text-text-primary">{data?.periodLabel || "All Time"}</span>. Comparison of business revenue against operational costs.
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex items-center flex-wrap gap-2">
          {/* Basis Toggle */}
          <div className="inline-flex rounded-lg border border-border-neutral bg-white p-0.5">
            <button
              type="button"
              onClick={() => setBasis("accrual")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                basis === "accrual"
                  ? "bg-brand-primary text-white shadow-xs"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              Accrual Basis
            </button>
            <button
              type="button"
              onClick={() => setBasis("cash")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                basis === "cash"
                  ? "bg-brand-primary text-white shadow-xs"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              Cash Basis
            </button>
          </div>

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
            <option value="all">All Time</option>
            <option value="this-month">This Month</option>
            <option value="last-month">Last Month</option>
            <option value="this-quarter">This Quarter</option>
            <option value="this-year">This Year</option>
          </select>

          <Button variant="outline" size="sm" onClick={handleExportCSV}>
            <FileSpreadsheet className="w-3.5 h-3.5 mr-1" />
            <span>CSV</span>
          </Button>

          <Button size="sm" onClick={handleDownloadPDF} disabled={!data}>
            <Download className="w-3.5 h-3.5 mr-1" />
            <span>Download PDF</span>
          </Button>
        </div>
      </div>

      {/* Basis Explanation Alert */}
      <div className="p-3.5 bg-surface-subtle border border-border-neutral rounded-xl text-xs flex items-start gap-3">
        <AlertCircle className="w-4 h-4 text-brand-primary shrink-0 mt-0.5" />
        <div className="text-text-secondary text-[11.5px] leading-relaxed">
          {basis === "accrual" ? (
            <>
              <strong>Accrual Basis Mode:</strong> Revenue is recognized when client invoices are created and sent; expenses are recognized when vendor bills are logged, providing a clear match of operational performance regardless of payment timings.
            </>
          ) : (
            <>
              <strong>Cash Basis Mode:</strong> Income is recognized only upon actual client payment collection (Payment Receipts); expenses are recognized only upon outbound cash payouts (Payout Receipts).
            </>
          )}
        </div>
      </div>

      {/* Main Statement Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Revenue & Expenses (2 Cols) */}
        <div className="lg:col-span-2 space-y-6">
          {/* 1. Operating Income */}
          <Card className="p-5 border border-border-neutral bg-white space-y-3">
            <div className="flex items-center justify-between border-b border-border-light pb-2">
              <h2 className="text-sm font-bold text-text-primary flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-brand-primary" />
                <span>1. Operating Revenue</span>
              </h2>
              <span className="text-xs font-semibold text-text-muted">
                {basis === "accrual" ? "Invoiced Gross" : "Cash Received"}
              </span>
            </div>

            <table className="w-full text-xs">
              <tbody className="divide-y divide-border-light">
                <tr>
                  <td className="py-2.5 text-text-secondary">Gross Invoiced / Sales Value</td>
                  <td className="py-2.5 text-right font-medium text-text-primary">
                    {currency} {data?.income.grossRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                </tr>
                {basis === "accrual" && (
                  <>
                    <tr>
                      <td className="py-2.5 text-text-secondary">Less: Customer Discounts Allowed</td>
                      <td className="py-2.5 text-right font-medium text-rose-600">
                        -{currency} {data?.income.discounts.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 text-text-secondary">Tax / VAT Component</td>
                      <td className="py-2.5 text-right font-medium text-text-secondary">
                        {currency} {data?.income.taxesCollected.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  </>
                )}
                <tr className="bg-surface-subtle/50 font-bold">
                  <td className="py-2.5 px-2 text-text-primary">Net Operating Revenue</td>
                  <td className="py-2.5 px-2 text-right text-brand-primary">
                    {currency} {data?.income.netRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>

          {/* 2. Operating Expenses */}
          <Card className="p-5 border border-border-neutral bg-white space-y-3">
            <div className="flex items-center justify-between border-b border-border-light pb-2">
              <h2 className="text-sm font-bold text-text-primary flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                <span>2. Operating Expenses</span>
              </h2>
              <span className="text-xs font-semibold text-text-muted">
                {basis === "accrual" ? "Logged Bills" : "Settled Payouts"}
              </span>
            </div>

            <table className="w-full text-xs">
              <thead className="text-[11px] text-text-muted border-b border-border-neutral">
                <tr>
                  <th className="py-2 text-left">Category</th>
                  <th className="py-2 text-right">% of Total</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-light">
                {data?.expensesByCategory && data.expensesByCategory.length > 0 ? (
                  data.expensesByCategory.map((cat, idx) => (
                    <tr key={idx} className="hover:bg-surface-subtle/40">
                      <td className="py-2.5 text-text-primary font-medium">{cat.category}</td>
                      <td className="py-2.5 text-right text-text-muted">{cat.percentage.toFixed(1)}%</td>
                      <td className="py-2.5 text-right font-medium text-text-primary">
                        {currency} {cat.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="py-4 text-center text-text-muted">
                      No expenses recorded for this period.
                    </td>
                  </tr>
                )}
                <tr className="bg-surface-subtle/50 font-bold border-t border-border-neutral">
                  <td className="py-2.5 px-2 text-text-primary">Total Operating Expenses</td>
                  <td className="py-2.5 text-right text-text-muted">100.0%</td>
                  <td className="py-2.5 px-2 text-right text-rose-600">
                    {currency} {data?.totalExpenses.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
        </div>

        {/* Right Column: Net Profit & Executive KPI Card */}
        <div className="space-y-6">
          <Card className={`p-6 border ${
            (data?.netProfit ?? 0) >= 0 ? "border-emerald-200 bg-emerald-50/30" : "border-rose-200 bg-rose-50/30"
          } space-y-4`}>
            <div className="space-y-1">
              <span className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
                Statement Summary
              </span>
              <h3 className={`text-2xl font-bold ${(data?.netProfit ?? 0) >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
                {(data?.netProfit ?? 0) >= 0 ? "Net Profit" : "Net Loss"}
              </h3>
            </div>

            <div className="text-3xl font-extrabold text-text-primary tracking-tight">
              {currency} {data?.netProfit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
            </div>

            <div className="space-y-2 pt-3 border-t border-border-light text-xs">
              <div className="flex justify-between">
                <span className="text-text-secondary">Operating Margin:</span>
                <span className="font-bold text-text-primary">{data?.profitMarginPercent.toFixed(1) ?? 0}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Revenue Recognized:</span>
                <span className="font-medium text-text-primary">{currency} {data?.income.grossRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Expenses Deducted:</span>
                <span className="font-medium text-text-primary">{currency} {data?.totalExpenses.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>

            <Button
              className="w-full mt-2"
              variant="outline"
              size="sm"
              onClick={handleDownloadPDF}
            >
              <Download className="w-3.5 h-3.5 mr-1" />
              <span>Download Official P&L</span>
            </Button>
          </Card>

          {/* Quick Guidance Box */}
          <Card className="p-4 border border-border-neutral bg-white space-y-2 text-xs text-text-secondary">
            <div className="font-semibold text-text-primary flex items-center gap-1.5">
              <PieChart className="w-3.5 h-3.5 text-brand-primary" />
              <span>Educational Standard Compliance</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              This statement complies with educational GAAP and IFRS principles for single-tier revenue and expense reporting. Full double-entry balance sheets and tax returns require closing entries into equity accounts.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
