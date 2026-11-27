"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Users,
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
  FileText,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";

interface Client {
  id: string;
  name: string;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  industry: string | null;
  country: string;
  city: string | null;
  address: string | null;
  currency: string;
  taxId: string | null;
  status: string;
  notes: string | null;
  createdAt: string;
  _count?: {
    invoices: number;
    quotations: number;
  };
}

export default function ClientsPage() {
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Drawer / Modal State
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Form State
  const [formData, setFormData] = useState({
    name: "",
    contactPerson: "",
    email: "",
    phone: "",
    industry: "",
    country: "Morocco",
    city: "",
    address: "",
    currency: "MAD",
    taxId: "",
    status: "Active",
    notes: "",
  });

  const fetchClients = async (query = "") => {
    try {
      setLoading(true);
      const res = await fetch(`/api/clients${query ? `?q=${encodeURIComponent(query)}` : ""}`);
      const json = await res.json();
      if (json.success) {
        setClients(json.data);
      }
    } catch (err) {
      console.error("Failed to load clients:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClients(searchQuery);
  }, [searchQuery]);

  const openCreateDrawer = () => {
    setEditingClient(null);
    setFormData({
      name: "",
      contactPerson: "",
      email: "",
      phone: "",
      industry: "",
      country: "Morocco",
      city: "",
      address: "",
      currency: "MAD",
      taxId: "",
      status: "Active",
      notes: "",
    });
    setErrorMsg(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (client: Client) => {
    setEditingClient(client);
    setFormData({
      name: client.name || "",
      contactPerson: client.contactPerson || "",
      email: client.email || "",
      phone: client.phone || "",
      industry: client.industry || "",
      country: client.country || "Morocco",
      city: client.city || "",
      address: client.address || "",
      currency: client.currency || "MAD",
      taxId: client.taxId || "",
      status: client.status || "Active",
      notes: client.notes || "",
    });
    setErrorMsg(null);
    setDrawerOpen(true);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);

    try {
      const url = "/api/clients";
      const method = editingClient ? "PUT" : "POST";
      const body = editingClient ? { ...formData, id: editingClient.id } : formData;

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to save client.");
      }

      setSuccessMsg(editingClient ? "Client updated successfully!" : "Client created successfully!");
      setTimeout(() => setSuccessMsg(null), 3000);
      setDrawerOpen(false);
      fetchClients(searchQuery);
    } catch (err: any) {
      setErrorMsg(err.message || "An unexpected error occurred.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClient = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete ${name}? This will remove associated records.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/clients?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(`Client ${name} deleted.`);
        setTimeout(() => setSuccessMsg(null), 3000);
        fetchClients(searchQuery);
      } else {
        alert(json.error || "Failed to delete client.");
      }
    } catch (err) {
      alert("Error deleting client.");
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredClients.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredClients.map((c) => c.id));
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  // Filter clients by status pill
  const filteredClients = clients.filter((c) => {
    if (statusFilter === "ALL") return true;
    return c.status.toUpperCase() === statusFilter;
  });

  return (
    <div className="space-y-5">
      {/* Notifications */}
      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-600 hover:text-emerald-800">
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
            <span>Sales & Invoices</span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl md:text-2xl font-bold text-text-primary tracking-tight">
              Client Management
            </h1>
            <Badge variant="brand" className="font-semibold">
              {clients.length} Clients
            </Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Manage your customer database, billing profiles, tax details, and transaction history.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const csvContent =
                "data:text/csv;charset=utf-8," +
                ["Name,Email,Phone,Industry,Country,Status"]
                  .concat(
                    clients.map(
                      (c) =>
                        `"${c.name}","${c.email || ""}","${c.phone || ""}","${c.industry || ""}","${c.country}","${c.status}"`
                    )
                  )
                  .join("\n");
              const encodedUri = encodeURI(csvContent);
              const link = document.createElement("a");
              link.setAttribute("href", encodedUri);
              link.setAttribute("download", "refrens_clients.csv");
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
            <span>Add Client</span>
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
              placeholder="Search clients by name, email, phone..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-surface-subtle border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto">
            <span className="text-xs text-text-muted mr-1">Status:</span>
            {["ALL", "ACTIVE", "LEAD", "INACTIVE"].map((st) => (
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

      {/* Clients Data Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
              <tr>
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    checked={
                      filteredClients.length > 0 &&
                      selectedIds.length === filteredClients.length
                    }
                    onChange={toggleSelectAll}
                    className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                  />
                </th>
                <th className="p-3">Client / Organization</th>
                <th className="p-3">Contact Person</th>
                <th className="p-3">Industry</th>
                <th className="p-3">Phone & Email</th>
                <th className="p-3">Country</th>
                <th className="p-3">Status</th>
                <th className="p-3">Documents</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-text-muted">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto text-brand-primary mb-2" />
                    <span>Loading clients...</span>
                  </td>
                </tr>
              ) : filteredClients.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-10 text-center">
                    <div className="max-w-xs mx-auto space-y-2">
                      <Users className="w-8 h-8 text-text-muted mx-auto" />
                      <p className="text-sm font-semibold text-text-primary">
                        No clients found
                      </p>
                      <p className="text-xs text-text-secondary">
                        {searchQuery
                          ? "Try searching with a different term."
                          : "Get started by adding your first business client."}
                      </p>
                      <Button size="sm" onClick={openCreateDrawer} className="mt-2">
                        <Plus className="w-4 h-4 mr-1" />
                        <span>Add New Client</span>
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredClients.map((client) => {
                  const isSelected = selectedIds.includes(client.id);
                  return (
                    <tr
                      key={client.id}
                      className={`hover:bg-surface-subtle/50 transition-colors ${
                        isSelected ? "bg-brand-light/20" : ""
                      }`}
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(client.id)}
                          className="rounded border-border-neutral text-brand-primary focus:ring-brand-primary"
                        />
                      </td>

                      <td className="p-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-brand-light text-brand-primary font-bold text-xs flex items-center justify-center shrink-0">
                            {client.name.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div className="font-semibold text-text-primary">
                              {client.name}
                            </div>
                            {client.taxId && (
                              <div className="text-[10px] text-text-muted">
                                {client.taxId}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="p-3 text-text-secondary">
                        {client.contactPerson || "—"}
                      </td>

                      <td className="p-3 text-text-secondary">
                        {client.industry || "General"}
                      </td>

                      <td className="p-3 space-y-0.5">
                        {client.phone && (
                          <div className="flex items-center gap-1 text-[11px] text-text-primary">
                            <Phone className="w-3 h-3 text-text-muted" />
                            <span>{client.phone}</span>
                          </div>
                        )}
                        {client.email && (
                          <div className="flex items-center gap-1 text-[11px] text-text-secondary">
                            <Mail className="w-3 h-3 text-text-muted" />
                            <span className="truncate max-w-[140px]">{client.email}</span>
                          </div>
                        )}
                      </td>

                      <td className="p-3 text-text-secondary">
                        {client.city ? `${client.city}, ${client.country}` : client.country}
                      </td>

                      <td className="p-3">
                        <Badge
                          variant={
                            client.status === "Active"
                              ? "success"
                              : client.status === "Lead"
                              ? "warning"
                              : "neutral"
                          }
                        >
                          {client.status}
                        </Badge>
                      </td>

                      <td className="p-3 text-[11px] text-text-secondary">
                        <div className="flex items-center gap-2">
                          <span title="Invoices">{client._count?.invoices ?? 0} Invoices</span>
                          <span>•</span>
                          <span title="Quotations">{client._count?.quotations ?? 0} Quotes</span>
                        </div>
                      </td>

                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEditDrawer(client)}
                            className="p-1.5 rounded text-text-muted hover:text-brand-primary hover:bg-surface-subtle transition-colors"
                            title="Edit Client"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteClient(client.id, client.name)}
                            className="p-1.5 rounded text-text-muted hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Delete Client"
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

      {/* Slide-over Drawer for Add / Edit Client */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/40 transition-opacity"
            onClick={() => setDrawerOpen(false)}
          />

          {/* Drawer Panel */}
          <div className="relative w-full max-w-lg bg-white shadow-2xl h-full flex flex-col z-10 overflow-y-auto">
            {/* Drawer Header */}
            <div className="p-5 border-b border-border-light flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-brand-light text-brand-primary flex items-center justify-center">
                  <Building className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-text-primary">
                    {editingClient ? "Edit Client Profile" : "Add New Client"}
                  </h3>
                  <p className="text-[11px] text-text-secondary">
                    {editingClient
                      ? "Update client details and payment terms"
                      : "Create a customer record for invoices and quotes"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1 text-text-muted hover:text-text-primary rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body Form */}
            <form onSubmit={handleFormSubmit} className="p-6 space-y-4 flex-1">
              {errorMsg && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Basic Details */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Organization Details
                </h4>

                <div>
                  <label className="block text-xs font-medium text-text-primary mb-1">
                    Company / Client Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="e.g. Acme Global SARL"
                    className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-text-primary mb-1">
                      Contact Person
                    </label>
                    <input
                      type="text"
                      value={formData.contactPerson}
                      onChange={(e) =>
                        setFormData({ ...formData, contactPerson: e.target.value })
                      }
                      placeholder="e.g. Youssef Bennani"
                      className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-text-primary mb-1">
                      Industry
                    </label>
                    <input
                      type="text"
                      value={formData.industry}
                      onChange={(e) =>
                        setFormData({ ...formData, industry: e.target.value })
                      }
                      placeholder="e.g. Technology, Retail"
                      className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-text-primary mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      placeholder="finance@acmeglobal.ma"
                      className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-text-primary mb-1">
                      Phone Number
                    </label>
                    <input
                      type="tel"
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      placeholder="+212 661 000 000"
                      className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                    />
                  </div>
                </div>
              </div>

              {/* Tax & Financial Info */}
              <div className="space-y-3 pt-3 border-t border-border-light">
                <h4 className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Tax & Currency
                </h4>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-text-primary mb-1">
                      Tax ID / ICE / VAT
                    </label>
                    <input
                      type="text"
                      value={formData.taxId}
                      onChange={(e) => setFormData({ ...formData, taxId: e.target.value })}
                      placeholder="ICE 002938475000032"
                      className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-text-primary mb-1">
                      Billing Currency
                    </label>
                    <select
                      value={formData.currency}
                      onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                      className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                    >
                      <option value="MAD">MAD - Moroccan Dirham</option>
                      <option value="USD">USD - US Dollar</option>
                      <option value="EUR">EUR - Euro</option>
                      <option value="GBP">GBP - British Pound</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-text-primary mb-1">
                    Relationship Status
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                    className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  >
                    <option value="Active">Active Client</option>
                    <option value="Lead">Lead / Prospect</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              {/* Address Details */}
              <div className="space-y-3 pt-3 border-t border-border-light">
                <h4 className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Address Details
                </h4>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-text-primary mb-1">
                      Country
                    </label>
                    <input
                      type="text"
                      value={formData.country}
                      onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                      placeholder="Morocco"
                      className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-text-primary mb-1">
                      City
                    </label>
                    <input
                      type="text"
                      value={formData.city}
                      onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                      placeholder="Casablanca"
                      className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-text-primary mb-1">
                    Billing Address
                  </label>
                  <input
                    type="text"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    placeholder="Street, Building, Floor/Suite"
                    className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-text-primary mb-1">
                    Internal Notes
                  </label>
                  <textarea
                    rows={2}
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    placeholder="Payment terms, special discounts, or account manager notes..."
                    className="w-full text-xs p-2.5 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>
              </div>

              {/* Drawer Footer Buttons */}
              <div className="pt-4 border-t border-border-light flex items-center justify-end gap-2 sticky bottom-0 bg-white pb-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setDrawerOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                  <span>{editingClient ? "Save Changes" : "Create Client"}</span>
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
