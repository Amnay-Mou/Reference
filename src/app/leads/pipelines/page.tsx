import React from "react";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export default function PipelinesPage() {
  return (
    <PlaceholderPage
      title="Sales Pipelines & Deals"
      category="Sales CRM & Leads"
      description="Visual Kanban pipeline for managing leads across deal stages from enquiry to closed won."
      primaryActionLabel="Add Deal"
      roadmapPhase="Phase 6: Advanced Automations & CRM"
      isGated={true}
    />
  );
}
