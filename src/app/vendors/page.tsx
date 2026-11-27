"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Truck,
  Plus,
  Search,
  Filter,
  Download,
  Trash2,
  Edit2,
  X,
  Building,
  Mail,
  Phone,
  Globe,
  CreditCard,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Eye,
  FileText,
  DollarSign,
  ArrowRight,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";

interface VendorExpense {
  id: string;
  expenseNumber: string | null;
  category: string;
  amount: number;
  totalAmount: number;
  expenseDate: string;
  status: string;
  paymentMode: string;
}

interface Vendor {
  id: string;
  name: string;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  category: string | null;
  country: string;
  city: string | null;
  address: string | null;
  currency: string;
  taxId: string | null;
  bankDetails: string | null;
  status: string;
  notes: string | null;
  createdAt: string;
  totalSpent: number;
  expenses?: VendorExpense[];
  _count?: {
    expenses: number;
  };
}

export default function VendorsPage() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [businessCurrency, setBusinessCurrency] = useState("MAD");

  // Drawer states
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [viewDrawerOpen, setViewDrawerOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);
  const [viewVendor, setViewVendor] = useState<Vendor | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Form State
  const [formData, setFormData] = useState({
    name: "",
    contactPerson: "",
    email: "",
    phone: "",
    category: "Software & Cloud",
    country: "Morocco",
    city: "",
    address: "",
    currency: "MAD",
    taxId: "",
    bankDetails: "",
    status: "Active",
    notes: "",
  });

  const fetchVendors = async (query = "") => {
    try {
      setLoading(true);
      const res = await fetch(`/api/vendors${query ? `?q=${encodeURIComponent(query)}` : ""}`);
      const json = await res.json();
      if (json.success) {
        setVendors(json.data);
      }
    } catch (err) {
      console.error("Failed to load vendors:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVendors(searchQuery);
    fetch("/api/business")
      .then((r) => r.json())
      .then((d) => {
        if (d.success && d.data?.currency) {
          setBusinessCurrency(d.data.currency);
        }
      })
      .catch(() => {});
  }, [searchQuery]);

  const openCreateDrawer = () => {
    setEditingVendor(null);
    setFormData({
      name: "",
      contactPerson: "",
      email: "",
      phone: "",
      category: "Software & Cloud",
      country: "Morocco",
      city: "",
      address: "",
      currency: businessCurrency || "MAD",
      taxId: "",
      bankDetails: "",
      status: "Active",
      notes: "",
    });
    setErrorMsg(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (vendor: Vendor) => {
    setEditingVendor(vendor);
    setFormData({
      name: vendor.name,
      contactPerson: vendor.contactPerson || "",
      email: vendor.email || "",
      phone: vendor.phone || "",
      category: vendor.category || "Other",
      country: vendor.country || "Morocco",
      city: vendor.city || "",
      address: vendor.address || "",
      currency: vendor.currency || "MAD",
      taxId: vendor.taxId || "",
      bankDetails: vendor.bankDetails || "",
      status: vendor.status || "Active",
      notes: vendor.notes || "",
    });
    setErrorMsg(null);
    setDrawerOpen(true);
  };

  const openViewDrawer = async (vendorId: string) => {
    try {
      const res = await fetch(`/api/vendors?id=${vendorId}`);
      const json = await res.json();
      if (json.success) {
        setViewVendor(json.data);
        setViewDrawerOpen(true);
      }
    } catch (err) {
      console.error("Failed to fetch vendor details:", err);
    }
  };

  const handleSaveVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!formData.name.trim()) {
      setErrorMsg("Vendor or Supplier name is required.");
      return;
    }

    try {
      setSaving(true);
      const method = editingVendor ? "PUT" : "POST";
      const payload = editingVendor ? { ...formData, id: editingVendor.id } : formData;

      const res = await fetch("/api/vendors", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();

      if (json.success) {
        setSuccessMsg(
          editingVendor
            ? `Vendor ${formData.name} updated successfully.`
            : `Vendor ${formData.name} added successfully.`
        );
        setTimeout(() => setSuccessMsg(null), 3500);
        setDrawerOpen(false);
        fetchVendors(searchQuery);
        if (viewVendor && editingVendor && viewVendor.id === editingVendor.id) {
          openViewDrawer(editingVendor.id);
        }
      } else {
        setErrorMsg(json.error || "Failed to save vendor.");
      }
    } catch (err) {
      setErrorMsg("Error communicating with server.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteVendor = async (id: string, name: string) => {
    if (
      !confirm(
        `Are you sure you want to delete vendor "${name}"? Existing expense records will be preserved.`
      )
    ) {
      return;
    }

    try {
      const res = await fetch(`/api/vendors?id=${id}`, { method: "DELETE" });
      const json = await res.json();

      if (json.success) {
        setSuccessMsg(`Vendor "${name}" deleted.`);
        setTimeout(() => setSuccessMsg(null), 3000);
        if (viewVendor?.id === id) setViewDrawerOpen(false);
        fetchVendors(searchQuery);
      } else {
        setErrorMsg(json.error || "Failed to delete vendor.");
      }
    } catch (err) {
      setErrorMsg("Error communicating with server.");
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredVendors.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredVendors.map((v) => v.id));
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  // Filter vendors by status pill
  const filteredVendors = vendors.filter((v) => {
    if (statusFilter === "ALL") return true;
    return v.status.toUpperCase() === statusFilter;
  });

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
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl md:text-2xl font-bold text-text-primary tracking-tight">
              Vendors & Suppliers
            </h1>
            <Badge variant="brand" className="font-semibold">
              {vendors.length} Vendors
            </Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Maintain your supplier database, payment terms, tax credentials, and spending histories.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const csvContent =
                "data:text/csv;charset=utf-8," +
                ["Name,Category,Contact Person,Email,Phone,Country,Tax ID,Status,Total Spent"]
                  .concat(
                    vendors.map(
                      (v) =>
                        `"${v.name}","${v.category || ""}","${v.contactPerson || ""}","${v.email || ""}","${v.phone || ""}","${v.country}","${v.taxId || ""}","${v.status}",${v.totalSpent || 0}`
                    )
                  )
                  .join("\n");
              const encodedUri = encodeURI(csvContent);
              const link = document.createElement("a");
              link.setAttribute("href", encodedUri);
              link.setAttribute("download", "refrens_vendors.csv");
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
            }}
          >
            <Download className="w-3.5 h-3.5 mr-1 text-text-secondary" />
            <span>Export CSV</span>
          </Button>

          <Button size="sm" onClick={openCreateDrawer}>
            <Plus className="w-4 h-4 mr-1" />
            <span>Add Vendor</span>
          </Button>
        </div>
      </div>

      {/* Search and Filter Toolbar */}
      <Card className="p-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-text-muted absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search vendors by name, category, tax ID..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-surface-subtle border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto">
            <span className="text-xs text-text-muted mr-1">Status:</span>
            {["ALL", "ACTIVE", "INACTIVE"].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs rounded-full font-medium transition-colors ${
                  statusFilter === st
                    ? "bg-brand-primary text-white"
                    : "bg-surface-subtle text-text-secondary hover:bg-border-light"
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Vendors Data Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
              <tr>
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    checked={
                      filteredVendors.length > 0 &&
                      selectedIds.length === filteredVendors.length
                    }
                    onChange={toggleSelectAll}
                    className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                  />
                </th>
                <th className="p-3">Vendor / Supplier</th>
                <th className="p-3">Category</th>
                <th className="p-3">Contact Person</th>
                <th className="p-3">Phone & Email</th>
                <th className="p-3">Location & Tax ID</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Total Spent</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-text-muted">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto text-brand-primary mb-2" />
                    <span>Loading vendors...</span>
                  </td>
                </tr>
              ) : filteredVendors.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-12 text-center">
                    <div className="max-w-md mx-auto space-y-3">
                      <Truck className="w-8 h-8 text-text-muted mx-auto" />
                      <h3 className="text-sm font-bold text-text-primary">
                        No vendors match your search
                      </h3>
                      <p className="text-xs text-text-secondary">
                        {searchQuery
                          ? "Try searching for a different keyword or reset filters."
                          : "Add your suppliers and contractors to track expenditures accurately."}
                      </p>
                      <Button size="sm" onClick={openCreateDrawer}>
                        <Plus className="w-4 h-4 mr-1" />
                        <span>Add First Vendor</span>
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredVendors.map((vendor) => {
                  const isSelected = selectedIds.includes(vendor.id);
                  return (
                    <tr
                      key={vendor.id}
                      className={`hover:bg-surface-subtle/50 transition-colors ${
                        isSelected ? "bg-brand-light/20" : ""
                      }`}
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(vendor.id)}
                          className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                        />
                      </td>

                      <td className="p-3">
                        <button
                          type="button"
                          onClick={() => openViewDrawer(vendor.id)}
                          className="font-semibold text-text-primary hover:text-brand-primary hover:underline text-left block"
                        >
                          {vendor.name}
                        </button>
                        {vendor.city && (
                          <span className="text-[11px] text-text-muted block">
                            {vendor.city}, {vendor.country}
                          </span>
                        )}
                      </td>

                      <td className="p-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-purple-50 text-brand-primary border border-purple-100">
                            {vendor.category || "Supplier"}
                          </span>
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-gray-100 text-gray-700 border border-gray-200">
                            {vendor.currency || "MAD"}
                          </span>
                        </div>
                      </td>

                      <td className="p-3 text-text-secondary">
                        {vendor.contactPerson || "—"}
                      </td>

                      <td className="p-3">
                        {vendor.phone && (
                          <div className="flex items-center gap-1 text-[11px] text-text-primary mb-0.5">
                            <Phone className="w-3 h-3 text-text-muted flex-shrink-0" />
                            <span>{vendor.phone}</span>
                          </div>
                        )}
                        {vendor.email && (
                          <div className="flex items-center gap-1 text-[11px] text-text-secondary">
                            <Mail className="w-3 h-3 text-text-muted flex-shrink-0" />
                            <span className="truncate max-w-[150px]">{vendor.email}</span>
                          </div>
                        )}
                        {!vendor.phone && !vendor.email && <span className="text-text-muted">—</span>}
                      </td>

                      <td className="p-3 text-text-secondary text-[11px]">
                        <div>{vendor.country}</div>
                        {vendor.taxId && (
                          <div className="text-text-muted text-[10px]">Tax ID: {vendor.taxId}</div>
                        )}
                      </td>

                      <td className="p-3">
                        <Badge variant={vendor.status === "Active" ? "success" : "neutral"}>
                          {vendor.status}
                        </Badge>
                      </td>

                      <td className="p-3 text-right font-bold text-text-primary whitespace-nowrap">
                        {vendor.currency}{" "}
                        {vendor.totalSpent.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })}
                        <span className="block text-[10px] font-normal text-text-muted">
                          {vendor._count?.expenses ?? 0} bills
                        </span>
                      </td>

                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openViewDrawer(vendor.id)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle transition-colors"
                            title="View Vendor Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditDrawer(vendor)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle transition-colors"
                            title="Edit Vendor"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          <Link href={`/expenditures?vendorId=${vendor.id}`}>
                            <button
                              type="button"
                              className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle transition-colors"
                              title="View Expenses"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                            </button>
                          </Link>

                          <button
                            type="button"
                            onClick={() => handleDeleteVendor(vendor.id, vendor.name)}
                            className="p-1.5 rounded text-text-muted hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Delete Vendor"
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

      {/* Slide-over Create / Edit Vendor Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm transition-opacity"
            onClick={() => setDrawerOpen(false)}
          />

          <div className="relative w-full max-w-lg bg-white shadow-2xl h-full flex flex-col z-10">
            {/* Drawer Header */}
            <div className="p-4 border-b border-border-light flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-text-primary">
                  {editingVendor ? "Edit Vendor Profile" : "Add New Vendor / Supplier"}
                </h3>
                <p className="text-xs text-text-secondary">
                  Vendor details are automatically linked when recording expense bills.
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
            <form onSubmit={handleSaveVendor} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {errorMsg && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div>
                <label className="block font-semibold text-text-primary mb-1">
                  Vendor / Supplier Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g. AWS Cloud Services, Maroc Telecom, Local Print House"
                  className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-text-primary mb-1">Category</label>
                  <select
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs"
                  >
                    <option value="Software & Cloud">Software & Cloud</option>
                    <option value="Office Supplies">Office Supplies</option>
                    <option value="Utilities & Telecom">Utilities & Telecom</option>
                    <option value="Legal & Accounting">Legal & Accounting</option>
                    <option value="Marketing & Ads">Marketing & Ads</option>
                    <option value="Hardware & Equipment">Hardware & Equipment</option>
                    <option value="Subcontractor & Freelance">Subcontractor & Freelance</option>
                    <option value="Rent & Facilities">Rent & Facilities</option>
                    <option value="Other">Other</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-text-primary mb-1">
                    Default Currency <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={formData.currency}
                    onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                    className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white font-medium text-xs"
                  >
                    {!["MAD", "USD", "EUR", "GBP", "CAD", "AUD", "INR", "AED", "SAR", "CHF", "JPY"].includes(formData.currency) && (
                      <option value={formData.currency}>{formData.currency}</option>
                    )}
                    <option value="MAD">MAD — Moroccan Dirham</option>
                    <option value="USD">USD — US Dollar ($)</option>
                    <option value="EUR">EUR — Euro (€)</option>
                    <option value="GBP">GBP — British Pound (£)</option>
                    <option value="CAD">CAD — Canadian Dollar ($)</option>
                    <option value="AUD">AUD — Australian Dollar ($)</option>
                    <option value="INR">INR — Indian Rupee (₹)</option>
                    <option value="AED">AED — UAE Dirham</option>
                    <option value="SAR">SAR — Saudi Riyal</option>
                    <option value="CHF">CHF — Swiss Franc</option>
                    <option value="JPY">JPY — Japanese Yen (¥)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-text-primary mb-1">Status</label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                    className="w-full h-9 px-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary bg-white text-xs"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text-primary mb-1">Contact Person</label>
                  <input
                    type="text"
                    value={formData.contactPerson}
                    onChange={(e) => setFormData({ ...formData, contactPerson: e.target.value })}
                    placeholder="e.g. Account Manager"
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-text-primary mb-1">Email Address</label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="billing@vendor.com"
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text-primary mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="+212 522 00 00 00"
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-text-primary mb-1">Tax ID / ICE / VAT</label>
                  <input
                    type="text"
                    value={formData.taxId}
                    onChange={(e) => setFormData({ ...formData, taxId: e.target.value })}
                    placeholder="e.g. ICE 00123456789"
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text-primary mb-1">City</label>
                  <input
                    type="text"
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    placeholder="Casablanca"
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-text-primary mb-1">Country</label>
                  <input
                    type="text"
                    value={formData.country}
                    onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                    placeholder="Morocco"
                    className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-text-primary mb-1">Address</label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="Street address, building, suite"
                  className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                />
              </div>

              <div>
                <label className="block font-semibold text-text-primary mb-1">Bank Account / RIB / IBAN</label>
                <input
                  type="text"
                  value={formData.bankDetails}
                  onChange={(e) => setFormData({ ...formData, bankDetails: e.target.value })}
                  placeholder="e.g. Attijariwafa Bank RIB: 007 780 0001234567890123 45"
                  className="w-full h-9 px-3 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="block font-semibold text-text-primary mb-1">Internal Notes</label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Special supplier discount terms, rep contact details..."
                  className="w-full p-2.5 border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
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
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>{editingVendor ? "Update Vendor" : "Save Vendor"}</span>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Slide-over View Vendor Details Drawer */}
      {viewDrawerOpen && viewVendor && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setViewDrawerOpen(false)}
          />

          <div className="relative w-full max-w-xl bg-white shadow-2xl h-full flex flex-col z-10 overflow-y-auto">
            {/* Drawer Header */}
            <div className="p-5 border-b border-border-light flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2.5">
                <Building className="w-5 h-5 text-brand-primary" />
                <div>
                  <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
                    <span>{viewVendor.name}</span>
                    <Badge variant={viewVendor.status === "Active" ? "success" : "neutral"}>
                      {viewVendor.status}
                    </Badge>
                  </h3>
                  <span className="text-xs text-text-secondary">
                    {viewVendor.category || "Supplier"} • {viewVendor.city ? `${viewVendor.city}, ` : ""}{viewVendor.country}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setViewDrawerOpen(false);
                    openEditDrawer(viewVendor);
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
              {/* Financial Spend Metric Card */}
              <div className="p-4 rounded-xl bg-gradient-to-r from-purple-50 to-indigo-50 border border-purple-100 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-medium text-text-secondary uppercase tracking-wider block">
                    Total Disbursed Spends
                  </span>
                  <div className="text-xl font-bold text-brand-primary mt-0.5">
                    {viewVendor.currency}{" "}
                    {viewVendor.totalSpent.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-text-secondary block">Recorded Transactions</span>
                  <span className="font-bold text-text-primary text-sm">
                    {viewVendor.expenses?.length || 0} Bills
                  </span>
                </div>
              </div>

              {/* Vendor Profile Info */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-surface-subtle border border-border-neutral">
                <div>
                  <span className="text-[11px] text-text-muted block">Default Currency</span>
                  <span className="font-semibold text-brand-primary">
                    {viewVendor.currency || "MAD"}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-text-muted block">Contact Person</span>
                  <span className="font-semibold text-text-primary">
                    {viewVendor.contactPerson || "Not specified"}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-text-muted block">Tax ID / ICE</span>
                  <span className="font-semibold text-text-primary">
                    {viewVendor.taxId || "Not specified"}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-text-muted block">Email</span>
                  <span className="font-semibold text-text-primary">
                    {viewVendor.email || "Not specified"}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-text-muted block">Phone</span>
                  <span className="font-semibold text-text-primary">
                    {viewVendor.phone || "Not specified"}
                  </span>
                </div>
                {viewVendor.bankDetails && (
                  <div className="col-span-2">
                    <span className="text-[11px] text-text-muted block">Bank Account / RIB</span>
                    <span className="font-mono text-text-primary bg-white px-2 py-1 rounded border border-border-light block mt-1">
                      {viewVendor.bankDetails}
                    </span>
                  </div>
                )}
                {viewVendor.address && (
                  <div className="col-span-2">
                    <span className="text-[11px] text-text-muted block">Address</span>
                    <span className="text-text-primary">{viewVendor.address}</span>
                  </div>
                )}
              </div>

              {/* Associated Expenses */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="font-bold text-text-primary text-xs flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-brand-primary" />
                    <span>Expense History ({viewVendor.expenses?.length || 0})</span>
                  </h4>
                  <Link
                    href={`/expenditures?vendorId=${viewVendor.id}`}
                    className="text-xs text-brand-primary hover:underline font-medium"
                  >
                    View in Expenses
                  </Link>
                </div>

                {viewVendor.expenses && viewVendor.expenses.length > 0 ? (
                  <div className="border border-border-neutral rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
                        <tr>
                          <th className="p-2.5">Ref No.</th>
                          <th className="p-2.5">Category</th>
                          <th className="p-2.5">Date</th>
                          <th className="p-2.5 text-right">Amount</th>
                          <th className="p-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-light">
                        {viewVendor.expenses.map((exp) => (
                          <tr key={exp.id} className="hover:bg-surface-subtle/50">
                            <td className="p-2.5 font-semibold text-text-primary">
                              {exp.expenseNumber || "EXP"}
                            </td>
                            <td className="p-2.5 text-text-secondary">{exp.category}</td>
                            <td className="p-2.5 text-text-secondary">
                              {new Date(exp.expenseDate).toLocaleDateString()}
                            </td>
                            <td className="p-2.5 text-right font-bold text-text-primary">
                              {viewVendor.currency}{" "}
                              {(exp.totalAmount || exp.amount).toLocaleString(undefined, {
                                minimumFractionDigits: 2,
                              })}
                            </td>
                            <td className="p-2.5">
                              <Badge variant={exp.status === "Paid" ? "success" : "warning"}>
                                {exp.status}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-6 text-center border border-dashed border-border-neutral rounded-lg text-text-muted">
                    No expense bills recorded for this vendor yet.
                  </div>
                )}
              </div>
            </div>

            {/* Drawer Footer Actions */}
            <div className="p-4 border-t border-border-light bg-surface-subtle flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleDeleteVendor(viewVendor.id, viewVendor.name)}
                className="text-red-600 hover:bg-red-50"
              >
                <Trash2 className="w-3.5 h-3.5 mr-1" />
                <span>Delete Vendor</span>
              </Button>

              <Link href={`/expenditures?recordNew=true&vendorId=${viewVendor.id}`}>
                <Button size="sm">
                  <CreditCard className="w-3.5 h-3.5 mr-1" />
                  <span>Record Bill for this Vendor</span>
                </Button>
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
