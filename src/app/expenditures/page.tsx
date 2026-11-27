"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CreditCard,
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
  Upload,
  Paperclip,
  Check,
  Receipt,
  PieChart,
  Tag,
  ArrowRight,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { calculateExpenseTotals } from "@/lib/invoice-utils";

interface VendorOption {
  id: string;
  name: string;
  category: string | null;
  taxId: string | null;
}

interface Expense {
  id: string;
  expenseNumber: string | null;
  category: string;
  vendorId: string | null;
  vendorName: string | null;
  expenseDate: string;
  amount: number;
  taxRate: number;
  taxAmount: number;
  totalAmount: number;
  currency: string;
  paymentMode: string;
  status: string;
  reference: string | null;
  notes: string | null;
  receiptUrl: string | null;
  receiptName: string | null;
  createdAt: string;
  vendor?: VendorOption | null;
}

interface SummaryData {
  totalSpends: number;
  totalTax: number;
  paidTotal: number;
  pendingTotal: number;
  currency: string;
  counts: {
    all: number;
    paid: number;
    pending: number;
  };
}

const CATEGORIES = [
  "Software & Cloud",
  "Office Supplies",
  "Utilities & Telecom",
  "Legal & Accounting",
  "Marketing & Ads",
  "Hardware & Equipment",
  "Subcontractor & Freelance",
  "Rent & Facilities",
  "Travel & Transport",
  "Other",
];

const PAYMENT_MODES = [
  "Bank Transfer",
  "Credit Card",
  "Cash",
  "Cheque",
  "Direct Debit",
];

const TAX_RATES = [
  { label: "0% (Tax Exempt / Nil)", value: 0 },
  { label: "5% Standard", value: 5 },
  { label: "10% Standard", value: 10 },
  { label: "14% Standard", value: 14 },
  { label: "20% Standard VAT", value: 20 },
];

function ExpendituresContent() {
  const searchParams = useSearchParams();
  const urlVendorId = searchParams.get("vendorId");
  const urlRecordNew = searchParams.get("recordNew");

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [summary, setSummary] = useState<SummaryData>({
    totalSpends: 0,
    totalTax: 0,
    paidTotal: 0,
    pendingTotal: 0,
    currency: "MAD",
    counts: { all: 0, paid: 0, pending: 0 },
  });

  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [paymentModeFilter, setPaymentModeFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Drawer states
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [viewDrawerOpen, setViewDrawerOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [viewExpense, setViewExpense] = useState<Expense | null>(null);

  // Form states
  const [formData, setFormData] = useState({
    expenseNumber: "",
    category: "Software & Cloud",
    vendorId: "",
    vendorName: "",
    expenseDate: new Date().toISOString().split("T")[0],
    amount: "0",
    taxRate: 0,
    currency: "MAD",
    paymentMode: "Bank Transfer",
    status: "Paid",
    reference: "",
    notes: "",
    receiptUrl: "",
    receiptName: "",
  });

  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Computed real-time totals for form
  const computedTotals = calculateExpenseTotals(
    Number(formData.amount) || 0,
    formData.taxRate
  );

  const fetchExpenses = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (searchQuery) params.set("q", searchQuery);
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (categoryFilter !== "ALL") params.set("category", categoryFilter);
      if (paymentModeFilter !== "ALL") params.set("paymentMode", paymentModeFilter);
      if (urlVendorId) params.set("vendorId", urlVendorId);

      const [expRes, venRes] = await Promise.all([
        fetch(`/api/expenses?${params.toString()}`),
        fetch("/api/vendors"),
      ]);

      const expJson = await expRes.json();
      const venJson = await venRes.json();

      if (expJson.success) {
        setExpenses(expJson.data);
        if (expJson.summary) {
          setSummary(expJson.summary);
        }
      }

      if (venJson.success) {
        setVendors(venJson.data);
      }
    } catch (err) {
      console.error("Failed to fetch expenses:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchExpenses();
  }, [searchQuery, statusFilter, categoryFilter, paymentModeFilter, urlVendorId]);

  // Open drawer if requested by URL params
  useEffect(() => {
    if (urlRecordNew === "true") {
      openCreateDrawer(urlVendorId || undefined);
    }
  }, [urlRecordNew, urlVendorId]);

  const openCreateDrawer = async (presetVendorId?: string) => {
    setEditingExpense(null);
    setErrorMsg(null);

    let nextNumber = "EXP-00001";
    try {
      const res = await fetch("/api/expenses?action=next-number");
      const json = await res.json();
      if (json.success && json.nextNumber) {
        nextNumber = json.nextNumber;
      }
    } catch (e) {
      console.error("Error fetching next expense number:", e);
    }

    let defaultVendorName = "";
    if (presetVendorId && vendors.length > 0) {
      const matched = vendors.find((v) => v.id === presetVendorId);
      if (matched) defaultVendorName = matched.name;
    }

    setFormData({
      expenseNumber: nextNumber,
      category: "Software & Cloud",
      vendorId: presetVendorId || "",
      vendorName: defaultVendorName,
      expenseDate: new Date().toISOString().split("T")[0],
      amount: "",
      taxRate: 20,
      currency: "MAD",
      paymentMode: "Bank Transfer",
      status: "Paid",
      reference: "",
      notes: "",
      receiptUrl: "",
      receiptName: "",
    });

    setDrawerOpen(true);
  };

  const openEditDrawer = (exp: Expense) => {
    setEditingExpense(exp);
    setErrorMsg(null);
    setFormData({
      expenseNumber: exp.expenseNumber || "",
      category: exp.category,
      vendorId: exp.vendorId || "",
      vendorName: exp.vendorName || "",
      expenseDate: new Date(exp.expenseDate).toISOString().split("T")[0],
      amount: String(exp.amount),
      taxRate: exp.taxRate || 0,
      currency: exp.currency || "MAD",
      paymentMode: exp.paymentMode || "Bank Transfer",
      status: exp.status || "Paid",
      reference: exp.reference || "",
      notes: exp.notes || "",
      receiptUrl: exp.receiptUrl || "",
      receiptName: exp.receiptName || "",
    });
    setDrawerOpen(true);
  };

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setUploadingReceipt(true);
      setErrorMsg(null);

      const form = new FormData();
      form.append("file", file);

      const res = await fetch("/api/expenses/upload", {
        method: "POST",
        body: form,
      });

      const json = await res.json();
      if (json.success) {
        setFormData((prev) => ({
          ...prev,
          receiptUrl: json.url,
          receiptName: json.fileName,
        }));
        setSuccessMsg("Receipt uploaded successfully.");
        setTimeout(() => setSuccessMsg(null), 3000);
      } else {
        setErrorMsg(json.error || "Receipt upload failed.");
      }
    } catch (err) {
      setErrorMsg("Error uploading receipt.");
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleRemoveReceipt = () => {
    setFormData((prev) => ({
      ...prev,
      receiptUrl: "",
      receiptName: "",
    }));
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const numAmount = Number(formData.amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setErrorMsg("Please enter a valid positive expense amount.");
      return;
    }

    try {
      setSaving(true);
      const method = editingExpense ? "PUT" : "POST";
      const payload = editingExpense
        ? { ...formData, id: editingExpense.id }
        : formData;

      const res = await fetch("/api/expenses", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (json.success) {
        setSuccessMsg(
          editingExpense
            ? `Expense ${formData.expenseNumber} updated successfully.`
            : `Expense ${json.data.expenseNumber} recorded successfully.`
        );
        setTimeout(() => setSuccessMsg(null), 3500);
        setDrawerOpen(false);
        fetchExpenses();
        if (viewExpense && editingExpense && viewExpense.id === editingExpense.id) {
          setViewExpense(json.data);
        }
      } else {
        setErrorMsg(json.error || "Failed to save expense.");
      }
    } catch (err) {
      setErrorMsg("Error communicating with server.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async (id: string, refNum: string) => {
    if (
      !confirm(
        `Are you sure you want to delete expense ${refNum}? This action cannot be undone.`
      )
    ) {
      return;
    }

    try {
      const res = await fetch(`/api/expenses?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(`Expense ${refNum} deleted.`);
        setTimeout(() => setSuccessMsg(null), 3000);
        if (viewExpense?.id === id) setViewDrawerOpen(false);
        fetchExpenses();
      } else {
        setErrorMsg(json.error || "Failed to delete expense.");
      }
    } catch (err) {
      setErrorMsg("Error communicating with server.");
    }
  };

  const handleExportCSV = () => {
    const rows = [
      [
        "Ref No.",
        "Category",
        "Vendor",
        "Expense Date",
        "Payment Mode",
        "Base Amount",
        "Tax Rate",
        "Tax Amount",
        "Total Amount",
        "Currency",
        "Status",
        "Reference",
        "Receipt Attached",
      ],
      ...expenses.map((e) => [
        `"${e.expenseNumber || ""}"`,
        `"${e.category}"`,
        `"${e.vendorName || e.vendor?.name || ""}"`,
        `"${new Date(e.expenseDate).toLocaleDateString()}"`,
        `"${e.paymentMode}"`,
        e.amount,
        `${e.taxRate}%`,
        e.taxAmount,
        e.totalAmount,
        `"${e.currency}"`,
        `"${e.status}"`,
        `"${e.reference || ""}"`,
        `"${e.receiptUrl ? "Yes" : "No"}"`,
      ]),
    ];

    const csvContent =
      "data:text/csv;charset=utf-8," + rows.map((r) => r.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "refrens_expenses.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === expenses.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(expenses.map((e) => e.id));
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
            {urlVendorId && (
              <>
                <span>/</span>
                <span className="text-brand-primary font-medium">Filtered by Vendor</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl md:text-2xl font-bold text-text-primary tracking-tight">
              Purchases & Expenses Dashboard
            </h1>
            <Badge variant="brand" className="font-semibold">
              {summary.counts.all} Records
            </Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Track business expenditures, supplier invoices, tax deductions, and attach receipt bills.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {urlVendorId && (
            <Link href="/expenditures">
              <Button variant="secondary" size="sm" className="text-xs">
                <span>Clear Vendor Filter</span>
              </Button>
            </Link>
          )}

          <Button variant="secondary" size="sm" onClick={handleExportCSV}>
            <Download className="w-3.5 h-3.5 mr-1 text-text-secondary" />
            <span>Export CSV</span>
          </Button>

          <Button size="sm" onClick={() => openCreateDrawer()}>
            <Plus className="w-4 h-4 mr-1" />
            <span>Record New Expense</span>
          </Button>
        </div>
      </div>

      {/* Summary KPI Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 border-l-4 border-l-brand-primary">
          <div className="flex items-center justify-between text-xs text-text-secondary mb-1">
            <span>Total Spends</span>
            <DollarSign className="w-4 h-4 text-brand-primary" />
          </div>
          <div className="text-xl font-bold text-text-primary">
            {summary.currency}{" "}
            {summary.totalSpends.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="text-[11px] text-text-muted mt-1">
            All recorded operational disbursements
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-emerald-500">
          <div className="flex items-center justify-between text-xs text-text-secondary mb-1">
            <span>Settled / Paid</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-xl font-bold text-text-primary">
            {summary.currency}{" "}
            {summary.paidTotal.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="text-[11px] text-text-muted mt-1">
            {summary.counts.paid} paid bills
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-amber-500">
          <div className="flex items-center justify-between text-xs text-text-secondary mb-1">
            <span>Pending Payment</span>
            <AlertCircle className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-xl font-bold text-text-primary">
            {summary.currency}{" "}
            {summary.pendingTotal.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="text-[11px] text-text-muted mt-1">
            {summary.counts.pending} bills awaiting payment
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-blue-500">
          <div className="flex items-center justify-between text-xs text-text-secondary mb-1">
            <span>Tax / VAT Paid</span>
            <Tag className="w-4 h-4 text-blue-500" />
          </div>
          <div className="text-xl font-bold text-text-primary">
            {summary.currency}{" "}
            {summary.totalTax.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="text-[11px] text-text-muted mt-1">
            Recoverable & deductible input tax
          </div>
        </Card>
      </div>

      {/* Filter and Search Bar */}
      <Card className="p-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-text-muted absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search expenses by ref, vendor, notes..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-surface-subtle border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
            {/* Category Dropdown */}
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-8 px-2.5 text-xs bg-surface-subtle border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
            >
              <option value="ALL">All Categories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            {/* Payment Mode Dropdown */}
            <select
              value={paymentModeFilter}
              onChange={(e) => setPaymentModeFilter(e.target.value)}
              className="h-8 px-2.5 text-xs bg-surface-subtle border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
            >
              <option value="ALL">All Payment Modes</option>
              {PAYMENT_MODES.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </select>

            {/* Status Pills */}
            <div className="flex items-center gap-1 bg-surface-subtle p-0.5 rounded-lg border border-border-neutral">
              {["ALL", "Paid", "Pending"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st === "ALL" ? "ALL" : st)}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors ${
                    (statusFilter === "ALL" && st === "ALL") || statusFilter === st
                      ? "bg-white text-text-primary shadow-xs"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {/* Expenses Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
              <tr>
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    checked={expenses.length > 0 && selectedIds.length === expenses.length}
                    onChange={toggleSelectAll}
                    className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                  />
                </th>
                <th className="p-3">Ref No.</th>
                <th className="p-3">Category</th>
                <th className="p-3">Vendor / Payee</th>
                <th className="p-3">Date</th>
                <th className="p-3">Payment Mode</th>
                <th className="p-3 text-right">Base Amount</th>
                <th className="p-3 text-right">Tax</th>
                <th className="p-3 text-right">Total Amount</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-center">Receipt</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {loading ? (
                <tr>
                  <td colSpan={12} className="p-8 text-center text-text-muted">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto text-brand-primary mb-2" />
                    <span>Loading expense records...</span>
                  </td>
                </tr>
              ) : expenses.length === 0 ? (
                <tr>
                  <td colSpan={12} className="p-12 text-center">
                    <div className="max-w-md mx-auto space-y-3">
                      <Receipt className="w-8 h-8 text-text-muted mx-auto" />
                      <h3 className="text-sm font-bold text-text-primary">
                        No expense records found
                      </h3>
                      <p className="text-xs text-text-secondary">
                        {searchQuery || categoryFilter !== "ALL" || statusFilter !== "ALL"
                          ? "Try clearing filters to display all transactions."
                          : "Start recording your operational expenses and vendor purchases."}
                      </p>
                      <Button size="sm" onClick={() => openCreateDrawer()}>
                        <Plus className="w-4 h-4 mr-1" />
                        <span>Record First Expense</span>
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : (
                expenses.map((exp) => {
                  const isSelected = selectedIds.includes(exp.id);
                  const displayTotal = exp.totalAmount || exp.amount;

                  return (
                    <tr
                      key={exp.id}
                      className={`hover:bg-surface-subtle/50 transition-colors ${
                        isSelected ? "bg-brand-light/20" : ""
                      }`}
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(exp.id)}
                          className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                        />
                      </td>

                      <td className="p-3 font-semibold text-text-primary">
                        <button
                          type="button"
                          onClick={() => {
                            setViewExpense(exp);
                            setViewDrawerOpen(true);
                          }}
                          className="hover:text-brand-primary hover:underline text-left"
                        >
                          {exp.expenseNumber || "EXP"}
                        </button>
                        {exp.reference && (
                          <span className="block text-[10px] text-text-muted">
                            Ref: {exp.reference}
                          </span>
                        )}
                      </td>

                      <td className="p-3">
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-purple-50 text-brand-primary border border-purple-100">
                          {exp.category}
                        </span>
                      </td>

                      <td className="p-3">
                        {exp.vendorId ? (
                          <Link
                            href={`/vendors`}
                            className="font-medium text-text-primary hover:text-brand-primary hover:underline flex items-center gap-1"
                          >
                            <Building className="w-3 h-3 text-text-muted" />
                            <span>{exp.vendorName || exp.vendor?.name}</span>
                          </Link>
                        ) : (
                          <span className="text-text-primary font-medium">
                            {exp.vendorName || "—"}
                          </span>
                        )}
                      </td>

                      <td className="p-3 text-text-secondary whitespace-nowrap">
                        {new Date(exp.expenseDate).toLocaleDateString()}
                      </td>

                      <td className="p-3 text-text-secondary whitespace-nowrap">
                        {exp.paymentMode}
                      </td>

                      <td className="p-3 text-right text-text-secondary whitespace-nowrap">
                        {exp.currency} {exp.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>

                      <td className="p-3 text-right text-text-secondary whitespace-nowrap">
                        {exp.taxAmount > 0 ? (
                          <span>
                            {exp.currency} {exp.taxAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}{" "}
                            <span className="text-[10px] text-text-muted">({exp.taxRate}%)</span>
                          </span>
                        ) : (
                          <span className="text-text-muted">0.00</span>
                        )}
                      </td>

                      <td className="p-3 text-right font-bold text-text-primary whitespace-nowrap">
                        {exp.currency}{" "}
                        {displayTotal.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })}
                      </td>

                      <td className="p-3">
                        <Badge variant={exp.status === "Paid" ? "success" : "warning"}>
                          {exp.status}
                        </Badge>
                      </td>

                      <td className="p-3 text-center">
                        {exp.receiptUrl ? (
                          <a
                            href={exp.receiptUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center p-1 rounded hover:bg-surface-subtle text-brand-primary"
                            title={`View Receipt (${exp.receiptName || "Attachment"})`}
                          >
                            <Paperclip className="w-3.5 h-3.5" />
                          </a>
                        ) : (
                          <span className="text-text-muted text-[11px]">—</span>
                        )}
                      </td>

                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setViewExpense(exp);
                              setViewDrawerOpen(true);
                            }}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle transition-colors"
                            title="Quick View Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditDrawer(exp)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle transition-colors"
                            title="Edit Expense"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleDeleteExpense(exp.id, exp.expenseNumber || "EXP")
                            }
                            className="p-1.5 rounded text-text-muted hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Delete Expense"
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

      {/* Record / Edit Expense Slide-over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
          />

          <div className="relative w-full max-w-lg bg-white shadow-2xl h-full flex flex-col z-10">
            {/* Drawer Header */}
            <div className="p-4 border-b border-border-light flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-text-primary">
                  {editingExpense ? "Edit Expense Bill" : "Record New Business Expense"}
                </h3>
                <p className="text-xs text-text-secondary">
                  Track vendor costs, deductible taxes, and attach receipt bills.
                </p>
              </div>
              <button
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-md text-text-muted hover:text-text-primary"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Form */}
            <form onSubmit={handleSaveExpense} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {errorMsg && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Expense Ref No.
                  </label>
                  <input
                    type="text"
                    value={formData.expenseNumber}
                    onChange={(e) =>
                      setFormData({ ...formData, expenseNumber: e.target.value })
                    }
                    placeholder="EXP-00001"
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary font-mono text-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Date <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.expenseDate}
                    onChange={(e) =>
                      setFormData({ ...formData, expenseDate: e.target.value })
                    }
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-text-primary mb-1">
                  Category <span className="text-red-500">*</span>
                </label>
                <select
                  value={formData.category}
                  onChange={(e) =>
                    setFormData({ ...formData, category: e.target.value })
                  }
                  className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-text-primary">
                    Vendor / Payee
                  </label>
                  <Link
                    href="/vendors"
                    target="_blank"
                    className="text-[11px] text-brand-primary hover:underline flex items-center gap-0.5"
                  >
                    <span>+ New Vendor</span>
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                </div>
                <select
                  value={formData.vendorId}
                  onChange={(e) => {
                    const selId = e.target.value;
                    const v = vendors.find((vend) => vend.id === selId);
                    setFormData({
                      ...formData,
                      vendorId: selId,
                      vendorName: v ? v.name : formData.vendorName,
                    });
                  }}
                  className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs mb-1.5"
                >
                  <option value="">Select Existing Vendor (or type below)</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.category || "Supplier"})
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

              {/* Financial Inputs: Amount & Tax Rate */}
              <div className="p-3.5 bg-surface-subtle border border-border-neutral rounded-xl space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-text-primary mb-1">
                      Base Amount ({formData.currency}) <span className="text-red-500">*</span>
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

                  <div>
                    <label className="block font-semibold text-text-primary mb-1">
                      Tax / VAT Rate
                    </label>
                    <select
                      value={formData.taxRate}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          taxRate: Number(e.target.value) || 0,
                        })
                      }
                      className="w-full h-9 px-2 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs"
                    >
                      {TAX_RATES.map((tr) => (
                        <option key={tr.value} value={tr.value}>
                          {tr.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Real-time Calculation Breakdown */}
                <div className="pt-2 border-t border-border-light flex items-center justify-between text-xs">
                  <div className="text-text-secondary">
                    <span>Tax: </span>
                    <span className="font-semibold text-text-primary">
                      {formData.currency}{" "}
                      {computedTotals.taxAmount.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-text-secondary">Total Amount: </span>
                    <span className="font-bold text-brand-primary text-sm">
                      {formData.currency}{" "}
                      {computedTotals.totalAmount.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                </div>
              </div>

              {/* Payment details */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Payment Mode
                  </label>
                  <select
                    value={formData.paymentMode}
                    onChange={(e) =>
                      setFormData({ ...formData, paymentMode: e.target.value })
                    }
                    className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs"
                  >
                    {PAYMENT_MODES.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Status
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({ ...formData, status: e.target.value })
                    }
                    className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs"
                  >
                    <option value="Paid">Paid</option>
                    <option value="Pending">Pending</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-text-primary mb-1">
                  Vendor Bill / Reference No.
                </label>
                <input
                  type="text"
                  value={formData.reference}
                  onChange={(e) =>
                    setFormData({ ...formData, reference: e.target.value })
                  }
                  placeholder="e.g. Invoice #FAC-2026-981"
                  className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-xs"
                />
              </div>

              {/* Receipt File Upload */}
              <div>
                <label className="block font-semibold text-text-primary mb-1">
                  Receipt / Proof Attachment
                </label>
                {formData.receiptUrl ? (
                  <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 text-brand-primary">
                      <Paperclip className="w-4 h-4 flex-shrink-0" />
                      <span className="font-medium truncate max-w-[260px]">
                        {formData.receiptName || "Uploaded Receipt"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <a
                        href={formData.receiptUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-brand-primary hover:underline"
                      >
                        Preview
                      </a>
                      <button
                        type="button"
                        onClick={handleRemoveReceipt}
                        className="p-1 text-red-500 hover:text-red-700"
                        title="Remove file"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="border border-dashed border-border-neutral rounded-lg p-4 text-center">
                    <input
                      type="file"
                      id="receipt-file"
                      accept="image/*,application/pdf"
                      onChange={handleReceiptUpload}
                      disabled={uploadingReceipt}
                      className="hidden"
                    />
                    <label
                      htmlFor="receipt-file"
                      className="cursor-pointer flex flex-col items-center justify-center space-y-1.5"
                    >
                      {uploadingReceipt ? (
                        <>
                          <Loader2 className="w-6 h-6 animate-spin text-brand-primary" />
                          <span className="text-xs text-text-secondary">
                            Uploading receipt...
                          </span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-6 h-6 text-brand-primary" />
                          <span className="text-xs font-semibold text-text-primary">
                            Upload Receipt (PDF, PNG, JPG)
                          </span>
                          <span className="text-[11px] text-text-muted">
                            Max 10MB file size
                          </span>
                        </>
                      )}
                    </label>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-text-primary mb-1">
                  Notes & Remarks
                </label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) =>
                    setFormData({ ...formData, notes: e.target.value })
                  }
                  placeholder="Additional context or purpose for this purchase..."
                  className="w-full p-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-xs"
                />
              </div>

              {/* Drawer Footer Actions */}
              <div className="pt-4 border-t border-border-light flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setDrawerOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={saving || uploadingReceipt}>
                  {saving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>{editingExpense ? "Update Expense" : "Record Expense"}</span>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Slide-over View Expense Drawer */}
      {viewDrawerOpen && viewExpense && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setViewDrawerOpen(false)}
          />

          <div className="relative w-full max-w-lg bg-white shadow-2xl h-full flex flex-col z-10 overflow-y-auto">
            {/* Drawer Header */}
            <div className="p-5 border-b border-border-light flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2.5">
                <Receipt className="w-5 h-5 text-brand-primary" />
                <div>
                  <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
                    <span>Expense {viewExpense.expenseNumber || "EXP"}</span>
                    <Badge variant={viewExpense.status === "Paid" ? "success" : "warning"}>
                      {viewExpense.status}
                    </Badge>
                  </h3>
                  <span className="text-xs text-text-secondary">
                    {new Date(viewExpense.expenseDate).toLocaleDateString(undefined, {
                      year: "numeric",
                      month: "long",
                      day: "numeric",
                    })}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setViewDrawerOpen(false);
                    openEditDrawer(viewExpense);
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

            {/* Drawer Body */}
            <div className="p-6 space-y-6 flex-1 text-xs">
              {/* Financial Highlight Card */}
              <div className="p-4 rounded-xl bg-surface-subtle border border-border-neutral space-y-2.5">
                <div className="flex justify-between text-text-secondary">
                  <span>Base Amount:</span>
                  <span className="font-semibold text-text-primary">
                    {viewExpense.currency}{" "}
                    {viewExpense.amount.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="flex justify-between text-text-secondary">
                  <span>Tax Amount ({viewExpense.taxRate}%):</span>
                  <span className="font-semibold text-text-primary">
                    {viewExpense.currency}{" "}
                    {viewExpense.taxAmount.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="pt-2 border-t border-border-neutral flex justify-between font-bold text-sm text-text-primary">
                  <span>Total Amount:</span>
                  <span className="text-brand-primary">
                    {viewExpense.currency}{" "}
                    {(viewExpense.totalAmount || viewExpense.amount).toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
              </div>

              {/* Vendor & Category Details */}
              <div className="grid grid-cols-2 gap-4 p-4 rounded-xl bg-surface-subtle border border-border-neutral">
                <div>
                  <span className="text-[11px] text-text-muted block">Category</span>
                  <span className="font-semibold text-brand-primary">
                    {viewExpense.category}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-text-muted block">Vendor / Payee</span>
                  <span className="font-semibold text-text-primary">
                    {viewExpense.vendorName || viewExpense.vendor?.name || "Not specified"}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-text-muted block">Payment Mode</span>
                  <span className="font-semibold text-text-primary">
                    {viewExpense.paymentMode}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-text-muted block">Reference / Bill No.</span>
                  <span className="font-semibold text-text-primary">
                    {viewExpense.reference || "None"}
                  </span>
                </div>
              </div>

              {/* Receipt Preview */}
              {viewExpense.receiptUrl && (
                <div>
                  <h4 className="font-bold text-text-primary text-xs mb-2 flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 text-brand-primary" />
                    <span>Receipt Document</span>
                  </h4>
                  <div className="p-3 bg-surface-subtle rounded-lg border border-border-neutral flex items-center justify-between">
                    <div className="flex items-center gap-2 truncate max-w-[280px]">
                      <FileText className="w-4 h-4 text-brand-primary flex-shrink-0" />
                      <span className="font-medium text-text-primary truncate">
                        {viewExpense.receiptName || "Attached Receipt File"}
                      </span>
                    </div>
                    <a
                      href={viewExpense.receiptUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 bg-white border border-border-neutral rounded text-brand-primary font-semibold hover:bg-surface-subtle flex items-center gap-1"
                    >
                      <span>Open File</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              )}

              {/* Notes */}
              {viewExpense.notes && (
                <div>
                  <span className="font-semibold text-text-primary block mb-1">
                    Notes & Remarks
                  </span>
                  <p className="text-text-secondary whitespace-pre-wrap bg-surface-subtle p-3 rounded-lg border border-border-light">
                    {viewExpense.notes}
                  </p>
                </div>
              )}
            </div>

            {/* Drawer Footer Actions */}
            <div className="p-4 border-t border-border-light bg-surface-subtle flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  handleDeleteExpense(viewExpense.id, viewExpense.expenseNumber || "EXP")
                }
                className="text-red-600 hover:bg-red-50"
              >
                <Trash2 className="w-3.5 h-3.5 mr-1" />
                <span>Delete Expense</span>
              </Button>

              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setViewDrawerOpen(false);
                  openEditDrawer(viewExpense);
                }}
              >
                <Edit2 className="w-3.5 h-3.5 mr-1" />
                <span>Edit Record</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ExpendituresPage() {
  return (
    <Suspense
      fallback={
        <div className="p-12 text-center text-text-muted">
          <Loader2 className="w-6 h-6 animate-spin mx-auto text-brand-primary mb-2" />
          <span>Loading Expenditures...</span>
        </div>
      }
    >
      <ExpendituresContent />
    </Suspense>
  );
}
