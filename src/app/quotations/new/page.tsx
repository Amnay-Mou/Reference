"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Upload,
  Calendar,
  Building,
  Save,
  Download,
  AlertCircle,
  CheckCircle2,
  Loader2,
  X,
  UserPlus,
  ImageIcon,
  Package,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import {
  calculateInvoiceTotals,
  isCountBasedUnit,
  validateQuantityForUnit,
} from "@/lib/invoice-utils";
import { generateQuotationPDF } from "@/lib/pdf-generator";

interface LineItem {
  id: string;
  productId?: string | null;
  description: string;
  quantity: number;
  unit: string;
  rate: number;
  taxRate: number;
  discount: number;
}

interface ProductOption {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  unit: string;
  sellingPrice: number;
  taxRate: number;
  stockQuantity: number;
}

interface ClientOption {
  id: string;
  name: string;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  currency: string;
  taxId: string | null;
  address: string | null;
  city: string | null;
  country: string;
}

interface BusinessProfile {
  name: string;
  email: string | null;
  phone: string | null;
  taxId: string | null;
  address: string | null;
  city: string | null;
  country: string;
  currency: string;
  logoUrl?: string | null;
  logoBase64?: string | null;
}

function QuotationEditor() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("edit");
  const duplicateId = searchParams.get("duplicate");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [quotationNumber, setQuotationNumber] = useState("Q00001");
  const [quotationDate, setQuotationDate] = useState(() => {
    return new Date().toISOString().split("T")[0];
  });
  const [validUntil, setValidUntil] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().split("T")[0];
  });
  const [status, setStatus] = useState("Draft");
  const [currency, setCurrency] = useState("MAD");

  const [discountType, setDiscountType] = useState<"PERCENT" | "FLAT">("PERCENT");
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [notes, setNotes] = useState(
    "Estimate valid for 30 days. Contact us if you have any questions or customization requests."
  );
  const [terms, setTerms] = useState(
    "50% upfront payment upon project acceptance, remainder upon final deployment."
  );

  const [business, setBusiness] = useState<BusinessProfile>({
    name: "Amnay all",
    email: "contact@amnay-all.com",
    phone: "+212 522 000 111",
    taxId: "ICE 002938475000032",
    address: "Boulevard d'Anfa, Suite 402",
    city: "Casablanca",
    country: "Morocco",
    currency: "MAD",
    logoUrl: null,
  });

  // Business Logo State
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);

  const [clients, setClients] = useState<ClientOption[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<string>("");
  const [availableProducts, setAvailableProducts] = useState<ProductOption[]>([]);

  const [items, setItems] = useState<LineItem[]>([
    {
      id: "1",
      description: "Digital Brand Portal Architecture & Engineering",
      quantity: 1,
      unit: "Project",
      rate: 22000,
      taxRate: 20,
      discount: 0,
    },
  ]);

  // Client Quick Add Drawer
  const [clientDrawerOpen, setClientDrawerOpen] = useState(false);
  const [newClientName, setNewClientName] = useState("");
  const [newClientEmail, setNewClientEmail] = useState("");
  const [newClientPhone, setNewClientPhone] = useState("");
  const [newClientCity, setNewClientCity] = useState("Casablanca");
  const [newClientTaxId, setNewClientTaxId] = useState("");
  const [creatingClient, setCreatingClient] = useState(false);

  // Logo file upload handler
  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setErrorMsg("Please upload a valid image file (PNG or JPEG).");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg("Logo file size must be less than 5MB.");
      return;
    }

    try {
      setLogoUploading(true);
      setErrorMsg(null);

      // Create immediate preview and data URL for PDF
      const reader = new FileReader();
      reader.onload = (event) => {
        const result = event.target?.result as string;
        setLogoDataUrl(result);
      };
      reader.readAsDataURL(file);

      // Upload to server
      const form = new FormData();
      form.append("file", file);

      const res = await fetch("/api/business/logo", {
        method: "POST",
        body: form,
      });

      const json = await res.json();
      if (json.success && json.logoUrl) {
        setBusiness((prev) => ({ ...prev, logoUrl: json.logoUrl }));
        setSuccessMsg("Business logo updated and saved.");
        setTimeout(() => setSuccessMsg(null), 3000);
      } else {
        setErrorMsg(json.error || "Failed to upload logo.");
      }
    } catch (err) {
      setErrorMsg("Error uploading logo to server.");
    } finally {
      setLogoUploading(false);
    }
  };

  const handleRemoveLogo = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      setLogoUploading(true);
      await fetch("/api/business/logo", { method: "DELETE" });
      setBusiness((prev) => ({ ...prev, logoUrl: null }));
      setLogoDataUrl(null);
      if (logoInputRef.current) logoInputRef.current.value = "";
      setSuccessMsg("Business logo removed.");
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err) {
      setErrorMsg("Failed to remove logo.");
    } finally {
      setLogoUploading(false);
    }
  };

  useEffect(() => {
    async function loadData() {
      try {
        setLoading(true);
        const [bizRes, clientRes, numRes, prodRes] = await Promise.all([
          fetch("/api/business"),
          fetch("/api/clients"),
          fetch("/api/quotations?action=next-number"),
          fetch("/api/products"),
        ]);

        const bizJson = await bizRes.json();
        const clientJson = await clientRes.json();
        const numJson = await numRes.json();
        const prodJson = await prodRes.json();

        if (bizJson.success && bizJson.data) {
          const b = bizJson.data;
          setBusiness({
            name: b.name || "Amnay all",
            email: b.email,
            phone: b.phone,
            taxId: b.taxId || "ICE 002938475000032",
            address: b.address || "Boulevard d'Anfa",
            city: b.city || "Casablanca",
            country: b.country || "Morocco",
            currency: b.currency || "MAD",
            logoUrl: b.logoUrl || null,
          });
          if (!editId && !duplicateId) {
            if (b.currency) setCurrency(b.currency);
            if (b.defaultTerms) setTerms(b.defaultTerms);
            if (b.defaultNotes) setNotes(b.defaultNotes);
          }

          // Preload logo for PDF if present
          if (bizJson.data.logoBase64) {
            setLogoDataUrl(bizJson.data.logoBase64);
          } else if (bizJson.data.logoUrl) {
            try {
              const img = new Image();
              img.crossOrigin = "anonymous";
              img.onload = () => {
                const canvas = document.createElement("canvas");
                canvas.width = img.width;
                canvas.height = img.height;
                const ctx = canvas.getContext("2d");
                if (ctx) {
                  ctx.drawImage(img, 0, 0);
                  setLogoDataUrl(canvas.toDataURL("image/png"));
                }
              };
              img.src = bizJson.data.logoUrl;
            } catch (e) {
              console.warn("Could not preload logo as data URL:", e);
            }
          }
        }

        if (prodJson.success && prodJson.data) {
          setAvailableProducts(prodJson.data);
        }

        if (clientJson.success && clientJson.data) {
          setClients(clientJson.data);
          if (clientJson.data.length > 0) {
            setSelectedClientId(clientJson.data[0].id);
          }
        }

        if (numJson.success && numJson.nextNumber) {
          setQuotationNumber(numJson.nextNumber);
        }

        // If Editing or Duplicating
        const targetId = editId || duplicateId;
        if (targetId) {
          const qRes = await fetch(`/api/quotations?id=${targetId}`);
          const qJson = await qRes.json();
          if (qJson.success && qJson.data) {
            const q = qJson.data;
            if (editId) {
              setQuotationNumber(q.quotationNumber);
              setStatus(q.status);
            } else {
              setStatus("Draft");
            }

            setSelectedClientId(q.clientId);
            if (q.quotationDate) {
              setQuotationDate(new Date(q.quotationDate).toISOString().split("T")[0]);
            }
            if (q.validUntil) {
              setValidUntil(new Date(q.validUntil).toISOString().split("T")[0]);
            }
            setCurrency(q.currency || "MAD");
            setDiscountType(q.discountType || "PERCENT");
            setDiscountValue(q.discountValue || 0);
            if (q.notes) setNotes(q.notes);
            if (q.terms) setTerms(q.terms);

            if (q.items && q.items.length > 0) {
              setItems(
                q.items.map((it: any) => ({
                  id: it.id || String(Math.random()),
                  productId: it.productId || null,
                  description: it.description,
                  quantity: it.quantity,
                  unit: it.unit || "Hours",
                  rate: it.rate,
                  taxRate: it.taxRate,
                  discount: it.discount || 0,
                }))
              );
            }
          }
        }
      } catch (err) {
        console.error("Failed to load quotation form:", err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [editId, duplicateId]);

  const selectedClient = clients.find((c) => c.id === selectedClientId);

  const addLine = () => {
    setItems((prev) => [
      ...prev,
      {
        id: String(Date.now()),
        description: "",
        quantity: 1,
        unit: "Hours",
        rate: 0,
        taxRate: 20,
        discount: 0,
      },
    ]);
  };

  const removeLine = (id: string) => {
    if (items.length > 1) {
      setItems((prev) => prev.filter((i) => i.id !== id));
    }
  };

  const updateLine = (id: string, field: keyof LineItem, val: any) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: val } : item))
    );
  };

  const handleSelectProductForLine = (lineId: string, prod: ProductOption) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== lineId) return it;
        return {
          ...it,
          productId: prod.id,
          description: prod.name + (prod.description ? ` - ${prod.description}` : ""),
          unit: prod.unit || it.unit,
          rate: prod.sellingPrice,
          taxRate: prod.taxRate,
        };
      })
    );
  };

  const calc = calculateInvoiceTotals(
    items.map((it) => ({
      quantity: it.quantity,
      rate: it.rate,
      taxRate: it.taxRate,
      discount: it.discount,
    })),
    discountType,
    discountValue
  );

  const handleQuickAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientName.trim()) return;

    setCreatingClient(true);
    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newClientName.trim(),
          email: newClientEmail.trim() || null,
          phone: newClientPhone.trim() || null,
          city: newClientCity.trim() || null,
          taxId: newClientTaxId.trim() || null,
          currency,
          status: "Lead",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to create client.");
      }

      setClients((prev) => [json.data, ...prev]);
      setSelectedClientId(json.data.id);
      setClientDrawerOpen(false);
      setNewClientName("");
      setNewClientEmail("");
      setNewClientPhone("");
      setNewClientTaxId("");
    } catch (err: any) {
      alert(err.message || "Error creating client");
    } finally {
      setCreatingClient(false);
    }
  };

  const handleSaveQuotation = async (saveStatus?: string) => {
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const finalStatus = saveStatus || status;

    try {
      if (!selectedClientId) {
        throw new Error("Please select or add a client.");
      }

      if (items.some((i) => !i.description.trim())) {
        throw new Error("All line items must have a description.");
      }

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const numQty = Number(it.quantity);
        if (isNaN(numQty) || numQty <= 0) {
          throw new Error(`Item #${i + 1} (${it.description || "Line item"}) must have a quantity greater than zero.`);
        }
        const qtyCheck = validateQuantityForUnit(numQty, it.unit);
        if (!qtyCheck.valid) {
          throw new Error(`Item #${i + 1} (${it.description || "Line item"}): ${qtyCheck.error}`);
        }
      }

      const payload = {
        id: editId || undefined,
        clientId: selectedClientId,
        quotationNumber,
        quotationDate,
        validUntil,
        status: finalStatus,
        currency,
        discountType,
        discountValue,
        notes: notes.trim() || null,
        terms: terms.trim() || null,
        items: items.map((it) => ({
          productId: it.productId || null,
          description: it.description,
          quantity: Number(it.quantity) || 1,
          unit: it.unit || "Hours",
          rate: Number(it.rate) || 0,
          taxRate: Number(it.taxRate) || 0,
          discount: Number(it.discount) || 0,
        })),
      };

      const url = "/api/quotations";
      const method = editId ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to save quotation.");
      }

      setSuccessMsg(
        editId
          ? `Quotation ${quotationNumber} updated successfully!`
          : `Quotation ${json.data.quotationNumber} created successfully!`
      );

      setTimeout(() => {
        router.push("/quotations");
      }, 1200);
    } catch (err: any) {
      setErrorMsg(err.message || "An error occurred while saving.");
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPDF = () => {
    if (!selectedClient) {
      alert("Please select a client before downloading the PDF preview.");
      return;
    }

    const doc = generateQuotationPDF({
      quotationNumber,
      quotationDate,
      validUntil,
      status,
      currency,
      subtotal: calc.subtotal,
      discountTotal: calc.discountTotal,
      taxTotal: calc.taxTotal,
      total: calc.grandTotal,
      notes,
      terms,
      business: {
        ...business,
        logoBase64: logoDataUrl,
      },
      client: {
        name: selectedClient.name,
        contactPerson: selectedClient.contactPerson,
        email: selectedClient.email,
        phone: selectedClient.phone,
        address: selectedClient.address,
        city: selectedClient.city,
        country: selectedClient.country,
        taxId: selectedClient.taxId,
      },
      items: items.map((it, idx) => ({
        description: it.description || `Item #${idx + 1}`,
        quantity: it.quantity,
        unit: it.unit,
        rate: it.rate,
        taxRate: it.taxRate,
        discount: it.discount,
        amount: calc.items[idx]?.amount ?? it.quantity * it.rate,
      })),
    });

    doc.save(`Quotation_${quotationNumber}.pdf`);
  };

  if (loading) {
    return (
      <div className="p-16 text-center text-text-muted">
        <Loader2 className="w-8 h-8 animate-spin mx-auto text-brand-primary mb-3" />
        <p className="text-sm font-medium text-text-primary">Loading Quotation Editor...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {successMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Top Header / Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link href="/quotations">
            <Button variant="ghost" size="sm" className="p-2">
              <ArrowLeft className="w-4 h-4" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-text-primary">
                {editId
                  ? `Edit Quotation ${quotationNumber}`
                  : duplicateId
                  ? `Duplicate Quotation`
                  : `Create New Quotation`}
              </h1>
              <Badge
                variant={
                  status === "Accepted"
                    ? "success"
                    : status === "Sent"
                    ? "info"
                    : status === "Rejected"
                    ? "warning"
                    : "default"
                }
              >
                {status}
              </Badge>
            </div>
            <p className="text-xs text-text-secondary mt-0.5">
              Refrens-inspired sales estimate engine with validity tracking & PDF export
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleDownloadPDF}
            className="text-xs"
          >
            <Download className="w-3.5 h-3.5 mr-1" />
            <span>Download PDF</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={saving}
            onClick={() => handleSaveQuotation("Draft")}
          >
            <span>Save As Draft</span>
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={saving}
            onClick={() => handleSaveQuotation("Sent")}
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
            ) : (
              <Save className="w-3.5 h-3.5 mr-1" />
            )}
            <span>{editId ? "Update Estimate" : "Save & Send Quote"}</span>
          </Button>
        </div>
      </div>

      {/* Main Quotation Sheet */}
      <Card className="p-6 md:p-8 space-y-8 bg-white max-w-4xl mx-auto shadow-md">
        {/* Top Header Grid */}
        <div className="flex flex-col md:flex-row justify-between gap-6 border-b border-border-light pb-6">
          <div className="space-y-3 flex-1">
            {/* Interactive Business Logo Area */}
            <input
              type="file"
              ref={logoInputRef}
              accept="image/png,image/jpeg,image/jpg"
              className="hidden"
              onChange={handleLogoUpload}
            />

            {business.logoUrl || logoDataUrl ? (
              <div
                onClick={() => logoInputRef.current?.click()}
                className="w-44 h-20 relative rounded-lg border border-border-neutral overflow-hidden group cursor-pointer bg-white flex items-center justify-center p-1.5 transition-all hover:border-brand-primary shadow-xs"
                title="Click to change logo"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={logoDataUrl || business.logoUrl || ""}
                  alt="Business Logo"
                  className="max-h-full max-w-full object-contain"
                />

                {/* Hover Overlay */}
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white text-[10px] font-medium">
                  <Upload className="w-4 h-4 mb-0.5" />
                  <span>Change Logo</span>
                </div>

                {/* Remove Logo Button */}
                <button
                  type="button"
                  onClick={handleRemoveLogo}
                  className="absolute top-1 right-1 p-1 rounded-full bg-white/90 text-text-secondary hover:text-red-600 hover:bg-white shadow-xs opacity-0 group-hover:opacity-100 transition-opacity z-10"
                  title="Remove logo"
                >
                  <X className="w-3 h-3" />
                </button>

                {logoUploading && (
                  <div className="absolute inset-0 bg-white/80 flex items-center justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-brand-primary" />
                  </div>
                )}
              </div>
            ) : (
              <div
                onClick={() => logoInputRef.current?.click()}
                className="w-44 h-20 border-2 border-dashed border-border-neutral rounded-lg flex flex-col items-center justify-center p-2 text-center bg-surface-subtle hover:bg-white cursor-pointer transition-colors hover:border-brand-primary"
              >
                {logoUploading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin text-brand-primary mb-1" />
                    <span className="text-[11px] font-semibold text-text-primary">Uploading...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-5 h-5 text-text-muted mb-1" />
                    <span className="text-[11px] font-semibold text-text-primary">Business Logo</span>
                    <span className="text-[9px] text-text-muted">PNG or JPEG up to 1080px</span>
                  </>
                )}
              </div>
            )}

            <div className="space-y-1">
              <h2 className="text-base font-bold text-text-primary">{business.name}</h2>
              <p className="text-xs text-text-secondary">
                {business.address ? `${business.address}, ` : ""}
                {business.city}, {business.country}
              </p>
              {business.taxId && (
                <p className="text-xs text-text-secondary">Tax ID: {business.taxId}</p>
              )}
            </div>
          </div>

          <div className="w-full md:w-72 space-y-3 bg-surface-subtle/50 p-4 rounded-lg border border-border-light">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-text-secondary">Quote No:</span>
              <input
                type="text"
                value={quotationNumber}
                onChange={(e) => setQuotationNumber(e.target.value)}
                className="w-28 text-right font-bold text-text-primary bg-white px-2 py-1 rounded border border-border-neutral text-xs"
              />
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-text-secondary">Quotation Date:</span>
              <input
                type="date"
                value={quotationDate}
                onChange={(e) => setQuotationDate(e.target.value)}
                className="w-32 text-right text-text-primary bg-white px-2 py-1 rounded border border-border-neutral text-xs"
              />
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-text-secondary">Valid Until:</span>
              <input
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="w-32 text-right text-text-primary bg-white px-2 py-1 rounded border border-border-neutral text-xs"
              />
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-text-secondary">Currency:</span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-28 text-right font-medium text-text-primary bg-white px-2 py-1 rounded border border-border-neutral text-xs"
              >
                {!["MAD", "USD", "EUR", "GBP", "CAD", "AUD", "INR", "AED", "SAR", "CHF", "JPY"].includes(currency) && (
                  <option value={currency}>{currency}</option>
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
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-text-secondary">Status:</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-28 text-right font-medium text-text-primary bg-white px-2 py-1 rounded border border-border-neutral text-xs"
              >
                <option value="Draft">Draft</option>
                <option value="Sent">Sent</option>
                <option value="Accepted">Accepted</option>
                <option value="Rejected">Rejected</option>
                <option value="Expired">Expired</option>
              </select>
            </div>
          </div>
        </div>

        {/* Client Selection ("Estimate Prepared For") */}
        <div className="border border-dashed border-border-neutral rounded-lg p-4 bg-surface-subtle/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1 flex-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              Estimate Prepared For <span className="text-red-500">*</span>
            </span>
            {selectedClient ? (
              <div>
                <h3 className="text-sm font-bold text-text-primary">{selectedClient.name}</h3>
                <p className="text-xs text-text-secondary">
                  {selectedClient.contactPerson ? `${selectedClient.contactPerson}  |  ` : ""}
                  {selectedClient.email || "No email"}  |  {selectedClient.phone || "No phone"}
                </p>
                {selectedClient.taxId && (
                  <p className="text-[11px] text-text-muted mt-0.5">Tax ID: {selectedClient.taxId}</p>
                )}
              </div>
            ) : (
              <p className="text-xs text-red-500 font-medium">Please select a prospective client</p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {clients.length > 0 && (
              <select
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                className="text-xs h-9 px-2 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary font-medium"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setClientDrawerOpen(true)}
              className="text-xs"
            >
              <UserPlus className="w-3.5 h-3.5 mr-1" />
              <span>+ Add Client</span>
            </Button>
          </div>
        </div>

        {/* Line Items Table */}
        <div className="space-y-3">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-subtle border-y border-border-neutral text-text-secondary font-medium">
                <tr>
                  <th className="p-2.5">Scope / Item Description <span className="text-red-500">*</span></th>
                  <th className="p-2.5 w-20 text-center">Qty</th>
                  <th className="p-2.5 w-24">Unit</th>
                  <th className="p-2.5 w-28 text-right">Rate</th>
                  <th className="p-2.5 w-20 text-center">Tax %</th>
                  <th className="p-2.5 w-20 text-center">Disc %</th>
                  <th className="p-2.5 w-28 text-right">Amount</th>
                  <th className="p-2.5 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-light">
                {items.map((item, idx) => {
                  const lineCalc = calc.items[idx];
                  return (
                    <tr key={item.id} className="hover:bg-surface-subtle/40">
                      <td className="p-2">
                        <div className="space-y-1">
                          <input
                            type="text"
                            required
                            value={item.description}
                            placeholder="Description of proposed service or deliverable"
                            onChange={(e) => updateLine(item.id, "description", e.target.value)}
                            className="w-full bg-white border border-border-neutral rounded px-2 py-1.5 text-xs text-text-primary focus:outline-none focus:border-brand-primary"
                          />
                          {availableProducts.length > 0 && (
                            <div className="flex items-center gap-1.5 text-[11px] text-text-muted">
                              <span>Catalog:</span>
                              <select
                                value={item.productId || ""}
                                onChange={(e) => {
                                  const selectedId = e.target.value;
                                  if (!selectedId) {
                                    updateLine(item.id, "productId", null);
                                    return;
                                  }
                                  const prod = availableProducts.find((p) => p.id === selectedId);
                                  if (prod) handleSelectProductForLine(item.id, prod);
                                }}
                                className="text-[10px] bg-surface-subtle border border-border-neutral rounded px-1.5 py-0.5 text-text-secondary cursor-pointer hover:border-brand-primary max-w-[240px]"
                              >
                                <option value="">Custom item / Select product...</option>
                                {availableProducts.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({p.sku}) — {currency} {p.sellingPrice}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="p-2">
                        {(() => {
                          const isCountUnit = isCountBasedUnit(item.unit);
                          const qtyVal = Number(item.quantity);
                          const qtyCheck = validateQuantityForUnit(qtyVal, item.unit);
                          const hasInvalidQty = !qtyCheck.valid && qtyVal > 0;
                          return (
                            <div>
                              <input
                                type="number"
                                min={isCountUnit ? "1" : "0.0001"}
                                step={isCountUnit ? "1" : "any"}
                                value={item.quantity}
                                onChange={(e) =>
                                  updateLine(item.id, "quantity", Number(e.target.value) || 0)
                                }
                                className={`w-full text-center bg-white border rounded px-1 py-1.5 text-xs text-text-primary ${
                                  hasInvalidQty
                                    ? "border-red-500 bg-red-50/30 focus:border-red-600 focus:outline-none"
                                    : "border-border-neutral focus:border-brand-primary focus:outline-none"
                                }`}
                              />
                              {hasInvalidQty && (
                                <span className="block text-[10px] text-red-600 mt-0.5 text-center leading-tight">
                                  {isCountUnit ? "Whole number only" : "Must be > 0"}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="p-2">
                        <select
                          value={item.unit}
                          onChange={(e) => updateLine(item.id, "unit", e.target.value)}
                          className="w-full bg-white border border-border-neutral rounded px-2 py-1.5 text-xs text-text-primary focus:outline-none focus:border-brand-primary"
                        >
                          {!["Pcs", "Units", "Items", "Nos", "Project", "Hours", "Days", "Box", "Kg", "Liters", "Meters", "Set", "Month"].includes(item.unit) && (
                            <option value={item.unit}>{item.unit}</option>
                          )}
                          <option value="Pcs">Pcs</option>
                          <option value="Units">Units</option>
                          <option value="Items">Items</option>
                          <option value="Nos">Nos</option>
                          <option value="Box">Box</option>
                          <option value="Set">Set</option>
                          <option value="Project">Project</option>
                          <option value="Hours">Hours</option>
                          <option value="Days">Days</option>
                          <option value="Month">Month</option>
                          <option value="Kg">Kg</option>
                          <option value="Liters">Liters</option>
                          <option value="Meters">Meters</option>
                        </select>
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={item.rate}
                          onChange={(e) =>
                            updateLine(item.id, "rate", Number(e.target.value) || 0)
                          }
                          className="w-full text-right bg-white border border-border-neutral rounded px-2 py-1.5 text-xs text-text-primary"
                        />
                      </td>
                      <td className="p-2">
                        <select
                          value={item.taxRate}
                          onChange={(e) =>
                            updateLine(item.id, "taxRate", Number(e.target.value) || 0)
                          }
                          className="w-full text-center bg-white border border-border-neutral rounded px-1 py-1.5 text-xs text-text-primary"
                        >
                          <option value={0}>0%</option>
                          <option value={5}>5%</option>
                          <option value={10}>10%</option>
                          <option value={14}>14%</option>
                          <option value={20}>20%</option>
                        </select>
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={item.discount}
                          onChange={(e) =>
                            updateLine(item.id, "discount", Number(e.target.value) || 0)
                          }
                          className="w-full text-center bg-white border border-border-neutral rounded px-1 py-1.5 text-xs text-text-primary"
                        />
                      </td>
                      <td className="p-2 text-right font-semibold text-text-primary whitespace-nowrap">
                        {currency} {(lineCalc?.amount ?? item.quantity * item.rate).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-2 text-center">
                        <button
                          type="button"
                          onClick={() => removeLine(item.id)}
                          disabled={items.length === 1}
                          className="text-text-muted hover:text-red-500 disabled:opacity-30 transition-colors p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={addLine}>
              <Plus className="w-3.5 h-3.5 mr-1" />
              <span>Add New Line</span>
            </Button>

            {availableProducts.length > 0 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  const p = availableProducts[0];
                  setItems((prev) => [
                    ...prev,
                    {
                      id: String(Date.now()),
                      productId: p.id,
                      description: p.name + (p.description ? ` - ${p.description}` : ""),
                      quantity: 1,
                      unit: p.unit || "Pcs",
                      rate: p.sellingPrice,
                      taxRate: p.taxRate,
                      discount: 0,
                    },
                  ]);
                }}
                className="text-xs"
              >
                <Package className="w-3.5 h-3.5 mr-1" />
                <span>Add from Catalog</span>
              </Button>
            )}
          </div>
        </div>

        {/* Totals & Adjustments Section */}
        <div className="flex flex-col sm:flex-row justify-between gap-6 pt-4 border-t border-border-light">
          <div className="flex-1 space-y-4">
            <div>
              <span className="text-xs font-semibold text-text-primary">Estimate Notes</span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Scope details or timeline estimation..."
                className="w-full mt-1 bg-surface-subtle/50 border border-border-neutral rounded-lg p-2.5 text-xs text-text-primary focus:outline-none focus:border-brand-primary"
              />
            </div>

            <div>
              <span className="text-xs font-semibold text-text-primary">Terms & Validity</span>
              <textarea
                rows={2}
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                placeholder="Acceptance conditions..."
                className="w-full mt-1 bg-surface-subtle/50 border border-border-neutral rounded-lg p-2.5 text-xs text-text-primary focus:outline-none focus:border-brand-primary"
              />
            </div>
          </div>

          <div className="w-full sm:w-80 space-y-3 bg-surface-subtle/40 p-4 rounded-lg border border-border-neutral">
            <div className="flex justify-between text-xs text-text-secondary">
              <span>Subtotal:</span>
              <span className="font-medium text-text-primary">
                {currency} {calc.subtotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
            </div>

            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-1.5">
                <span className="text-text-secondary">Discount:</span>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as any)}
                  className="bg-white border border-border-neutral rounded text-[11px] px-1 py-0.5"
                >
                  <option value="PERCENT">%</option>
                  <option value="FLAT">{currency}</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(Number(e.target.value) || 0)}
                  className="w-16 text-right bg-white border border-border-neutral rounded px-1.5 py-0.5 text-xs"
                />
                <span className="text-text-secondary w-16 text-right">
                  - {currency} {calc.discountTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <div className="flex justify-between text-xs text-text-secondary">
              <span>Estimated Tax (VAT):</span>
              <span className="font-medium text-text-primary">
                + {currency} {calc.taxTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
            </div>

            <div className="pt-2 border-t border-border-neutral flex justify-between text-base font-bold text-text-primary">
              <span>Estimate Total:</span>
              <span className="text-brand-primary">
                {currency} {calc.grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>
      </Card>

      {/* Quick Add Client Modal */}
      {clientDrawerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setClientDrawerOpen(false)}
          />

          <Card className="relative w-full max-w-md p-6 bg-white z-10 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-light pb-3 mb-4">
              <div className="flex items-center gap-2">
                <Building className="w-5 h-5 text-brand-primary" />
                <h3 className="text-sm font-bold text-text-primary">Add New Client</h3>
              </div>
              <button onClick={() => setClientDrawerOpen(false)} className="text-text-muted hover:text-text-primary">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleQuickAddClient} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Company / Client Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  placeholder="e.g. Atlas Digital Media"
                  className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-text-primary mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={newClientEmail}
                    onChange={(e) => setNewClientEmail(e.target.value)}
                    placeholder="contact@atlas.ma"
                    className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-text-primary mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={newClientPhone}
                    onChange={(e) => setNewClientPhone(e.target.value)}
                    placeholder="+212 600 000000"
                    className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-text-primary mb-1">
                    City
                  </label>
                  <input
                    type="text"
                    value={newClientCity}
                    onChange={(e) => setNewClientCity(e.target.value)}
                    className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-text-primary mb-1">
                    Tax ID (ICE / VAT)
                  </label>
                  <input
                    type="text"
                    value={newClientTaxId}
                    onChange={(e) => setNewClientTaxId(e.target.value)}
                    placeholder="ICE 00492837400001"
                    className="w-full text-xs h-9 px-3 bg-white border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-border-light flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setClientDrawerOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={creatingClient}>
                  {creatingClient && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                  <span>Save Client</span>
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function NewQuotationPage() {
  return (
    <Suspense
      fallback={
        <div className="p-16 text-center text-text-muted">
          <Loader2 className="w-8 h-8 animate-spin mx-auto text-brand-primary mb-3" />
          <p className="text-sm">Loading Quotation Editor...</p>
        </div>
      }
    >
      <QuotationEditor />
    </Suspense>
  );
}
