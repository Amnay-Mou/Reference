import React from "react";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export default function TrialBalancePage() {
  return (
    <PlaceholderPage
      title="Trial Balance Report"
      category="Accounting Reports"
      description="Bookkeeping worksheet in which the balances of all ledgers are compiled into debit and credit columns."
      roadmapPhase="Phase 6: Financial Dashboard & Bookkeeping"
      isGated={true}
    />
  );
}
