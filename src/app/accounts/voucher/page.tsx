import React from "react";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export default function VoucherBooksPage() {
  return (
    <PlaceholderPage
      title="Voucher Books"
      category="Accounting"
      description="Journal vouchers, payment vouchers, receipt vouchers, and contra entries for double-entry bookkeeping."
      primaryActionLabel="Record Voucher"
      roadmapPhase="Phase 6: Financial Dashboard & Bookkeeping"
      isGated={true}
    />
  );
}
