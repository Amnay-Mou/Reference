import React from "react";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export default function AccountGroupsPage() {
  return (
    <PlaceholderPage
      title="Account Groups"
      category="Accounting"
      description="Classification groups defining primary and sub-group accounts in the balance sheet and profit/loss."
      primaryActionLabel="Add Group"
      roadmapPhase="Phase 6: Financial Dashboard & Bookkeeping"
      isGated={true}
    />
  );
}
