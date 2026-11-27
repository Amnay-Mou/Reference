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
import { generatePayoutReceiptPDF } from "@/lib/pdf-generator";

interface VendorOption {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  taxId: string | null;
}

interface ExpenseOption {
  id: string;
  expenseNumber: string | null;
  vendorId: string | null;
  vendorName: string | null;
  category: string;
  amount: number;
  totalAmount: number;
  paidAmount: number;
  status: string;
  currency: string;
  expenseDate: string;
}

interface PayoutReceipt {
  id: string;
  receiptNumber: string;
  vendorId: string | null;
  vendorName: string | null;
  expenseId: string | null;
  paymentDate: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  reference: string | null;
  notes: string | null;
  createdAt: string;
  vendor: VendorOption | null;
  expense: ExpenseOption | null;
}

interface SummaryData {
  totalDisbursed: number;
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

function PayoutReceiptsContent() {
  const searchParams = useSearchParams();
  const urlExpenseId = searchParams.get("expenseId");
  const urlVendorId = searchParams.get("vendorId");
  const urlRecordNew = searchParams.get("recordNew");

  const [payouts, setPayouts] = useState<PayoutReceipt[]>([]);
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [expenses, setExpenses] = useState<ExpenseOption[]>([]);
  const [businessProfile, setBusinessProfile] = useState<any>(null);

  const [summary, setSummary] = useState<SummaryData>({
    totalDisbursed: 0,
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
  const [editingPayout, setEditingPayout] = useState<PayoutReceipt | null>(null);
  const [viewPayout, setViewPayout] = useState<PayoutReceipt | null>(null);

  // Form state
  const [formData, setFormData] = useState({
    receiptNumber: "",
    vendorId: "",
    vendorName: "",
    expenseId: "",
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

  const fetchPayouts = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (searchQuery) params.set("q", searchQuery);
      if (methodFilter !== "ALL") params.set("paymentMethod", methodFilter);
      if (urlVendorId) params.set("vendorId", urlVendorId);
      if (urlExpenseId) params.set("expenseId", urlExpenseId);

      const [pRes, vRes, eRes, bRes] = await Promise.all([
        fetch(`/api/payout-receipts?${params.toString()}`),
        fetch("/api/vendors"),
        fetch("/api/expenses"),
        fetch("/api/business"),
      ]);

      const pJson = await pRes.json();
      const vJson = await vRes.json();
      const eJson = await eRes.json();
      const bJson = await bRes.json();

      if (pJson.success) {
        setPayouts(pJson.data);
        if (pJson.summary) setSummary(pJson.summary);
      }
      if (vJson.success) setVendors(vJson.data);
      if (eJson.success) setExpenses(eJson.data);
      if (bJson.success) setBusinessProfile(bJson.data);
    } catch (err) {
      console.error("Failed to load payout receipts:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPayouts();
  }, [searchQuery, methodFilter, urlVendorId, urlExpenseId]);

  useEffect(() => {
    if (urlRecordNew === "true") {
      openCreateDrawer(urlVendorId || undefined, urlExpenseId || undefined);
    }
  }, [urlRecordNew, urlVendorId, urlExpenseId]);

  const openCreateDrawer = async (presetVendorId?: string, presetExpenseId?: string) => {
    setEditingPayout(null);
    setErrorMsg(null);

    let nextNumber = "PO-00001";
    try {
      const res = await fetch("/api/payout-receipts?action=next-number");
      const json = await res.json();
      if (json.success && json.nextNumber) nextNumber = json.nextNumber;
    } catch (e) {
      console.error("Error fetching next payout number:", e);
    }

    const businessDefaultCurrency = businessProfile?.currency || "MAD";
    let defaultVendorId = presetVendorId || "";
    let defaultVendorName = "";
    let defaultAmount = "";
    let initialCurrency = businessDefaultCurrency;

    if (presetExpenseId) {
      let matchedExp = expenses.find((e) => e.id === presetExpenseId);
      if (!matchedExp) {
        try {
          const expRes = await fetch(`/api/expenses?id=${presetExpenseId}`);
          const expJson = await expRes.json();
          if (expJson.success && expJson.data) {
            matchedExp = expJson.data;
          }
        } catch {}
      }
      if (matchedExp) {
        defaultVendorId = matchedExp.vendorId || "";
        defaultVendorName = matchedExp.vendorName || "";
        const total = matchedExp.totalAmount || matchedExp.amount;
        const balance = Math.max(0, total - (matchedExp.paidAmount || 0));
        defaultAmount = balance > 0 ? String(balance) : String(total);
        initialCurrency = matchedExp.currency || businessDefaultCurrency;
      }
    } else if (presetVendorId && vendors.length > 0) {
      const v = vendors.find((vend) => vend.id === presetVendorId);
      if (v) defaultVendorName = v.name;
    }

    setFormData({
      receiptNumber: nextNumber,
      vendorId: defaultVendorId,
      vendorName: defaultVendorName,
      expenseId: presetExpenseId || "",
      paymentDate: new Date().toISOString().split("T")[0],
      amount: defaultAmount,
      currency: initialCurrency,
      paymentMethod: "Bank Transfer",
      reference: "",
      notes: "Payment disbursed in full/partial settlement of supplier invoice.",
    });

    setDrawerOpen(true);
  };

  const openEditDrawer = (payout: PayoutReceipt) => {
    setEditingPayout(payout);
    setErrorMsg(null);
    setFormData({
      receiptNumber: payout.receiptNumber,
      vendorId: payout.vendorId || "",
      vendorName: payout.vendorName || payout.vendor?.name || "",
      expenseId: payout.expenseId || "",
      paymentDate: new Date(payout.paymentDate).toISOString().split("T")[0],
      amount: String(payout.amount),
      currency: payout.currency,
      paymentMethod: payout.paymentMethod,
      reference: payout.reference || "",
      notes: payout.notes || "",
    });
    setDrawerOpen(true);
  };

  const handleSavePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const numAmount = Number(formData.amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setErrorMsg("Payout amount must be greater than zero.");
      return;
    }

    try {
      setSaving(true);
      const method = editingPayout ? "PUT" : "POST";
      const payload = editingPayout
        ? { ...formData, id: editingPayout.id }
        : formData;

      const res = await fetch("/api/payout-receipts", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (json.success) {
        setSuccessMsg(
          editingPayout
            ? `Payout ${formData.receiptNumber} updated successfully.`
            : `Payout Voucher ${json.data.receiptNumber} recorded successfully.`
        );
        setTimeout(() => setSuccessMsg(null), 3500);
        setDrawerOpen(false);
        fetchPayouts();
      } else {
        setErrorMsg(json.error || "Failed to save payout.");
      }
    } catch (err) {
      setErrorMsg("Error communicating with server.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePayout = async (id: string, refNum: string) => {
    if (
      !confirm(
        `Are you sure you want to delete payout voucher ${refNum}? The expense bill balance will be restored.`
      )
    ) {
      return;
    }

    try {
      const res = await fetch(`/api/payout-receipts?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(`Payout voucher ${refNum} deleted.`);
        setTimeout(() => setSuccessMsg(null), 3000);
        if (viewPayout?.id === id) setViewDrawerOpen(false);
        fetchPayouts();
      } else {
        setErrorMsg(json.error || "Failed to delete payout.");
      }
    } catch (err) {
      setErrorMsg("Error communicating with server.");
    }
  };

  const handleDownloadPDF = (p: PayoutReceipt) => {
    let expenseData: any = null;
    if (p.expense) {
      const total = p.expense.totalAmount || p.expense.amount;
      const remaining = Math.max(0, total - (p.expense.paidAmount || 0));
      expenseData = {
        expenseNumber: p.expense.expenseNumber,
        category: p.expense.category,
        totalAmount: total,
        paidAmount: p.expense.paidAmount || p.amount,
        remainingBalance: remaining,
      };
    }

    const doc = generatePayoutReceiptPDF({
      receiptNumber: p.receiptNumber,
      paymentDate: p.paymentDate,
      amount: p.amount,
      currency: p.currency,
      paymentMethod: p.paymentMethod,
      reference: p.reference,
      notes: p.notes,
      business: businessProfile || { name: "Amnay all", currency: "MAD" },
      vendor: p.vendor,
      vendorName: p.vendorName,
      expense: expenseData,
    });

    doc.save(`Payout_${p.receiptNumber}.pdf`);
  };

  const handleExportCSV = () => {
    const rows = [
      ["Voucher No.", "Vendor / Payee", "Expense Bill", "Date", "Payment Method", "Reference", "Amount", "Currency"],
      ...payouts.map((p) => [
        `"${p.receiptNumber}"`,
        `"${p.vendor?.name || p.vendorName || "Vendor"}"`,
        `"${p.expense?.expenseNumber || "General Settlement"}"`,
        `"${new Date(p.paymentDate).toLocaleDateString()}"`,
        `"${p.paymentMethod}"`,
        `"${p.reference || ""}"`,
        p.amount,
        `"${p.currency}"`,
      ]),
    ];

    const csvContent =
      "data:text/csv;charset=utf-8," + rows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "refrens_payout_receipts.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === payouts.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(payouts.map((p) => p.id));
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const vendorExpenses = expenses.filter(
    (e) => (formData.vendorId && e.vendorId === formData.vendorId) || !formData.vendorId
  );

  const selectedExpense = expenses.find((e) => e.id === formData.expenseId);
  const selectedExpenseRemaining = selectedExpense
    ? Math.max(0, (selectedExpense.totalAmount || selectedExpense.amount) - (selectedExpense.paidAmount || 0))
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
            <span>Purchases & Expenses</span>
            {urlExpenseId && (
              <>
                <span>/</span>
                <span className="text-brand-primary font-medium">Filtered by Expense</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl md:text-2xl font-bold text-text-primary tracking-tight">
              Payout Receipts & Vouchers
            </h1>
            <Badge variant="brand" className="font-semibold">
              {summary.count} Vouchers
            </Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Record supplier payouts, settle vendor bills, and issue official payout disbursement vouchers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {urlExpenseId && (
            <Link href="/payout-receipts">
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
            <span>Record Payout</span>
          </Button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4 border-l-4 border-l-brand-primary">
          <div className="flex items-center justify-between text-xs text-text-secondary mb-1">
            <span>Total Disbursed Spends</span>
            <DollarSign className="w-4 h-4 text-brand-primary" />
          </div>
          <div className="text-xl font-bold text-text-primary">
            {summary.currency}{" "}
            {summary.totalDisbursed.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="text-[11px] text-text-muted mt-1">
            Total outbound vendor disbursements
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-emerald-500">
          <div className="flex items-center justify-between text-xs text-text-secondary mb-1">
            <span>Vouchers Issued</span>
            <FileCheck2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-xl font-bold text-text-primary">
            {summary.count} Vouchers
          </div>
          <div className="text-[11px] text-text-muted mt-1">
            Official payout proof documents
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-blue-500">
          <div className="flex items-center justify-between text-xs text-text-secondary mb-1">
            <span>Average Payout</span>
            <CreditCard className="w-4 h-4 text-blue-500" />
          </div>
          <div className="text-xl font-bold text-text-primary">
            {summary.currency}{" "}
            {(summary.count > 0 ? summary.totalDisbursed / summary.count : 0).toLocaleString(
              undefined,
              { minimumFractionDigits: 2, maximumFractionDigits: 2 }
            )}
          </div>
          <div className="text-[11px] text-text-muted mt-1">
            Average supplier settlement amount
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
              placeholder="Search vouchers by ref, vendor, or expense..."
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

      {/* Payouts Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
              <tr>
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    checked={payouts.length > 0 && selectedIds.length === payouts.length}
                    onChange={toggleSelectAll}
                    className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                  />
                </th>
                <th className="p-3">Voucher No.</th>
                <th className="p-3">Vendor / Payee</th>
                <th className="p-3">Expense Bill</th>
                <th className="p-3">Disbursement Date</th>
                <th className="p-3">Payment Method</th>
                <th className="p-3">Reference / Cheque</th>
                <th className="p-3 text-right">Amount Disbursed</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-text-muted">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto text-brand-primary mb-2" />
                    <span>Loading payout receipts...</span>
                  </td>
                </tr>
              ) : payouts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-12 text-center">
                    <div className="max-w-md mx-auto space-y-3">
                      <FileCheck2 className="w-8 h-8 text-text-muted mx-auto" />
                      <h3 className="text-sm font-bold text-text-primary">
                        No payout vouchers found
                      </h3>
                      <p className="text-xs text-text-secondary">
                        {searchQuery || methodFilter !== "ALL"
                          ? "Try resetting filters to display all records."
                          : "Record supplier disbursements against expense bills."}
                      </p>
                      <Button size="sm" onClick={() => openCreateDrawer()}>
                        <Plus className="w-4 h-4 mr-1" />
                        <span>Record First Payout</span>
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : (
                payouts.map((p) => {
                  const isSelected = selectedIds.includes(p.id);
                  const payeeName = p.vendor?.name || p.vendorName || "Vendor";

                  return (
                    <tr
                      key={p.id}
                      className={`hover:bg-surface-subtle/50 transition-colors ${
                        isSelected ? "bg-brand-light/20" : ""
                      }`}
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(p.id)}
                          className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                        />
                      </td>

                      <td className="p-3 font-semibold text-text-primary">
                        <button
                          type="button"
                          onClick={() => {
                            setViewPayout(p);
                            setViewDrawerOpen(true);
                          }}
                          className="hover:text-brand-primary hover:underline text-left"
                        >
                          {p.receiptNumber}
                        </button>
                      </td>

                      <td className="p-3">
                        <div className="font-medium text-text-primary flex items-center gap-1.5">
                          <Building className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
                          <span>{payeeName}</span>
                        </div>
                        {p.vendor?.email && (
                          <span className="block text-[10px] text-text-muted">
                            {p.vendor.email}
                          </span>
                        )}
                      </td>

                      <td className="p-3">
                        {p.expense ? (
                          <div className="flex items-center gap-1.5">
                            <Link
                              href="/expenditures"
                              className="font-medium text-brand-primary hover:underline"
                            >
                              {p.expense.expenseNumber || "EXP"}
                            </Link>
                            <Badge
                              variant={
                                p.expense.status === "Paid"
                                  ? "success"
                                  : p.expense.status === "Partially Paid"
                                  ? "warning"
                                  : "default"
                              }
                            >
                              {p.expense.status}
                            </Badge>
                          </div>
                        ) : (
                          <span className="text-text-muted font-normal italic">
                            Unallocated Disbursement
                          </span>
                        )}
                      </td>

                      <td className="p-3 text-text-secondary whitespace-nowrap">
                        {new Date(p.paymentDate).toLocaleDateString()}
                      </td>

                      <td className="p-3 text-text-secondary whitespace-nowrap">
                        {p.paymentMethod}
                      </td>

                      <td className="p-3 text-text-secondary">
                        {p.reference || "—"}
                      </td>

                      <td className="p-3 text-right font-bold text-text-primary whitespace-nowrap">
                        {p.currency}{" "}
                        {p.amount.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })}
                      </td>

                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setViewPayout(p);
                              setViewDrawerOpen(true);
                            }}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Quick View Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDownloadPDF(p)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Download Voucher PDF"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditDrawer(p)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle"
                            title="Edit Voucher"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeletePayout(p.id, p.receiptNumber)}
                            className="p-1.5 rounded text-text-muted hover:text-red-600 hover:bg-red-50"
                            title="Delete Voucher"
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

      {/* Record / Edit Payout Drawer */}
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
                  {editingPayout ? "Edit Payout Voucher" : "Record Supplier Payout"}
                </h3>
                <p className="text-xs text-text-secondary">
                  Settles vendor expense bills and issues proof of disbursement.
                </p>
              </div>
              <button
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-md text-text-muted hover:text-text-primary"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePayout} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {errorMsg && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Voucher Number
                  </label>
                  <input
                    type="text"
                    value={formData.receiptNumber}
                    onChange={(e) =>
                      setFormData({ ...formData, receiptNumber: e.target.value })
                    }
                    placeholder="PO-00001"
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary font-mono text-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Disbursement Date <span className="text-red-500">*</span>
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
                  Vendor / Supplier
                </label>
                <select
                  value={formData.vendorId}
                  onChange={(e) => {
                    const selId = e.target.value;
                    const v = vendors.find((vend) => vend.id === selId);
                    const businessDefaultCurrency = businessProfile?.currency || "MAD";
                    const currencyChanged = formData.currency !== businessDefaultCurrency;
                    setFormData({
                      ...formData,
                      vendorId: selId,
                      vendorName: v ? v.name : formData.vendorName,
                      expenseId: "", // reset expense selection
                      currency: businessDefaultCurrency,
                      amount: currencyChanged ? "" : formData.amount,
                    });
                  }}
                  className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs mb-1.5"
                >
                  <option value="">Select Existing Vendor (or type name below)</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={formData.vendorName}
                  onChange={(e) =>
                    setFormData({ ...formData, vendorName: e.target.value })
                  }
                  placeholder="Or enter vendor / payee name directly..."
                  className="w-full h-8 px-3 border border-border-light rounded-lg focus:outline-none focus:border-brand-primary text-xs"
                />
              </div>

              <div>
                <label className="block font-semibold text-text-primary mb-1">
                  Linked Expense Bill (Optional)
                </label>
                <select
                  value={formData.expenseId}
                  onChange={(e) => {
                    const expId = e.target.value;
                    const businessDefaultCurrency = businessProfile?.currency || "MAD";
                    const exp = expenses.find((ex) => ex.id === expId);
                    const targetCurrency = exp?.currency || businessDefaultCurrency;
                    const currencyChanged = targetCurrency !== formData.currency;

                    let newAmount = "";
                    if (exp) {
                      const total = exp.totalAmount || exp.amount;
                      const balance = Math.max(0, total - (exp.paidAmount || 0));
                      newAmount = currencyChanged ? "" : (formData.amount || (balance > 0 ? String(balance) : String(total)));
                    } else {
                      newAmount = currencyChanged ? "" : formData.amount;
                    }

                    setFormData({
                      ...formData,
                      expenseId: expId,
                      currency: targetCurrency,
                      amount: newAmount,
                    });
                  }}
                  className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs"
                >
                  <option value="">No specific expense (General Disbursement)</option>
                  {vendorExpenses.map((exp) => {
                    const total = exp.totalAmount || exp.amount;
                    const balance = Math.max(0, total - (exp.paidAmount || 0));
                    return (
                      <option key={exp.id} value={exp.id}>
                        {exp.expenseNumber || "EXP"} ({exp.category}) — Total: {exp.currency} {total.toLocaleString()} (Bal: {exp.currency} {balance.toLocaleString()}) [{exp.status}]
                      </option>
                    );
                  })}
                </select>

                {selectedExpenseRemaining !== null && (
                  <div className="mt-1.5 p-2 bg-purple-50 rounded-lg border border-purple-100 flex items-center justify-between text-[11px] text-brand-primary">
                    <span>Remaining Unpaid Bill Balance:</span>
                    <span className="font-bold">
                      {selectedExpense?.currency} {selectedExpenseRemaining.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Currency {formData.expenseId && <span className="text-text-muted text-[10px] font-normal">(Expense)</span>}
                  </label>
                  {formData.expenseId ? (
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
                    Amount Disbursed ({formData.currency}) <span className="text-red-500">*</span>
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
                    placeholder="e.g. Wire #W-294021"
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-text-primary mb-1">
                  Authorization Notes & Purpose
                </label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) =>
                    setFormData({ ...formData, notes: e.target.value })
                  }
                  placeholder="e.g. Authorized by Operations for hardware maintenance..."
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
                    <span>{editingPayout ? "Update Voucher" : "Save Payout Voucher"}</span>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Slide-over View Payout Drawer */}
      {viewDrawerOpen && viewPayout && (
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
                    Voucher {viewPayout.receiptNumber}
                  </h3>
                  <span className="text-xs text-text-secondary">
                    Disbursed to {viewPayout.vendor?.name || viewPayout.vendorName || "Vendor"}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleDownloadPDF(viewPayout)}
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
                    openEditDrawer(viewPayout);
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
                    Amount Disbursed
                  </span>
                  <div className="text-2xl font-bold text-brand-primary mt-0.5">
                    {viewPayout.currency}{" "}
                    {viewPayout.amount.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-text-secondary block">Disbursement Date</span>
                  <span className="font-bold text-text-primary">
                    {new Date(viewPayout.paymentDate).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 p-4 rounded-xl bg-surface-subtle border border-border-neutral">
                <div>
                  <span className="text-[11px] text-text-muted block">Vendor / Payee</span>
                  <span className="font-semibold text-text-primary">
                    {viewPayout.vendor?.name || viewPayout.vendorName || "Supplier"}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-text-muted block">Payment Method</span>
                  <span className="font-semibold text-text-primary">
                    {viewPayout.paymentMethod}
                  </span>
                </div>
                {viewPayout.reference && (
                  <div className="col-span-2">
                    <span className="text-[11px] text-text-muted block">Reference / Wire</span>
                    <span className="font-mono text-text-primary">
                      {viewPayout.reference}
                    </span>
                  </div>
                )}
              </div>

              {viewPayout.expense && (
                <div>
                  <h4 className="font-bold text-text-primary text-xs mb-2">
                    Expense Settlement Allocation
                  </h4>
                  <div className="p-3 bg-surface-subtle rounded-lg border border-border-neutral space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-text-secondary">Expense Number:</span>
                      <span className="font-semibold text-text-primary">
                        {viewPayout.expense.expenseNumber || "EXP"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-text-secondary">Category:</span>
                      <span className="font-semibold text-brand-primary">
                        {viewPayout.expense.category}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-text-secondary">Total Bill:</span>
                      <span className="font-semibold text-text-primary">
                        {viewPayout.currency}{" "}
                        {(viewPayout.expense.totalAmount || viewPayout.expense.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-text-secondary">Status:</span>
                      <Badge variant={viewPayout.expense.status === "Paid" ? "success" : "warning"}>
                        {viewPayout.expense.status}
                      </Badge>
                    </div>
                  </div>
                </div>
              )}

              {viewPayout.notes && (
                <div>
                  <span className="font-semibold text-text-primary block mb-1">
                    Authorization Remarks
                  </span>
                  <p className="text-text-secondary whitespace-pre-wrap bg-surface-subtle p-3 rounded-lg border border-border-light">
                    {viewPayout.notes}
                  </p>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-border-light bg-surface-subtle flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleDeletePayout(viewPayout.id, viewPayout.receiptNumber)}
                className="text-red-600 hover:bg-red-50"
              >
                <Trash2 className="w-3.5 h-3.5 mr-1" />
                <span>Delete Voucher</span>
              </Button>

              <Button size="sm" onClick={() => handleDownloadPDF(viewPayout)}>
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

export default function PayoutReceiptsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-12 text-center text-text-muted">
          <Loader2 className="w-6 h-6 animate-spin mx-auto text-brand-primary mb-2" />
          <span>Loading Payout Receipts...</span>
        </div>
      }
    >
      <PayoutReceiptsContent />
    </Suspense>
  );
}
