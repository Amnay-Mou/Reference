"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  CreditCard,
  Receipt,
  FileSpreadsheet,
  Download,
  Search,
  Filter,
  RefreshCw,
  ArrowLeft,
  Calendar,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { generateAccountsPayablePDF } from "@/lib/financial-pdf";
import { exportToCSV } from "@/lib/csv-export";

interface APItem {
  id: string;
  expenseNumber: string;
  vendorName: string;
  vendorId?: string | null;
  category: string;
  expenseDate: string;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  status: string;
}

interface APData {
  business: any;
  currency: string;
  availableCurrencies?: string[];
  periodLabel: string;
  generatedAt: string;
  totalPayable: number;
  totalPaid: number;
  expenses: APItem[];
}

export default function AccountsPayableReportPage() {
  const [data, setData] = useState<APData | null>(null);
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
        type: "payables",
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
      console.error("Failed to load payables report:", err);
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
    const doc = generateAccountsPayablePDF({
      business: data.business,
      periodLabel: data.periodLabel,
      generatedAt: data.generatedAt,
      currency,
      totalPayable: data.totalPayable,
      totalPaid: data.totalPaid,
      expenses: data.expenses,
    });
    doc.save(`Accounts_Payable_${Date.now()}.pdf`);
  };

  const handleExportCSV = () => {
    if (!data) return;
    const headers = [
      "Expense No",
      "Vendor Name",
      "Category",
      "Expense Date",
      `Total Amount (${currency})`,
      `Paid Amount (${currency})`,
      `Balance Due (${currency})`,
      "Status",
    ];

    const rows = data.expenses.map((exp) => [
      exp.expenseNumber,
      exp.vendorName,
      exp.category,
      new Date(exp.expenseDate).toLocaleDateString(),
      exp.totalAmount,
      exp.paidAmount,
      exp.balanceDue,
      exp.status,
    ]);

    exportToCSV("Accounts_Payable_Bills", headers, rows);
  };

  const pendingBillsCount = data?.expenses.filter((e) => e.balanceDue > 0).length ?? 0;
  const settledBillsCount = data?.expenses.filter((e) => e.balanceDue === 0).length ?? 0;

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
              Accounts Payable (AP) Report
            </h1>
            <Badge variant="trial" className="text-xs">
              Live Liabilities
            </Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Period: <span className="font-semibold text-text-primary">{data?.periodLabel || "All Time"}</span>. Monitor logged vendor bills, settled amounts, and outstanding payable obligations.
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
            <span className="text-xs font-medium text-text-secondary">Outstanding Payables</span>
            <div className="w-7 h-7 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center">
              <CreditCard className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-orange-700">
            {currency} {data?.totalPayable.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <p className="text-[11px] text-text-muted">Unsettled vendor obligations</p>
        </Card>

        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Settled Vendor Bills</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-emerald-700">
            {currency} {data?.totalPaid.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? "0.00"}
          </div>
          <p className="text-[11px] text-text-muted">Paid out to suppliers</p>
        </Card>

        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Pending Bills</span>
            <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <AlertCircle className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-rose-600">
            {pendingBillsCount}
          </div>
          <p className="text-[11px] text-text-muted">Bills with remaining balance</p>
        </Card>

        <Card className="p-4 border border-border-neutral bg-white space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Total Bills Logged</span>
            <div className="w-7 h-7 rounded-lg bg-purple-50 text-brand-primary flex items-center justify-center">
              <Receipt className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-bold text-text-primary">
            {data?.expenses.length ?? 0}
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
              placeholder="Search bill, vendor, or category..."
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
              <option value="PENDING">Pending Bills</option>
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

      {/* Payables Bills Table */}
      <Card className="overflow-hidden border border-border-neutral bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
              <tr>
                <th className="p-3">Bill / Ref #</th>
                <th className="p-3">Vendor / Payee</th>
                <th className="p-3">Category</th>
                <th className="p-3">Bill Date</th>
                <th className="p-3 text-right">Total Bill</th>
                <th className="p-3 text-right">Paid Amount</th>
                <th className="p-3 text-right">Balance Due</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-text-muted">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-brand-primary" />
                    Loading accounts payable...
                  </td>
                </tr>
              ) : data?.expenses && data.expenses.length > 0 ? (
                data.expenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-surface-subtle/50 transition-colors">
                    <td className="p-3 font-semibold text-brand-primary whitespace-nowrap">
                      {exp.expenseNumber}
                    </td>
                    <td className="p-3 font-medium text-text-primary">{exp.vendorName}</td>
                    <td className="p-3 text-text-secondary">
                      <span className="px-2 py-0.5 rounded-md bg-surface-subtle border border-border-light text-[11px]">
                        {exp.category}
                      </span>
                    </td>
                    <td className="p-3 text-text-secondary whitespace-nowrap">
                      {new Date(exp.expenseDate).toLocaleDateString()}
                    </td>
                    <td className="p-3 text-right font-medium text-text-primary whitespace-nowrap">
                      {currency} {exp.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="p-3 text-right text-emerald-700 whitespace-nowrap">
                      {currency} {exp.paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="p-3 text-right font-bold text-orange-700 whitespace-nowrap">
                      {currency} {exp.balanceDue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="p-3">
                      {exp.balanceDue <= 0 ? (
                        <Badge variant="success" className="text-[10px]">
                          Settled
                        </Badge>
                      ) : (
                        <Badge variant="trial" className="text-[10px]">
                          Pending
                        </Badge>
                      )}
                    </td>
                    <td className="p-3 text-right">
                      <Link href={`/expenditures`}>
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
                    No vendor bills match the current filters.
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
