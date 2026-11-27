import React from "react";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export default function SalesOrdersPage() {
  return (
    <PlaceholderPage
      title="Sales Orders"
      category="Sales & Invoices"
      description="Manage confirmed purchase orders from clients prior to packaging and dispatch."
      primaryActionLabel="Create Sales Order"
      roadmapPhase="Phase 4: Invoicing & Quotations Engine"
    />
  );
}
