"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Building2,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Upload,
  Trash2,
  Globe,
  Mail,
  Phone,
  Landmark,
  Sparkles,
  FileText,
  CreditCard,
  Receipt,
  HelpCircle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";

interface BusinessProfileFormProps {
  initialSection?: "all" | "profile" | "invoicing" | "payment";
}

export function BusinessProfileForm({ initialSection = "all" }: BusinessProfileFormProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const logoInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState({
    name: "Amnay all",
    plan: "Basic Plan",
    email: "contact@amnay-all.com",
    phone: "+212 522 000 111",
    address: "Boulevard d'Anfa, Suite 402",
    city: "Casablanca",
    country: "Morocco",
    taxId: "ICE 002938475000032",
    taxLabel: "VAT",
    currency: "MAD",
    logoUrl: null as string | null,
    logoBase64: null as string | null,
    bankDetails: "",
    invoicePrefix: "A",
    quotePrefix: "Q",
    paymentDueDays: 15,
    defaultTerms: "Payment is due within the agreed payment period. Thank you for your business.",
    defaultNotes: "Thank you for your business. Please reach out if you have any questions.",
  });

  const [customCurrency, setCustomCurrency] = useState(false);

  useEffect(() => {
    async function loadBusiness() {
      try {
        setLoading(true);
        const res = await fetch("/api/business");
        const json = await res.json();
        if (json.success && json.data) {
          const d = json.data;
          setFormData({
            name: d.name || "Amnay all",
            plan: d.plan || "Basic Plan",
            email: d.email || "",
            phone: d.phone || "",
            address: d.address || "",
            city: d.city || "",
            country: d.country || "Morocco",
            taxId: d.taxId || "",
            taxLabel: d.taxLabel || "VAT",
            currency: d.currency || "MAD",
            logoUrl: d.logoUrl || null,
            logoBase64: d.logoBase64 || null,
            bankDetails: d.bankDetails || "",
            invoicePrefix: d.invoicePrefix || "A",
            quotePrefix: d.quotePrefix || "Q",
            paymentDueDays: d.paymentDueDays !== undefined && d.paymentDueDays !== null ? Number(d.paymentDueDays) : 15,
            defaultTerms: d.defaultTerms || "Payment is due within the agreed payment period. Thank you for your business.",
            defaultNotes: d.defaultNotes || "Thank you for your business. Please reach out if you have any questions.",
          });

          const standardCurrencies = ["MAD", "USD", "EUR", "GBP", "CAD", "AUD", "INR", "AED", "SAR", "CHF", "JPY"];
          if (d.currency && !standardCurrencies.includes(d.currency)) {
            setCustomCurrency(true);
          }
        }
      } catch (err) {
        console.error("Error loading business settings:", err);
      } finally {
        setLoading(false);
      }
    }
    loadBusiness();
  }, []);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg("Logo file size must be less than 5MB.");
      return;
    }

    try {
      setLogoUploading(true);
      setErrorMsg(null);

      // Local preview
      const reader = new FileReader();
      reader.onload = (event) => {
        const result = event.target?.result as string;
        setFormData((prev) => ({ ...prev, logoBase64: result }));
      };
      reader.readAsDataURL(file);

      // Upload to server
      const uploadData = new FormData();
      uploadData.append("file", file);

      const res = await fetch("/api/business/logo", {
        method: "POST",
        body: uploadData,
      });

      const json = await res.json();
      if (json.success && json.logoUrl) {
        setFormData((prev) => ({ ...prev, logoUrl: json.logoUrl }));
        setSuccessMsg("Business logo updated and saved.");
        setTimeout(() => setSuccessMsg(null), 3500);
      } else {
        setErrorMsg(json.error || "Failed to upload logo.");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Error uploading logo.");
    } finally {
      setLogoUploading(false);
    }
  };

  const handleRemoveLogo = async () => {
    try {
      setLogoUploading(true);
      setErrorMsg(null);
      await fetch("/api/business/logo", { method: "DELETE" });
      setFormData((prev) => ({ ...prev, logoUrl: null, logoBase64: null }));
      if (logoInputRef.current) logoInputRef.current.value = "";
      setSuccessMsg("Business logo removed.");
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to remove logo.");
    } finally {
      setLogoUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await fetch("/api/business", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to save business settings.");
      }

      setSuccessMsg("Business profile and document preferences successfully saved!");
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to save settings.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-12 text-center text-text-muted">
        <Loader2 className="w-6 h-6 animate-spin mx-auto text-brand-primary mb-2" />
        <p className="text-xs">Loading business configuration...</p>
      </div>
    );
  }

  const showProfile = initialSection === "all" || initialSection === "profile";
  const showPayment = initialSection === "all" || initialSection === "payment";
  const showInvoicing = initialSection === "all" || initialSection === "invoicing";

  return (
    <form onSubmit={handleSubmit} className="space-y-6 max-w-4xl">
      {successMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-medium">{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
          <span className="font-medium">{errorMsg}</span>
        </div>
      )}

      {/* 1. Business Identity & Branding */}
      {showProfile && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Business Identification & Branding</CardTitle>
                <CardDescription>
                  Company credentials printed on client invoices, quotations, and vector PDFs.
                </CardDescription>
              </div>
              <Badge variant="trial" className="flex items-center gap-1 font-semibold">
                <Sparkles className="w-3 h-3 text-amber-600" />
                <span>{formData.plan}</span>
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {/* Logo Upload Section */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pb-4 border-b border-border-light">
              <input
                type="file"
                ref={logoInputRef}
                accept="image/png,image/jpeg,image/jpg,image/webp,image/svg+xml"
                onChange={handleLogoUpload}
                className="hidden"
              />

              {formData.logoBase64 || formData.logoUrl ? (
                <div className="w-20 h-20 rounded-xl bg-surface-subtle border border-border-neutral flex items-center justify-center overflow-hidden shrink-0 relative group p-1">
                  <img
                    src={formData.logoBase64 || formData.logoUrl || ""}
                    alt="Company Logo"
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div className="w-20 h-20 rounded-xl bg-brand-light text-brand-primary font-bold text-2xl flex items-center justify-center border-2 border-dashed border-brand-primary/30 shrink-0">
                  {formData.name.charAt(0).toUpperCase()}
                </div>
              )}

              <div>
                <span className="text-xs font-semibold text-text-primary block">
                  Official Company Logo
                </span>
                <p className="text-[11px] text-text-secondary mt-0.5">
                  PNG, JPEG, or WEBP up to 5MB. Automatically embedded in invoice & estimate PDFs.
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="text-xs"
                    disabled={logoUploading}
                    onClick={() => logoInputRef.current?.click()}
                  >
                    {logoUploading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 mr-1 text-brand-primary" />
                    )}
                    <span>{formData.logoUrl ? "Change Logo" : "Upload Logo"}</span>
                  </Button>

                  {(formData.logoUrl || formData.logoBase64) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                      disabled={logoUploading}
                      onClick={handleRemoveLogo}
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1" />
                      <span>Remove</span>
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Legal Business Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary font-medium text-text-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Tax Identification Number (ICE / VAT / GSTIN / Tax ID)
                </label>
                <input
                  type="text"
                  value={formData.taxId}
                  onChange={(e) => setFormData({ ...formData, taxId: e.target.value })}
                  placeholder="e.g. ICE 002938475000032 or VAT-GB12345678"
                  className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-text-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Official Business Email
                </label>
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="contact@amnay-all.com"
                  className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-text-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Official Phone Number
                </label>
                <input
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="+212 522 000 111"
                  className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-text-primary"
                />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 2. Operating Location, Currency & International Tax Label */}
      {showProfile && (
        <Card>
          <CardHeader>
            <CardTitle>Operating Location, Currency & Tax Label</CardTitle>
            <CardDescription>
              Configurable for international use across multiple currencies and tax jurisdictions.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Base Accounting Currency
                </label>
                {!customCurrency ? (
                  <select
                    value={formData.currency}
                    onChange={(e) => {
                      if (e.target.value === "CUSTOM") {
                        setCustomCurrency(true);
                      } else {
                        setFormData({ ...formData, currency: e.target.value });
                      }
                    }}
                    className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary font-medium"
                  >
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
                    <option value="CUSTOM">+ Custom Currency Code...</option>
                  </select>
                ) : (
                  <div className="flex gap-1">
                    <input
                      type="text"
                      maxLength={5}
                      value={formData.currency}
                      onChange={(e) => setFormData({ ...formData, currency: e.target.value.toUpperCase() })}
                      placeholder="e.g. BRL"
                      className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary font-bold uppercase"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setCustomCurrency(false);
                        setFormData({ ...formData, currency: "MAD" });
                      }}
                      className="text-xs px-2"
                    >
                      Reset
                    </Button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Tax Header Label (International)
                </label>
                <input
                  type="text"
                  value={formData.taxLabel}
                  onChange={(e) => setFormData({ ...formData, taxLabel: e.target.value })}
                  placeholder="e.g. VAT, TVA, GST, or Tax"
                  className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-text-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Country
                </label>
                <input
                  type="text"
                  value={formData.country}
                  onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                  placeholder="Morocco"
                  className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-text-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  City / State / Region
                </label>
                <input
                  type="text"
                  value={formData.city}
                  onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                  placeholder="Casablanca"
                  className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-text-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Registered Physical Address
                </label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="Building, Street, Suite / Floor"
                  className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-text-primary"
                />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 3. Bank & Payment Settlement Details */}
      {(showPayment || showProfile) && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Landmark className="w-4 h-4 text-brand-primary" />
              <div>
                <CardTitle>Bank & Payment Details</CardTitle>
                <CardDescription>
                  Banking information and wire instructions automatically printed on invoices and quotation PDFs.
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-text-primary mb-1">
                Bank Wire Instructions / RIB / IBAN / SWIFT
              </label>
              <textarea
                rows={3}
                value={formData.bankDetails}
                onChange={(e) => setFormData({ ...formData, bankDetails: e.target.value })}
                placeholder={"Bank: Attijariwafa Bank\nAccount: 007 780 0001234567890123 45\nIBAN: MA64 0077 8000 0123 4567 8901 2345\nSWIFT / BIC: BCMAMAMC"}
                className="w-full text-xs bg-white border border-border-neutral rounded-lg p-2.5 font-mono text-text-primary focus:outline-none focus:border-brand-primary leading-relaxed"
              />
              <span className="text-[11px] text-text-muted mt-1 block">
                These bank instructions will appear in the "Bank / Payment Instructions" section of invoices and PDF downloads.
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 4. Invoicing & Document Preferences */}
      {(showInvoicing || showProfile) && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-brand-primary" />
              <div>
                <CardTitle>Invoicing & Document Preferences</CardTitle>
                <CardDescription>
                  Default numbering prefixes, payment terms, and notes automatically pre-filled on new documents.
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Default Invoice Prefix
                </label>
                <input
                  type="text"
                  maxLength={10}
                  value={formData.invoicePrefix}
                  onChange={(e) => setFormData({ ...formData, invoicePrefix: e.target.value })}
                  placeholder="A"
                  className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary font-semibold text-text-primary"
                />
                <span className="text-[10.5px] text-text-muted mt-1 block">
                  Example: <strong>{formData.invoicePrefix || "A"}00001</strong>
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Default Quotation Prefix
                </label>
                <input
                  type="text"
                  maxLength={10}
                  value={formData.quotePrefix}
                  onChange={(e) => setFormData({ ...formData, quotePrefix: e.target.value })}
                  placeholder="Q"
                  className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary font-semibold text-text-primary"
                />
                <span className="text-[10.5px] text-text-muted mt-1 block">
                  Example: <strong>{formData.quotePrefix || "Q"}00001</strong>
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Payment Due Credit Period (Days)
                </label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={formData.paymentDueDays}
                  onChange={(e) => setFormData({ ...formData, paymentDueDays: parseInt(e.target.value, 10) || 0 })}
                  className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary text-text-primary"
                />
                <span className="text-[10.5px] text-text-muted mt-1 block">
                  Automatically sets default Due Date = Issue Date + {formData.paymentDueDays} days.
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Default Customer Notes
                </label>
                <textarea
                  rows={3}
                  value={formData.defaultNotes}
                  onChange={(e) => setFormData({ ...formData, defaultNotes: e.target.value })}
                  placeholder="Thank you for your business. Please reach out if you have any questions."
                  className="w-full text-xs bg-white border border-border-neutral rounded-lg p-2.5 text-text-primary focus:outline-none focus:border-brand-primary leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Default Terms & Conditions
                </label>
                <textarea
                  rows={3}
                  value={formData.defaultTerms}
                  onChange={(e) => setFormData({ ...formData, defaultTerms: e.target.value })}
                  placeholder="Payment is due within agreed payment terms. Late payments may be subject to interest."
                  className="w-full text-xs bg-white border border-border-neutral rounded-lg p-2.5 text-text-primary focus:outline-none focus:border-brand-primary leading-relaxed"
                />
              </div>
            </div>
          </CardContent>

          <CardFooter className="flex items-center justify-between border-t border-border-light pt-4">
            <span className="text-xs text-text-muted">
              All settings are saved directly to SQLite (`dev.db`) and persist across server restarts.
            </span>

            <Button type="submit" size="sm" disabled={saving}>
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
              ) : (
                <Save className="w-3.5 h-3.5 mr-1.5" />
              )}
              <span>Save Changes</span>
            </Button>
          </CardFooter>
        </Card>
      )}
    </form>
  );
}
