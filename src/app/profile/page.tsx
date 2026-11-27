import React from "react";
import Link from "next/link";
import { Building2 } from "lucide-react";
import { BusinessProfileForm } from "@/components/business/BusinessProfileForm";

export default function ProfilePage() {
  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 text-xs text-text-secondary mb-1">
          <Link href="/" className="hover:text-brand-primary">
            Dashboard
          </Link>
          <span>/</span>
          <span>Business Settings</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-text-primary">
          Company Profile & Branding
        </h1>
        <p className="text-xs text-text-secondary mt-1">
          Configure your registered business details, tax number, currency, and address for customer invoices.
        </p>
      </div>

      <BusinessProfileForm />
    </div>
  );
}
