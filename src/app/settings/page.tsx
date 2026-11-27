"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Settings, Shield, CreditCard, Bell, Key, Users, Landmark, FileText, Building2, Database } from "lucide-react";
import { BusinessProfileForm } from "@/components/business/BusinessProfileForm";
import { BackupRestoreSection } from "@/components/business/BackupRestoreSection";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<"profile" | "payment" | "invoicing" | "team" | "backup">("profile");

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 text-xs text-text-secondary mb-1">
          <Link href="/" className="hover:text-brand-primary">
            Dashboard
          </Link>
          <span>/</span>
          <span>Configuration</span>
        </div>
        <div className="flex items-center gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight text-text-primary">
            Business Settings
          </h1>
          <Badge variant="brand">Local SQLite</Badge>
        </div>
        <p className="text-xs text-text-secondary mt-1">
          Manage workspace preferences, profile details, payment instructions, and document defaults.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-border-neutral overflow-x-auto">
        <button
          onClick={() => setActiveTab("profile")}
          className={`pb-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 ${
            activeTab === "profile"
              ? "border-brand-primary text-brand-primary"
              : "border-transparent text-text-secondary hover:text-text-primary"
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>Company Profile</span>
        </button>

        <button
          onClick={() => setActiveTab("payment")}
          className={`pb-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 ${
            activeTab === "payment"
              ? "border-brand-primary text-brand-primary"
              : "border-transparent text-text-secondary hover:text-text-primary"
          }`}
        >
          <Landmark className="w-3.5 h-3.5" />
          <span>Bank & Payment Details</span>
        </button>

        <button
          onClick={() => setActiveTab("invoicing")}
          className={`pb-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 ${
            activeTab === "invoicing"
              ? "border-brand-primary text-brand-primary"
              : "border-transparent text-text-secondary hover:text-text-primary"
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Invoice & Document Defaults</span>
        </button>

        <button
          onClick={() => setActiveTab("team")}
          className={`pb-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 ${
            activeTab === "team"
              ? "border-brand-primary text-brand-primary"
              : "border-transparent text-text-secondary hover:text-text-primary"
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Team & Roles</span>
        </button>

        <button
          onClick={() => setActiveTab("backup")}
          className={`pb-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 ${
            activeTab === "backup"
              ? "border-brand-primary text-brand-primary"
              : "border-transparent text-text-secondary hover:text-text-primary"
          }`}
        >
          <Database className="w-3.5 h-3.5" />
          <span>Backup & Restore</span>
        </button>
      </div>

      {activeTab === "profile" && <BusinessProfileForm initialSection="profile" />}

      {activeTab === "payment" && <BusinessProfileForm initialSection="payment" />}

      {activeTab === "invoicing" && <BusinessProfileForm initialSection="invoicing" />}

      {activeTab === "backup" && <BackupRestoreSection />}

      {activeTab === "team" && (
        <Card className="max-w-4xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-text-primary">Workspace Members</h3>
              <p className="text-xs text-text-secondary">
                Users with access to the Amnay all workspace.
              </p>
            </div>
            <Button size="sm">
              <Users className="w-3.5 h-3.5 mr-1" />
              <span>Invite Member</span>
            </Button>
          </div>

          <div className="border border-border-neutral rounded-lg divide-y divide-border-light text-xs">
            <div className="p-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-brand-light text-brand-primary font-bold flex items-center justify-center">
                  A
                </div>
                <div>
                  <span className="font-semibold text-text-primary block">Amnay (You)</span>
                  <span className="text-[11px] text-text-muted">amnay@refrens.local</span>
                </div>
              </div>
              <Badge variant="brand">Owner / Admin</Badge>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
