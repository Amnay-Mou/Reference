"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Repeat,
  Plus,
  Play,
  Pause,
  Clock,
  Mail,
  Calendar,
  CheckCircle2,
  AlertCircle,
  X,
  Search,
  Eye,
  Edit2,
  RefreshCw,
  FileText,
  Building,
  User,
  ArrowRight,
  ShieldCheck,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";

interface Client {
  id: string;
  name: string;
  email: string | null;
  currency: string;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  sellingPrice: number;
  unit: string;
  taxRate: number;
}

interface RecurringItem {
  id?: string;
  productId?: string | null;
  description: string;
  quantity: number;
  unit: string;
  rate: number;
  taxRate: number;
  discount: number;
  amount: number;
}

interface RecurringProfile {
  id: string;
  profileName: string;
  status: "Active" | "Paused" | "Completed" | "Cancelled";
  frequency: string;
  interval: number;
  startDate: string;
  endDate: string | null;
  maxOccurrences: number | null;
  occurrencesCount: number;
  nextRunDate: string;
  lastRunDate: string | null;
  currency: string;
  subtotal: number;
  discountType: string;
  discountValue: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  autoSendEmail: boolean;
  emailSubject: string | null;
  emailBody: string | null;
  recipientEmail: string | null;
  invoiceStatusOnGen: string;
  catchUpPolicy: string;
  notes: string | null;
  terms: string | null;
  poNumber: string | null;
  createdAt: string;
  client: Client;
  items: RecurringItem[];
  _count?: {
    invoices: number;
    occurrences: number;
    emailDeliveries: number;
  };
  occurrences?: any[];
  invoices?: any[];
  emailDeliveries?: any[];
}

export default function RecurringInvoicesPage() {
  const [profiles, setProfiles] = useState<RecurringProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Notifications
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Available clients & products
  const [clients, setClients] = useState<Client[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  // Drawer states
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [viewDetailProfile, setViewDetailProfile] = useState<any | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isEmailHistoryOpen, setIsEmailHistoryOpen] = useState(false);
  const [emailDeliveries, setEmailDeliveries] = useState<any[]>([]);

  // Processing state
  const [processingAll, setProcessingAll] = useState(false);
  const [formSubmitting, setFormSubmitting] = useState(false);

  // Form Fields
  const [formProfileName, setFormProfileName] = useState("");
  const [formClientId, setFormClientId] = useState("");
  const [formFrequency, setFormFrequency] = useState("MONTHLY");
  const [formInterval, setFormInterval] = useState(1);
  const [formStartDate, setFormStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [formEndDate, setFormEndDate] = useState("");
  const [formMaxOccurrences, setFormMaxOccurrences] = useState("");
  const [formCurrency, setFormCurrency] = useState("MAD");
  const [formPaymentDueDays, setFormPaymentDueDays] = useState(15);
  const [formPoNumber, setFormPoNumber] = useState("");
  const [formAutoSendEmail, setFormAutoSendEmail] = useState(false);
  const [formRecipientEmail, setFormRecipientEmail] = useState("");
  const [formEmailSubject, setFormEmailSubject] = useState("");
  const [formEmailBody, setFormEmailBody] = useState("");
  const [formInvoiceStatusOnGen, setFormInvoiceStatusOnGen] = useState("Draft");
  const [formCatchUpPolicy, setFormCatchUpPolicy] = useState("GENERATE_ALL");
  const [formNotes, setFormNotes] = useState("");
  const [formTerms, setFormTerms] = useState("");
  const [formDiscountType, setFormDiscountType] = useState<"PERCENT" | "FLAT">("PERCENT");
  const [formDiscountValue, setFormDiscountValue] = useState(0);

  const [formItems, setFormItems] = useState<RecurringItem[]>([
    {
      description: "",
      quantity: 1,
      unit: "Units",
      rate: 0,
      taxRate: 0,
      discount: 0,
      amount: 0,
    },
  ]);

  const [schedulePreview, setSchedulePreview] = useState<string[]>([]);

  // Load directory profiles
  const fetchProfiles = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (searchQuery) params.set("q", searchQuery);
      if (statusFilter !== "ALL") params.set("status", statusFilter);

      const res = await fetch(`/api/recurring-invoices?${params.toString()}`);
      const json = await res.json();
      if (json.success) {
        setProfiles(json.data);
      }
    } catch (err) {
      console.error("Failed to load recurring invoices:", err);
    } finally {
      setLoading(false);
    }
  };

  // Load clients and products
  useEffect(() => {
    Promise.all([
      fetch("/api/clients").then((r) => r.json()),
      fetch("/api/products").then((r) => r.json()),
    ]).then(([clientsJson, prodsJson]) => {
      if (clientsJson.success) setClients(clientsJson.data);
      if (prodsJson.success) setProducts(prodsJson.data);
    });
  }, []);

  useEffect(() => {
    fetchProfiles();
  }, [searchQuery, statusFilter]);

  // Recalculate live preview
  useEffect(() => {
    if (!formStartDate || !formFrequency) return;
    const params = new URLSearchParams({
      action: "preview",
      startDate: formStartDate,
      frequency: formFrequency,
      interval: String(formInterval || 1),
      count: "5",
    });
    if (formEndDate) params.set("endDate", formEndDate);
    if (formMaxOccurrences) params.set("maxOccurrences", formMaxOccurrences);

    fetch(`/api/recurring-invoices?${params.toString()}`)
      .then((r) => r.json())
      .then((json) => {
        if (json.success && json.previews) {
          setSchedulePreview(json.previews);
        }
      })
      .catch(() => {});
  }, [formStartDate, formFrequency, formInterval, formEndDate, formMaxOccurrences]);

  // Handle open Form
  const handleOpenCreate = () => {
    setEditingProfileId(null);
    setFormProfileName("");
    setFormClientId(clients[0]?.id || "");
    setFormFrequency("MONTHLY");
    setFormInterval(1);
    setFormStartDate(new Date().toISOString().slice(0, 10));
    setFormEndDate("");
    setFormMaxOccurrences("");
    setFormCurrency(clients[0]?.currency || "MAD");
    setFormPaymentDueDays(15);
    setFormPoNumber("");
    setFormAutoSendEmail(false);
    setFormRecipientEmail(clients[0]?.email || "");
    setFormEmailSubject("");
    setFormEmailBody("");
    setFormInvoiceStatusOnGen("Draft");
    setFormCatchUpPolicy("GENERATE_ALL");
    setFormNotes("");
    setFormTerms("");
    setFormDiscountType("PERCENT");
    setFormDiscountValue(0);
    setFormItems([
      {
        description: "",
        quantity: 1,
        unit: "Units",
        rate: 0,
        taxRate: 0,
        discount: 0,
        amount: 0,
      },
    ]);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (p: RecurringProfile) => {
    setEditingProfileId(p.id);
    setFormProfileName(p.profileName);
    setFormClientId(p.client.id);
    setFormFrequency(p.frequency);
    setFormInterval(p.interval);
    setFormStartDate(new Date(p.startDate).toISOString().slice(0, 10));
    setFormEndDate(p.endDate ? new Date(p.endDate).toISOString().slice(0, 10) : "");
    setFormMaxOccurrences(p.maxOccurrences ? String(p.maxOccurrences) : "");
    setFormCurrency(p.currency);
    setFormPaymentDueDays(15);
    setFormPoNumber(p.poNumber || "");
    setFormAutoSendEmail(p.autoSendEmail);
    setFormRecipientEmail(p.recipientEmail || p.client.email || "");
    setFormEmailSubject(p.emailSubject || "");
    setFormEmailBody(p.emailBody || "");
    setFormInvoiceStatusOnGen(p.invoiceStatusOnGen);
    setFormCatchUpPolicy(p.catchUpPolicy);
    setFormNotes(p.notes || "");
    setFormTerms(p.terms || "");
    setFormDiscountType((p.discountType as any) || "PERCENT");
    setFormDiscountValue(p.discountValue || 0);
    setFormItems(
      p.items.map((it) => ({
        productId: it.productId,
        description: it.description,
        quantity: it.quantity,
        unit: it.unit || "Units",
        rate: it.rate,
        taxRate: it.taxRate,
        discount: it.discount,
        amount: it.amount,
      }))
    );
    setIsFormOpen(true);
  };

  const handleOpenDetail = async (id: string) => {
    try {
      const res = await fetch(`/api/recurring-invoices?id=${id}`);
      const json = await res.json();
      if (json.success) {
        setViewDetailProfile(json.data);
        setIsDetailOpen(true);
      }
    } catch (err) {
      console.error("Failed to load details:", err);
    }
  };

  const handleOpenEmailHistory = async (profileId?: string) => {
    try {
      const param = profileId ? `?recurringInvoiceId=${profileId}` : "";
      const res = await fetch(`/api/email${param}`);
      const json = await res.json();
      if (json.success) {
        setEmailDeliveries(json.data);
        setIsEmailHistoryOpen(true);
      }
    } catch (err) {
      console.error("Failed to load email history:", err);
    }
  };

  // Form Item Row Handlers
  const handleItemChange = (index: number, field: string, val: any) => {
    const updated = [...formItems];
    const it = { ...updated[index], [field]: val };
    const qty = Math.max(0, Number(it.quantity) || 0);
    const rate = Math.max(0, Number(it.rate) || 0);
    const disc = Math.max(0, Math.min(100, Number(it.discount) || 0));
    const base = qty * rate;
    it.amount = Math.round((base - base * (disc / 100)) * 100) / 100;
    updated[index] = it;
    setFormItems(updated);
  };

  const handleSelectProduct = (index: number, prodId: string) => {
    const prod = products.find((p) => p.id === prodId);
    if (!prod) return;
    const updated = [...formItems];
    const it = {
      ...updated[index],
      productId: prod.id,
      description: prod.name,
      rate: prod.sellingPrice,
      unit: prod.unit,
      taxRate: prod.taxRate,
    };
    const qty = Math.max(0, Number(it.quantity) || 0);
    const rate = Math.max(0, Number(it.rate) || 0);
    const disc = Math.max(0, Math.min(100, Number(it.discount) || 0));
    const base = qty * rate;
    it.amount = Math.round((base - base * (disc / 100)) * 100) / 100;
    updated[index] = it;
    setFormItems(updated);
  };

  const addItemRow = () => {
    setFormItems([
      ...formItems,
      {
        description: "",
        quantity: 1,
        unit: "Units",
        rate: 0,
        taxRate: 0,
        discount: 0,
        amount: 0,
      },
    ]);
  };

  const removeItemRow = (index: number) => {
    if (formItems.length === 1) return;
    setFormItems(formItems.filter((_, i) => i !== index));
  };

  // Form Submit
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formProfileName.trim()) {
      setErrorMsg("Profile title is required.");
      return;
    }
    if (!formClientId) {
      setErrorMsg("Client selection is required.");
      return;
    }

    try {
      setFormSubmitting(true);
      setErrorMsg(null);

      const payload = {
        profileName: formProfileName,
        clientId: formClientId,
        frequency: formFrequency,
        interval: Number(formInterval),
        startDate: formStartDate,
        endDate: formEndDate ? formEndDate : null,
        maxOccurrences: formMaxOccurrences ? Number(formMaxOccurrences) : null,
        currency: formCurrency,
        paymentDueDays: Number(formPaymentDueDays),
        poNumber: formPoNumber,
        autoSendEmail: formAutoSendEmail,
        recipientEmail: formRecipientEmail,
        emailSubject: formEmailSubject,
        emailBody: formEmailBody,
        invoiceStatusOnGen: formInvoiceStatusOnGen,
        catchUpPolicy: formCatchUpPolicy,
        notes: formNotes,
        terms: formTerms,
        discountType: formDiscountType,
        discountValue: Number(formDiscountValue),
        items: formItems.map((it) => ({
          productId: it.productId || null,
          description: it.description,
          quantity: Number(it.quantity),
          unit: it.unit,
          rate: Number(it.rate),
          taxRate: Number(it.taxRate),
          discount: Number(it.discount),
        })),
      };

      const url = editingProfileId ? "/api/recurring-invoices" : "/api/recurring-invoices";
      const method = editingProfileId ? "PUT" : "POST";
      const body = editingProfileId ? { id: editingProfileId, ...payload } : payload;

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message);
        setTimeout(() => setSuccessMsg(null), 4000);
        setIsFormOpen(false);
        fetchProfiles();
      } else {
        setErrorMsg(json.error || "Failed saving recurring profile.");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "An unexpected error occurred.");
    } finally {
      setFormSubmitting(false);
    }
  };

  // Status Actions: Pause, Resume, Cancel, Generate-Now
  const handleLifecycleAction = async (id: string, action: string) => {
    try {
      setErrorMsg(null);
      const res = await fetch("/api/recurring-invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      const json = await res.json();
      if (json.success) {
        if (action === "generate-now" && json.data?.emailAttempted && !json.data?.emailSent) {
          setSuccessMsg(`Invoice ${json.data.invoice?.invoiceNumber || ""} generated and saved.`);
          setErrorMsg(`Email delivery failed: ${json.data.emailError || "See Email Audit for details."}`);
        } else {
          setSuccessMsg(json.message);
          setTimeout(() => setSuccessMsg(null), 5000);
        }
        fetchProfiles();
        if (viewDetailProfile && viewDetailProfile.id === id) {
          handleOpenDetail(id);
        }
      } else {
        setErrorMsg(json.error || "Action failed.");
      }
    } catch (err) {
      setErrorMsg("Failed to execute action.");
    }
  };

  // Process Due Recurring Profiles (manual UI trigger)
  const handleProcessDueInvoices = async () => {
    if (processingAll) return;
    try {
      setProcessingAll(true);
      setErrorMsg(null);
      const res = await fetch("/api/recurring-invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "process-due" }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message);
        setTimeout(() => setSuccessMsg(null), 6000);
        if (json.data?.emailsFailed > 0) {
          setErrorMsg(`${json.data.emailsFailed} email delivery attempt(s) failed. Check Email Audit to inspect and retry.`);
        }
        fetchProfiles();
      } else {
        setErrorMsg(json.error || "Processing failed.");
      }
    } catch (err) {
      setErrorMsg("Server error running scheduler.");
    } finally {
      setProcessingAll(false);
    }
  };

  const handleRetryEmail = async (deliveryId: string) => {
    try {
      setErrorMsg(null);
      const res = await fetch("/api/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry", deliveryId }),
      });
      const json = await res.json();
      if (json.success) {
        setSuccessMsg(json.message);
        setTimeout(() => setSuccessMsg(null), 5000);
      } else {
        setErrorMsg(json.error || json.message || "Email retry failed.");
      }
      const listRes = await fetch("/api/email");
      const listJson = await listRes.json();
      if (listJson.success) {
        setEmailDeliveries(listJson.data);
      }
    } catch {
      setErrorMsg("Failed to retry email delivery.");
    }
  };

  // Calculated Form Totals
  const formSubtotal = formItems.reduce((acc, it) => acc + (it.amount || 0), 0);
  const formTaxTotal = formItems.reduce(
    (acc, it) => acc + (it.amount || 0) * ((it.taxRate || 0) / 100),
    0
  );
  const formDiscountTotal =
    formDiscountType === "PERCENT"
      ? (formSubtotal * Math.min(100, Math.max(0, formDiscountValue))) / 100
      : Math.min(formSubtotal, Math.max(0, formDiscountValue));
  const formGrandTotal = Math.max(0, formSubtotal - formDiscountTotal + formTaxTotal);

  return (
    <div className="space-y-5">
      {/* Notifications */}
      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)}>
            <X className="w-3.5 h-3.5 text-emerald-600" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)}>
            <X className="w-3.5 h-3.5 text-red-500" />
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
            <Link href="/invoices" className="hover:text-brand-primary">
              Sales & Invoices
            </Link>
            <span>/</span>
            <span className="text-text-primary font-medium">Recurring Invoices</span>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center font-bold">
              <Repeat className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl md:text-2xl font-bold text-text-primary tracking-tight">
                Recurring Invoice Automation
              </h1>
              <p className="text-xs text-text-secondary mt-0.5">
                Automate regular billing cycles, advance next generation schedules, and deliver PDF invoices by email.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleOpenEmailHistory()}
            className="text-xs border-border-neutral text-text-secondary hover:text-text-primary"
          >
            <Mail className="w-3.5 h-3.5 mr-1" />
            <span>Email Audit Log</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            disabled={processingAll}
            onClick={handleProcessDueInvoices}
            className="text-xs border-purple-300 text-purple-700 hover:bg-purple-50"
            title="Scan active recurring profiles and generate any invoices due on or before today"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1 ${processingAll ? "animate-spin" : ""}`} />
            <span>{processingAll ? "Processing..." : "Process Due Invoices"}</span>
          </Button>

          <Button size="sm" onClick={handleOpenCreate} className="text-xs bg-purple-600 hover:bg-purple-700 text-white">
            <Plus className="w-4 h-4 mr-1" />
            <span>New Recurring Profile</span>
          </Button>
        </div>
      </div>

      {/* Filters and Search Bar */}
      <Card className="p-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {["ALL", "Active", "Paused", "Completed", "Cancelled"].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-full font-medium transition-colors ${
                  statusFilter === st
                    ? "bg-purple-600 text-white"
                    : "bg-surface-subtle text-text-secondary hover:bg-surface-neutral hover:text-text-primary"
                }`}
              >
                {st === "ALL" ? "All Profiles" : st}
              </button>
            ))}
          </div>

          <div className="relative min-w-[240px]">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              type="text"
              placeholder="Search by profile, client, email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="text-xs border border-border-neutral rounded-md pl-8 pr-3 py-1.5 bg-white w-full focus:outline-none focus:ring-1 focus:ring-purple-500"
            />
          </div>
        </div>
      </Card>

      {/* Profiles Directory Table */}
      <Card className="overflow-hidden border border-border-light">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle text-text-secondary border-b border-border-light uppercase text-[10px] tracking-wider font-semibold">
              <tr>
                <th className="p-3">Profile / Title</th>
                <th className="p-3">Client</th>
                <th className="p-3">Frequency & Interval</th>
                <th className="p-3">Next Generation</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3 text-center">Auto-Email</th>
                <th className="p-3 text-center">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-text-muted italic">
                    Loading recurring invoice profiles...
                  </td>
                </tr>
              ) : profiles.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-12 text-center">
                    <Repeat className="w-10 h-10 text-text-muted mx-auto mb-2 opacity-50" />
                    <p className="font-semibold text-text-primary">No recurring invoice profiles found</p>
                    <p className="text-xs text-text-secondary mt-1">
                      Create your first automated recurring profile to streamline regular client retainers and subscriptions.
                    </p>
                    <Button size="sm" onClick={handleOpenCreate} className="mt-3 text-xs bg-purple-600 hover:bg-purple-700 text-white">
                      <Plus className="w-3.5 h-3.5 mr-1" />
                      <span>Create Recurring Invoice</span>
                    </Button>
                  </td>
                </tr>
              ) : (
                profiles.map((p) => {
                  const isDue = p.status === "Active" && new Date(p.nextRunDate).getTime() <= Date.now();
                  return (
                    <tr key={p.id} className="hover:bg-surface-subtle/60 transition-colors">
                      <td className="p-3">
                        <button
                          onClick={() => handleOpenDetail(p.id)}
                          className="font-bold text-purple-700 hover:underline text-left block"
                        >
                          {p.profileName}
                        </button>
                        <span className="text-[10px] text-text-muted font-mono">
                          {p.occurrencesCount} occurrence{p.occurrencesCount === 1 ? "" : "s"} generated
                        </span>
                      </td>

                      <td className="p-3">
                        <div className="font-medium text-text-primary">{p.client?.name || "Client"}</div>
                        {p.client?.email && (
                          <div className="text-[10px] text-text-muted">{p.client.email}</div>
                        )}
                      </td>

                      <td className="p-3">
                        <span className="font-semibold text-text-primary capitalize">
                          {p.frequency.toLowerCase()}
                        </span>
                        {p.interval > 1 && (
                          <span className="text-[10px] text-text-muted block">Every {p.interval} {p.frequency.toLowerCase()}</span>
                        )}
                      </td>

                      <td className="p-3">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-text-muted" />
                          <span className={`font-mono text-xs ${isDue ? "text-amber-600 font-bold" : "text-text-primary"}`}>
                            {new Date(p.nextRunDate).toLocaleDateString()}
                          </span>
                        </div>
                        {isDue && (
                          <span className="text-[10px] text-amber-700 font-medium">● Due for Generation</span>
                        )}
                      </td>

                      <td className="p-3 text-right font-mono font-bold text-text-primary">
                        {p.currency} {p.total.toLocaleString()}
                      </td>

                      <td className="p-3 text-center">
                        {p.autoSendEmail ? (
                          <Badge variant="success" className="text-[10px] py-0 px-1.5 bg-emerald-100 text-emerald-800 border-emerald-200">
                            ✓ Enabled
                          </Badge>
                        ) : (
                          <span className="text-text-muted text-[10px]">Off</span>
                        )}
                      </td>

                      <td className="p-3 text-center">
                        <Badge
                          variant={
                            p.status === "Active"
                              ? "success"
                              : p.status === "Paused"
                              ? "warning"
                              : p.status === "Completed"
                              ? "brand"
                              : "neutral"
                          }
                          className="text-[10px] py-0.5"
                        >
                          {p.status}
                        </Badge>
                      </td>

                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => handleLifecycleAction(p.id, "generate-now")}
                            className="p-1.5 text-purple-700 hover:bg-purple-100 rounded-md transition-colors"
                            title="Generate Invoice Now for this occurrence"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>

                          {p.status === "Active" ? (
                            <button
                              onClick={() => handleLifecycleAction(p.id, "pause")}
                              className="p-1.5 text-amber-600 hover:bg-amber-100 rounded-md transition-colors"
                              title="Pause recurring schedule"
                            >
                              <Pause className="w-3.5 h-3.5" />
                            </button>
                          ) : p.status === "Paused" ? (
                            <button
                              onClick={() => handleLifecycleAction(p.id, "resume")}
                              className="p-1.5 text-emerald-600 hover:bg-emerald-100 rounded-md transition-colors"
                              title="Resume recurring schedule"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          ) : null}

                          <button
                            onClick={() => handleOpenDetail(p.id)}
                            className="p-1.5 text-text-secondary hover:text-text-primary hover:bg-surface-neutral rounded-md transition-colors"
                            title="View occurrences & linked invoices"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          <button
                            onClick={() => handleOpenEdit(p)}
                            className="p-1.5 text-text-secondary hover:text-text-primary hover:bg-surface-neutral rounded-md transition-colors"
                            title="Edit profile settings"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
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

      {/* ================= MODAL: CREATE / EDIT RECURRING INVOICE PROFILE ================= */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col text-xs animate-in fade-in zoom-in-95 overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between border-b p-4 border-border-light bg-surface-subtle shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center font-bold">
                  <Repeat className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-text-primary">
                    {editingProfileId ? "Edit Recurring Invoice Profile" : "Create New Recurring Invoice Profile"}
                  </h2>
                  <p className="text-[11px] text-text-secondary">
                    Configure repeating schedule, line items, and optional automatic email delivery.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="text-text-muted hover:text-text-primary p-1 rounded-md hover:bg-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form onSubmit={handleSaveProfile} className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* SECTION 1: PROFILE & CLIENT DETAILS */}
              <div className="space-y-3">
                <h3 className="font-bold text-text-primary text-xs uppercase tracking-wider text-purple-800 border-b pb-1">
                  1. Profile & Client Details
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="font-semibold text-text-secondary block mb-1">
                      Profile Title <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Monthly Retainer - Acme Corp"
                      value={formProfileName}
                      onChange={(e) => setFormProfileName(e.target.value)}
                      className="w-full border border-border-neutral rounded p-2 text-xs focus:ring-1 focus:ring-purple-500"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-text-secondary block mb-1">
                      Client <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={formClientId}
                      onChange={(e) => {
                        setFormClientId(e.target.value);
                        const sel = clients.find((c) => c.id === e.target.value);
                        if (sel) {
                          setFormCurrency(sel.currency || "MAD");
                          if (sel.email) setFormRecipientEmail(sel.email);
                        }
                      }}
                      className="w-full border border-border-neutral rounded p-2 text-xs bg-white"
                    >
                      <option value="">-- Select Client --</option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} {c.email ? `(${c.email})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="font-semibold text-text-secondary block mb-1">
                      Billing Currency
                    </label>
                    <input
                      type="text"
                      value={formCurrency}
                      onChange={(e) => setFormCurrency(e.target.value.toUpperCase())}
                      className="w-full border border-border-neutral rounded p-2 text-xs font-mono uppercase"
                    />
                  </div>
                </div>
              </div>

              {/* SECTION 2: RECURRENCE SCHEDULE */}
              <div className="space-y-3">
                <h3 className="font-bold text-text-primary text-xs uppercase tracking-wider text-purple-800 border-b pb-1">
                  2. Recurrence Frequency & Timeline
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="font-semibold text-text-secondary block mb-1">
                      Frequency
                    </label>
                    <select
                      value={formFrequency}
                      onChange={(e) => setFormFrequency(e.target.value)}
                      className="w-full border border-border-neutral rounded p-2 text-xs bg-white font-medium"
                    >
                      <option value="DAILY">Daily</option>
                      <option value="WEEKLY">Weekly</option>
                      <option value="BIWEEKLY">Biweekly (Every 2 weeks)</option>
                      <option value="MONTHLY">Monthly</option>
                      <option value="QUARTERLY">Quarterly (Every 3 months)</option>
                      <option value="SEMIANNUAL">Semiannual (Every 6 months)</option>
                      <option value="ANNUAL">Annual (Yearly)</option>
                      <option value="CUSTOM">Custom Interval (Days)</option>
                    </select>
                  </div>

                  <div>
                    <label className="font-semibold text-text-secondary block mb-1">
                      Interval (Multiplier)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={formInterval}
                      onChange={(e) => setFormInterval(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      className="w-full border border-border-neutral rounded p-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-text-secondary block mb-1">
                      Start Date <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={formStartDate}
                      onChange={(e) => setFormStartDate(e.target.value)}
                      className="w-full border border-border-neutral rounded p-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-text-secondary block mb-1">
                      End Date (Optional)
                    </label>
                    <input
                      type="date"
                      value={formEndDate}
                      onChange={(e) => setFormEndDate(e.target.value)}
                      className="w-full border border-border-neutral rounded p-2 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div>
                    <label className="font-semibold text-text-secondary block mb-1">
                      Max Occurrences (Limit)
                    </label>
                    <input
                      type="number"
                      min={1}
                      placeholder="e.g. 12 (Empty for indefinite)"
                      value={formMaxOccurrences}
                      onChange={(e) => setFormMaxOccurrences(e.target.value)}
                      className="w-full border border-border-neutral rounded p-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-text-secondary block mb-1">
                      Payment Terms (Due In Days)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={formPaymentDueDays}
                      onChange={(e) => setFormPaymentDueDays(Math.max(0, parseInt(e.target.value, 10) || 0))}
                      className="w-full border border-border-neutral rounded p-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-text-secondary block mb-1">
                      Generated Invoice Status
                    </label>
                    <select
                      value={formInvoiceStatusOnGen}
                      onChange={(e) => setFormInvoiceStatusOnGen(e.target.value)}
                      className="w-full border border-border-neutral rounded p-2 text-xs bg-white"
                    >
                      <option value="Draft">Draft (Requires Review)</option>
                      <option value="Sent">Sent (Ready for Payment)</option>
                    </select>
                  </div>
                </div>

                {/* Live Preview Box */}
                <div className="p-3 bg-purple-50/70 border border-purple-200 rounded-lg">
                  <div className="flex items-center gap-1.5 font-bold text-purple-900 text-[11px] mb-1">
                    <Clock className="w-3.5 h-3.5 text-purple-700" />
                    <span>Next 5 Scheduled Generation Dates Preview:</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {schedulePreview.map((dStr, idx) => (
                      <span
                        key={idx}
                        className="bg-white border border-purple-200 text-purple-800 px-2 py-0.5 rounded text-[10px] font-mono shadow-sm"
                      >
                        #{idx + 1}: {new Date(dStr).toLocaleDateString()}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* SECTION 3: LINE ITEMS TABLE */}
              <div className="space-y-2">
                <div className="flex items-center justify-between border-b pb-1">
                  <h3 className="font-bold text-text-primary text-xs uppercase tracking-wider text-purple-800">
                    3. Template Line Items
                  </h3>
                  <Button type="button" size="sm" variant="outline" onClick={addItemRow} className="text-[11px] py-1 h-7">
                    <Plus className="w-3 h-3 mr-1" />
                    <span>Add Item</span>
                  </Button>
                </div>

                <div className="border border-border-light rounded-md overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface-subtle text-text-secondary border-b border-border-light text-[10px] uppercase">
                      <tr>
                        <th className="p-2 w-1/3">Item Description</th>
                        <th className="p-2 w-16 text-center">Qty</th>
                        <th className="p-2 w-20">Unit</th>
                        <th className="p-2 w-24 text-right">Rate</th>
                        <th className="p-2 w-16 text-right">Tax %</th>
                        <th className="p-2 w-28 text-right">Amount</th>
                        <th className="p-2 w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-light">
                      {formItems.map((it, idx) => (
                        <tr key={idx} className="bg-white">
                          <td className="p-2">
                            <input
                              type="text"
                              required
                              placeholder="Service or product description..."
                              value={it.description}
                              onChange={(e) => handleItemChange(idx, "description", e.target.value)}
                              className="w-full border border-border-neutral rounded p-1 text-xs"
                            />
                            {products.length > 0 && (
                              <select
                                onChange={(e) => {
                                  if (e.target.value) handleSelectProduct(idx, e.target.value);
                                }}
                                className="mt-1 text-[10px] text-text-secondary bg-surface-subtle border border-border-light rounded px-1 py-0.5 w-full"
                              >
                                <option value="">-- Or populate from catalog --</option>
                                {products.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({p.unit} - {p.sellingPrice} {formCurrency})
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={1}
                              step="any"
                              value={it.quantity}
                              onChange={(e) => handleItemChange(idx, "quantity", e.target.value)}
                              className="w-full border border-border-neutral rounded p-1 text-xs text-center"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.unit}
                              onChange={(e) => handleItemChange(idx, "unit", e.target.value)}
                              className="w-full border border-border-neutral rounded p-1 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={it.rate}
                              onChange={(e) => handleItemChange(idx, "rate", e.target.value)}
                              className="w-full border border-border-neutral rounded p-1 text-xs text-right"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={it.taxRate}
                              onChange={(e) => handleItemChange(idx, "taxRate", e.target.value)}
                              className="w-full border border-border-neutral rounded p-1 text-xs text-right"
                            />
                          </td>
                          <td className="p-2 text-right font-mono font-semibold text-text-primary">
                            {formCurrency} {it.amount.toLocaleString()}
                          </td>
                          <td className="p-2 text-center">
                            {formItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeItemRow(idx)}
                                className="text-red-500 hover:text-red-700 p-1"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Totals Summary */}
                <div className="flex justify-end pt-2">
                  <div className="w-64 space-y-1.5 p-3 bg-surface-subtle rounded-lg border border-border-light text-xs">
                    <div className="flex justify-between text-text-secondary">
                      <span>Subtotal:</span>
                      <span className="font-mono">{formCurrency} {formSubtotal.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-text-secondary">
                      <span>Tax (VAT):</span>
                      <span className="font-mono">+ {formCurrency} {formTaxTotal.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between font-bold text-text-primary pt-1 border-t border-border-neutral">
                      <span>Total Invoice Amount:</span>
                      <span className="font-mono text-purple-700">{formCurrency} {formGrandTotal.toLocaleString()}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 4: EMAIL DELIVERY SETTINGS */}
              <div className="space-y-3 bg-surface-subtle p-4 rounded-lg border border-border-light">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-text-primary text-xs uppercase tracking-wider text-purple-800 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5" />
                    <span>4. Scheduled Email Delivery</span>
                  </h3>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAutoSendEmail}
                      onChange={(e) => setFormAutoSendEmail(e.target.checked)}
                      className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500"
                    />
                    <span className="font-semibold text-xs text-text-primary">Auto-send PDF via Email upon Generation</span>
                  </label>
                </div>

                {formAutoSendEmail && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    <div>
                      <label className="font-semibold text-text-secondary block mb-1">
                        Recipient Email Address <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="email"
                        required={formAutoSendEmail}
                        placeholder="client@company.com"
                        value={formRecipientEmail}
                        onChange={(e) => setFormRecipientEmail(e.target.value)}
                        className="w-full border border-border-neutral rounded p-2 text-xs bg-white"
                      />
                    </div>

                    <div>
                      <label className="font-semibold text-text-secondary block mb-1">
                        Custom Email Subject (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="Invoice from Our Business"
                        value={formEmailSubject}
                        onChange={(e) => setFormEmailSubject(e.target.value)}
                        className="w-full border border-border-neutral rounded p-2 text-xs bg-white"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="font-semibold text-text-secondary block mb-1">
                        Custom Note in Email Message (Optional)
                      </label>
                      <textarea
                        rows={2}
                        placeholder="Custom message accompanying the invoice PDF..."
                        value={formEmailBody}
                        onChange={(e) => setFormEmailBody(e.target.value)}
                        className="w-full border border-border-neutral rounded p-2 text-xs bg-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Form Actions */}
              <div className="flex items-center justify-end gap-2 pt-4 border-t border-border-light">
                <Button type="button" variant="secondary" size="sm" onClick={() => setIsFormOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={formSubmitting} className="bg-purple-600 hover:bg-purple-700 text-white">
                  {formSubmitting ? "Saving..." : editingProfileId ? "Update Profile" : "Create Recurring Profile"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= DRAWER: RECURRING PROFILE DETAIL & OCCURRENCES ================= */}
      {isDetailOpen && viewDetailProfile && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex justify-end">
          <div className="bg-white w-full max-w-xl h-full shadow-2xl flex flex-col text-xs animate-in slide-in-from-right duration-200">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-border-light bg-surface-subtle">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center font-bold">
                  <Repeat className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-text-primary">{viewDetailProfile.profileName}</h3>
                  <p className="text-[11px] text-text-secondary">
                    Client: <span className="font-semibold text-text-primary">{viewDetailProfile.client?.name}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDetailOpen(false)}
                className="text-text-muted hover:text-text-primary p-1.5 rounded-md hover:bg-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Profile Metrics Box */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="p-3 bg-surface-subtle rounded-lg border border-border-light text-center">
                  <span className="text-[10px] text-text-muted uppercase tracking-wider block">Status</span>
                  <Badge variant={viewDetailProfile.status === "Active" ? "success" : "warning"} className="mt-1">
                    {viewDetailProfile.status}
                  </Badge>
                </div>
                <div className="p-3 bg-surface-subtle rounded-lg border border-border-light text-center">
                  <span className="text-[10px] text-text-muted uppercase tracking-wider block">Frequency</span>
                  <span className="font-bold text-xs capitalize mt-1 block">{viewDetailProfile.frequency.toLowerCase()}</span>
                </div>
                <div className="p-3 bg-surface-subtle rounded-lg border border-border-light text-center">
                  <span className="text-[10px] text-text-muted uppercase tracking-wider block">Generated</span>
                  <span className="font-bold text-xs text-purple-700 mt-1 block">{viewDetailProfile.occurrencesCount} invoices</span>
                </div>
                <div className="p-3 bg-surface-subtle rounded-lg border border-border-light text-center">
                  <span className="text-[10px] text-text-muted uppercase tracking-wider block">Per Invoice</span>
                  <span className="font-bold text-xs font-mono mt-1 block">{viewDetailProfile.currency} {viewDetailProfile.total.toLocaleString()}</span>
                </div>
              </div>

              {/* Action Banner */}
              <div className="flex items-center justify-between p-3 bg-purple-50 border border-purple-200 rounded-lg">
                <div>
                  <span className="text-xs font-bold text-purple-900 block">Next Scheduled Run</span>
                  <span className="text-[11px] text-purple-700 font-mono">
                    {new Date(viewDetailProfile.nextRunDate).toLocaleDateString()}
                  </span>
                </div>
                <Button
                  size="sm"
                  onClick={() => handleLifecycleAction(viewDetailProfile.id, "generate-now")}
                  className="text-xs bg-purple-600 hover:bg-purple-700 text-white"
                >
                  <Play className="w-3.5 h-3.5 mr-1" />
                  <span>Generate Invoice Now</span>
                </Button>
              </div>

              {/* Upcoming Occurrences Preview */}
              {viewDetailProfile.nextOccurrencesPreview && (
                <div className="space-y-1.5">
                  <h4 className="font-bold text-text-secondary text-xs uppercase tracking-wider">
                    Upcoming Generation Schedule
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {viewDetailProfile.nextOccurrencesPreview.map((d: any, idx: number) => (
                      <span key={idx} className="bg-surface-subtle border border-border-neutral text-text-primary px-2 py-1 rounded text-[11px] font-mono">
                        #{viewDetailProfile.occurrencesCount + idx + 1}: {new Date(d).toLocaleDateString()}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Generated Invoices History */}
              <div className="space-y-2">
                <h4 className="font-bold text-text-secondary text-xs uppercase tracking-wider">
                  Generated Invoices History ({viewDetailProfile.invoices?.length || 0})
                </h4>
                {viewDetailProfile.invoices && viewDetailProfile.invoices.length > 0 ? (
                  <div className="border border-border-light rounded-md overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface-subtle text-text-secondary border-b border-border-light text-[10px]">
                        <tr>
                          <th className="p-2">Invoice #</th>
                          <th className="p-2">Date</th>
                          <th className="p-2 text-right">Amount</th>
                          <th className="p-2 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-light">
                        {viewDetailProfile.invoices.map((inv: any) => (
                          <tr key={inv.id} className="hover:bg-surface-subtle/50">
                            <td className="p-2 font-bold text-purple-700">
                              <Link href={`/invoices`} className="hover:underline">
                                {inv.invoiceNumber}
                              </Link>
                            </td>
                            <td className="p-2 text-text-muted">
                              {new Date(inv.invoiceDate).toLocaleDateString()}
                            </td>
                            <td className="p-2 text-right font-mono font-bold">
                              {inv.currency} {inv.total.toLocaleString()}
                            </td>
                            <td className="p-2 text-center">
                              <Badge variant={inv.status === "Paid" ? "success" : "neutral"} className="text-[10px] py-0">
                                {inv.status}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-text-muted italic text-[11px]">No invoices generated yet for this profile.</p>
                )}
              </div>

              {/* Linked Email Deliveries */}
              {viewDetailProfile.emailDeliveries && viewDetailProfile.emailDeliveries.length > 0 && (
                <div className="space-y-2">
                  <h4 className="font-bold text-text-secondary text-xs uppercase tracking-wider">
                    Recent Email Dispatches
                  </h4>
                  <div className="space-y-1.5">
                    {viewDetailProfile.emailDeliveries.map((ed: any) => (
                      <div key={ed.id} className="p-2.5 bg-surface-subtle border border-border-light rounded flex items-center justify-between text-[11px]">
                        <div>
                          <span className="font-semibold text-text-primary block">{ed.recipient}</span>
                          <span className="text-[10px] text-text-muted font-mono">{new Date(ed.createdAt).toLocaleString()}</span>
                        </div>
                        <Badge variant={ed.status.includes("SENT") ? "success" : "warning"} className="text-[10px]">
                          {ed.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= DRAWER: EMAIL DELIVERY AUDIT LOG ================= */}
      {isEmailHistoryOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex justify-end">
          <div className="bg-white w-full max-w-xl h-full shadow-2xl flex flex-col text-xs animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between p-4 border-b border-border-light bg-surface-subtle">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center font-bold">
                  <Mail className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-text-primary">Email Delivery Audit Log</h3>
                  <p className="text-[11px] text-text-secondary">Historical invoice email dispatch tracking and retry status</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEmailHistoryOpen(false)}
                className="text-text-muted hover:text-text-primary p-1.5 rounded-md hover:bg-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {emailDeliveries.length === 0 ? (
                <p className="text-center text-text-muted py-8 italic">No email delivery records logged yet.</p>
              ) : (
                emailDeliveries.map((ed) => (
                  <div key={ed.id} className="p-3 bg-surface-subtle border border-border-light rounded-lg space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-text-primary">{ed.recipient}</span>
                      <Badge
                        variant={
                          ed.status === "SENT"
                            ? "success"
                            : ed.status === "MOCK_SENT"
                              ? "info"
                              : ed.status === "FAILED"
                                ? "danger"
                                : "warning"
                        }
                        className="text-[10px]"
                      >
                        {ed.status}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-text-secondary">
                      <span>Subject: <strong className="text-text-primary">{ed.subject}</strong></span>
                    </div>
                    {ed.invoice && (
                      <div className="text-[11px] text-purple-700 font-mono">
                        Invoice {ed.invoice.invoiceNumber} ({ed.invoice.currency} {ed.invoice.total})
                      </div>
                    )}
                    {ed.errorMessage && (
                      <div className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded p-2">
                        {ed.errorMessage}
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1 border-t border-border-light text-[10px] text-text-muted">
                      <span>
                        Provider: <strong>{ed.provider}</strong> • Attempts: <strong>{ed.attemptCount || 1}</strong>
                      </span>
                      <div className="flex items-center gap-2">
                        <span>{new Date(ed.sentAt || ed.lastAttemptAt || ed.createdAt).toLocaleString()}</span>
                        {(ed.status === "FAILED" || ed.status === "PENDING") && (
                          <button
                            onClick={() => handleRetryEmail(ed.id)}
                            className="px-2 py-0.5 bg-purple-600 text-white rounded hover:bg-purple-700 font-medium"
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
