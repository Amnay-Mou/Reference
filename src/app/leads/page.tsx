import React from "react";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export default function LeadsPage() {
  return (
    <PlaceholderPage
      title="All Leads"
      category="Sales CRM & Leads"
      description="Centralized directory of prospective business opportunities and qualification stages."
      primaryActionLabel="Add Lead"
      tableHeaders={["Lead Name", "Organization", "Deal Value", "Stage", "Assigned Owner", "Created Date"]}
      roadmapPhase="Phase 6: Advanced Automations & CRM"
      isGated={true}
    />
  );
}
