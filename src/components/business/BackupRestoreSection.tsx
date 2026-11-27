"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Download,
  Upload,
  Database,
  FileJson,
  FileSpreadsheet,
  Archive,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Loader2,
  RefreshCw,
  ShieldCheck,
  FileText,
  Users,
  Building,
  Package,
  Receipt,
  ArrowRight,
  X,
  FileCheck,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";

interface BackupSummaryData {
  businessName: string;
  currency: string;
  backupVersion: string;
  application: string;
  totalRecords: number;
  counts: Record<string, number>;
  lastUpdated: string;
}

interface ValidationData {
  valid: boolean;
  errors: string[];
  warnings: string[];
  backupInfo?: {
    version: string;
    application: string;
    exportedAt: string;
    businessName: string;
    currency: string;
    totalRecords: number;
    attachmentsCount: number;
  };
  affectedRecords?: Record<string, { current: number; backup: number; diff: number }>;
  attachments?: Array<{
    filename: string;
    targetPath: string;
    size: number;
    existsOnDisk: boolean;
  }>;
  payload?: any;
}

export function BackupRestoreSection() {
  const [summary, setSummary] = useState<BackupSummaryData | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [exportingType, setExportingType] = useState<"json" | "zip" | null>(null);
  const [exportingCsv, setExportingCsv] = useState<string | null>(null);

  // Restore flow states
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<ValidationData | null>(null);
  const [restoreMode, setRestoreMode] = useState<"replace" | "merge">("replace");
  const [confirmed, setConfirmed] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreSuccess, setRestoreSuccess] = useState<{
    message: string;
    restoredCounts: Record<string, number>;
    attachmentsRestored?: number;
  } | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load summary on mount
  const fetchSummary = async () => {
    try {
      setLoadingSummary(true);
      const res = await fetch("/api/backup/summary");
      const json = await res.json();
      if (json.success && json.data) {
        setSummary(json.data);
      }
    } catch (e) {
      console.error("Failed to fetch backup summary:", e);
    } finally {
      setLoadingSummary(false);
    }
  };

  useEffect(() => {
    fetchSummary();
  }, []);

  // Handle Export (JSON or ZIP)
  const handleExport = (type: "json" | "zip") => {
    setExportingType(type);
    const link = document.createElement("a");
    link.href = `/api/backup/export?type=${type}`;
    link.download = "";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => setExportingType(null), 1200);
  };

  // Handle CSV Module Export
  const handleCSVExport = (moduleKey: string) => {
    setExportingCsv(moduleKey);
    const link = document.createElement("a");
    link.href = `/api/backup/export/csv?module=${encodeURIComponent(moduleKey)}`;
    link.download = "";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => setExportingCsv(null), 1000);
  };

  // Handle file selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
      setValidationResult(null);
      setConfirmed(false);
      setRestoreSuccess(null);
      setRestoreError(null);
    }
  };

  // Pre-flight validation (Read-only)
  const handleValidate = async () => {
    if (!selectedFile) return;

    try {
      setValidating(true);
      setRestoreError(null);
      setValidationResult(null);

      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch("/api/backup/validate", {
        method: "POST",
        body: formData,
      });

      const json = await res.json();
      if (json.success && json.validation) {
        setValidationResult(json.validation);
      } else {
        setRestoreError(json.error || "Failed to validate backup file.");
      }
    } catch (err: any) {
      setRestoreError(`Validation request failed: ${err.message}`);
    } finally {
      setValidating(false);
    }
  };

  // Execute safe transactional restore
  const handleRestore = async () => {
    if (!selectedFile || !confirmed || !validationResult?.valid) return;

    try {
      setRestoring(true);
      setRestoreError(null);
      setRestoreSuccess(null);

      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("confirm", "true");
      formData.append("mode", restoreMode);
      formData.append("overwriteFiles", "false");

      const res = await fetch("/api/backup/restore", {
        method: "POST",
        body: formData,
      });

      const json = await res.json();
      if (json.success) {
        setRestoreSuccess({
          message: json.message,
          restoredCounts: json.restoredCounts,
          attachmentsRestored: json.attachmentsRestored,
        });
        setValidationResult(null);
        setSelectedFile(null);
        setConfirmed(false);
        fetchSummary();
      } else {
        setRestoreError(json.error || "Restore operation failed. Database was preserved.");
      }
    } catch (err: any) {
      setRestoreError(`Restore error: ${err.message}. Database changes rolled back.`);
    } finally {
      setRestoring(false);
    }
  };

  const csvModules = [
    { key: "invoices", label: "Invoices", icon: FileText, desc: "Headers, totals, payment statuses" },
    { key: "invoice-items", label: "Invoice Items", icon: FileSpreadsheet, desc: "Line items, units, rates, taxes" },
    { key: "quotations", label: "Quotations", icon: FileText, desc: "Estimates, terms, conversion links" },
    { key: "expenses", label: "Expenditures", icon: Receipt, desc: "Bills, categories, taxes, receipts" },
    { key: "clients", label: "Clients CRM", icon: Users, desc: "Contact details, tax IDs, balances" },
    { key: "vendors", label: "Vendors CRM", icon: Building, desc: "Supplier details, payment terms" },
    { key: "products", label: "Products & Stock", icon: Package, desc: "Catalog, prices, inventory levels" },
    { key: "payment-receipts", label: "Payment Receipts", icon: Receipt, desc: "Inward cash movements" },
    { key: "payout-receipts", label: "Payout Receipts", icon: Receipt, desc: "Outward payments to suppliers" },
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      {/* 1. Workspace Backup (Export) */}
      <Card className="p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-border-light">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-text-primary">Workspace Data Backup</h2>
              <Badge variant="brand">Version 1.0.0</Badge>
            </div>
            <p className="text-xs text-text-secondary mt-1">
              Create a full portable snapshot of your business settings, CRM contacts, catalog, documents, and transaction records.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleExport("json")}
              disabled={exportingType !== null}
              className="gap-2"
            >
              {exportingType === "json" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-primary" />
              ) : (
                <FileJson className="w-3.5 h-3.5 text-brand-primary" />
              )}
              <span>Export JSON Backup</span>
            </Button>

            <Button
              variant="primary"
              size="sm"
              onClick={() => handleExport("zip")}
              disabled={exportingType !== null}
              className="gap-2"
            >
              {exportingType === "zip" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Archive className="w-3.5 h-3.5" />
              )}
              <span>Export Full ZIP (Data + Files)</span>
            </Button>
          </div>
        </div>

        {/* Current Workspace Stats */}
        <div className="mt-5">
          <div className="flex items-center justify-between text-xs text-text-secondary mb-3">
            <span className="font-semibold text-text-primary">Current Workspace Records:</span>
            {loadingSummary ? (
              <span className="flex items-center gap-1.5 text-xs text-text-secondary">
                <Loader2 className="w-3 h-3 animate-spin" /> Loading stats...
              </span>
            ) : (
              <span>Total records: <strong className="text-text-primary">{summary?.totalRecords ?? 0}</strong></span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {summary?.counts &&
              Object.entries(summary.counts)
                .filter(([k]) => k !== "business")
                .map(([key, count]) => (
                  <div
                    key={key}
                    className="p-2.5 bg-surface-subtle rounded-md border border-border-neutral text-xs flex items-center justify-between"
                  >
                    <span className="capitalize text-text-secondary">
                      {key.replace(/([A-Z])/g, " $1").trim()}
                    </span>
                    <span className="font-bold text-text-primary">{count}</span>
                  </div>
                ))}
          </div>
        </div>
      </Card>

      {/* 2. Global Module CSV Exports */}
      <Card className="p-6">
        <div className="pb-4 border-b border-border-light">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-text-primary">Global Module CSV Exports</h2>
            <Badge variant="neutral">RFC 4180 Compliant</Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Download individual business modules as clean spreadsheets compatible with Excel, Google Sheets, or accounting software.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 mt-4">
          {csvModules.map((m) => {
            const Icon = m.icon;
            const isExporting = exportingCsv === m.key;
            return (
              <div
                key={m.key}
                className="p-3 bg-white border border-border-neutral rounded-lg flex flex-col justify-between hover:border-brand-primary/40 transition-colors"
              >
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <Icon className="w-4 h-4 text-brand-primary" />
                    <span className="text-xs font-bold text-text-primary">{m.label}</span>
                  </div>
                  <p className="text-[11px] text-text-secondary line-clamp-1">{m.desc}</p>
                </div>

                <div className="mt-3 pt-2 border-t border-border-light flex justify-end">
                  <button
                    onClick={() => handleCSVExport(m.key)}
                    disabled={isExporting}
                    className="text-xs text-brand-primary hover:text-brand-hover font-semibold flex items-center gap-1 disabled:opacity-50"
                  >
                    {isExporting ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Download className="w-3 h-3" />
                    )}
                    <span>Download CSV</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* 3. Workspace Data Restore */}
      <Card className="p-6">
        <div className="pb-4 border-b border-border-light">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-text-primary">Workspace Data Restore</h2>
            <Badge variant="warning">Strict Safety Guardrails</Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Restore workspace records from a previously exported versioned JSON backup or ZIP archive.
            Validation and preview are performed in read-only mode; your database will never mutate without explicit confirmation.
          </p>
        </div>

        {/* Success Alert */}
        {restoreSuccess && (
          <div className="mt-4 p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs space-y-2">
            <div className="flex items-center gap-2 font-bold text-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{restoreSuccess.message}</span>
            </div>
            <p>The workspace was restored transactionally. Preserved records breakdown:</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-[11px]">
              {Object.entries(restoreSuccess.restoredCounts).map(([key, count]) => (
                <div key={key} className="bg-white/80 p-1.5 rounded border border-emerald-100">
                  <span className="capitalize">{key}:</span> <strong>{count}</strong>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Error Alert */}
        {restoreError && (
          <div className="mt-4 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span className="font-bold">Restore Error</span>
              <p>{restoreError}</p>
            </div>
          </div>
        )}

        {/* File Dropzone / Selector */}
        {!validationResult && (
          <div className="mt-5">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept=".json,.zip,application/json,application/zip"
              className="hidden"
            />

            <div
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-border-neutral hover:border-brand-primary rounded-lg p-6 text-center cursor-pointer transition-colors bg-surface-subtle/50"
            >
              <Upload className="w-8 h-8 text-brand-primary mx-auto mb-2" />
              <p className="text-xs font-semibold text-text-primary">
                {selectedFile ? selectedFile.name : "Click to select a .json or .zip backup file"}
              </p>
              <p className="text-[11px] text-text-secondary mt-1">
                Supports portable JSON backups and full ZIP archives containing logos and receipts.
              </p>
            </div>

            {selectedFile && (
              <div className="mt-3 flex items-center justify-between p-3 bg-white border border-border-neutral rounded-lg">
                <div className="flex items-center gap-2 text-xs">
                  <FileCheck className="w-4 h-4 text-emerald-600" />
                  <span className="font-medium text-text-primary">{selectedFile.name}</span>
                  <span className="text-text-secondary">
                    ({(selectedFile.size / 1024).toFixed(1)} KB)
                  </span>
                </div>

                <Button
                  size="sm"
                  variant="primary"
                  onClick={handleValidate}
                  disabled={validating}
                  className="gap-1.5"
                >
                  {validating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  <span>Inspect & Validate Backup</span>
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Step 2 & 3: Preview & Confirmation Step */}
        {validationResult && (
          <div className="mt-5 space-y-4">
            {/* Status Header */}
            <div className="flex items-center justify-between p-3.5 rounded-lg border bg-surface-subtle">
              <div className="flex items-center gap-2.5">
                {validationResult.valid ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                )}
                <div>
                  <h4 className="text-xs font-bold text-text-primary">
                    {validationResult.valid
                      ? "Pre-Flight Validation Succeeded"
                      : "Backup Integrity Errors Detected"}
                  </h4>
                  <p className="text-[11px] text-text-secondary">
                    Exported from <strong>{validationResult.backupInfo?.businessName}</strong> on{" "}
                    {validationResult.backupInfo?.exportedAt
                      ? new Date(validationResult.backupInfo.exportedAt).toLocaleString()
                      : "Unknown"}
                  </p>
                </div>
              </div>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setValidationResult(null);
                  setSelectedFile(null);
                  setConfirmed(false);
                }}
                className="text-xs"
              >
                <X className="w-3.5 h-3.5 mr-1" /> Clear Preview
              </Button>
            </div>

            {/* Validation Errors/Warnings */}
            {validationResult.errors.length > 0 && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800 space-y-1">
                <span className="font-bold">Errors preventing restore:</span>
                <ul className="list-disc list-inside">
                  {validationResult.errors.map((e, idx) => (
                    <li key={idx}>{e}</li>
                  ))}
                </ul>
              </div>
            )}

            {validationResult.warnings.length > 0 && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-800 space-y-1">
                <span className="font-bold">Warnings:</span>
                <ul className="list-disc list-inside">
                  {validationResult.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Affected Records Comparison Table */}
            {validationResult.affectedRecords && (
              <div className="border border-border-neutral rounded-lg overflow-hidden">
                <div className="bg-surface-subtle px-4 py-2 border-b border-border-neutral text-xs font-bold text-text-primary flex items-center justify-between">
                  <span>Affected Records Comparison</span>
                  <span className="text-[11px] text-text-secondary font-normal">
                    Comparing current SQLite records vs incoming backup
                  </span>
                </div>
                <div className="divide-y divide-border-light text-xs">
                  <div className="grid grid-cols-4 px-4 py-2 bg-gray-50 font-semibold text-text-secondary text-[11px]">
                    <span>Module / Entity</span>
                    <span className="text-right">Current Workspace</span>
                    <span className="text-right">Incoming Backup</span>
                    <span className="text-right">Net Change</span>
                  </div>
                  {Object.entries(validationResult.affectedRecords).map(([entity, stats]) => (
                    <div key={entity} className="grid grid-cols-4 px-4 py-2 items-center hover:bg-gray-50/50">
                      <span className="capitalize font-medium text-text-primary">
                        {entity.replace(/([A-Z])/g, " $1").trim()}
                      </span>
                      <span className="text-right text-text-secondary">{stats.current}</span>
                      <span className="text-right font-semibold text-text-primary">{stats.backup}</span>
                      <span
                        className={`text-right font-mono font-medium ${
                          stats.diff > 0
                            ? "text-emerald-600"
                            : stats.diff < 0
                            ? "text-rose-600"
                            : "text-text-secondary"
                        }`}
                      >
                        {stats.diff > 0 ? `+${stats.diff}` : stats.diff}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Attachments preview if present */}
            {validationResult.attachments && validationResult.attachments.length > 0 && (
              <div className="p-3 bg-surface-subtle rounded-lg border border-border-neutral text-xs space-y-1.5">
                <span className="font-bold text-text-primary flex items-center gap-1.5">
                  <Archive className="w-3.5 h-3.5 text-brand-primary" />
                  <span>Included Attachments ({validationResult.attachments.length}):</span>
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {validationResult.attachments.map((att, i) => (
                    <div key={i} className="flex items-center justify-between p-2 bg-white rounded border border-border-neutral text-[11px]">
                      <span className="truncate max-w-[200px]" title={att.filename}>{att.filename}</span>
                      <span className="text-text-secondary">{(att.size / 1024).toFixed(1)} KB</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Restore Mode Selection */}
            {validationResult.valid && (
              <div className="p-4 bg-amber-50/50 border border-amber-200 rounded-lg space-y-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="text-xs font-bold text-amber-900">Restore Configuration</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                    restoreMode === "replace"
                      ? "border-brand-primary bg-white ring-1 ring-brand-primary"
                      : "border-border-neutral bg-white hover:border-gray-300"
                  }`}>
                    <div className="flex items-center gap-2 font-bold text-text-primary">
                      <input
                        type="radio"
                        name="restoreMode"
                        value="replace"
                        checked={restoreMode === "replace"}
                        onChange={() => setRestoreMode("replace")}
                        className="text-brand-primary"
                      />
                      <span>Full Workspace Replacement</span>
                    </div>
                    <p className="text-[11px] text-text-secondary mt-1 pl-5">
                      Recommended. Clears current database and loads the backup snapshot cleanly with identical IDs.
                    </p>
                  </label>

                  <label className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                    restoreMode === "merge"
                      ? "border-brand-primary bg-white ring-1 ring-brand-primary"
                      : "border-border-neutral bg-white hover:border-gray-300"
                  }`}>
                    <div className="flex items-center gap-2 font-bold text-text-primary">
                      <input
                        type="radio"
                        name="restoreMode"
                        value="merge"
                        checked={restoreMode === "merge"}
                        onChange={() => setRestoreMode("merge")}
                        className="text-brand-primary"
                      />
                      <span>Safe Upsert / Merge</span>
                    </div>
                    <p className="text-[11px] text-text-secondary mt-1 pl-5">
                      Updates records matching backup IDs and inserts missing ones without deleting unrelated data.
                    </p>
                  </label>
                </div>

                {/* Explicit User Confirmation Checkbox */}
                <div className="pt-2 border-t border-amber-200 flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    id="confirmRestore"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                    className="mt-0.5 rounded text-brand-primary focus:ring-brand-primary"
                  />
                  <label htmlFor="confirmRestore" className="text-xs text-amber-900 leading-snug cursor-pointer select-none">
                    <strong>I confirm workspace restoration.</strong> I understand this will update database records. (You can download a safety backup first).
                  </label>
                </div>

                {/* Action Buttons */}
                <div className="pt-2 flex items-center justify-between">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleExport("json")}
                    className="text-xs"
                  >
                    <Download className="w-3.5 h-3.5 mr-1" />
                    <span>Download Safety Backup First</span>
                  </Button>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setValidationResult(null);
                        setSelectedFile(null);
                        setConfirmed(false);
                      }}
                    >
                      Cancel
                    </Button>

                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!confirmed || restoring}
                      onClick={handleRestore}
                      className="gap-1.5 bg-rose-600 hover:bg-rose-700 text-white"
                    >
                      {restoring ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>Restore Workspace Records</span>
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
