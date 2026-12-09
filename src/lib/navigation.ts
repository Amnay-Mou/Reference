export interface NavSubItem {
  name: string;
  href: string;
  badge?: string;
  isGated?: boolean;
}

export interface NavGroup {
  id: string;
  name: string;
  href?: string;
  iconName: string;
  isCollapsible?: boolean;
  defaultExpanded?: boolean;
  badge?: string;
  isGated?: boolean;
  items?: NavSubItem[];
}

export const navigationConfig: NavGroup[] = [
  {
    id: "dashboard",
    name: "Dashboard",
    href: "/",
    iconName: "LayoutDashboard",
  },
  {
    id: "contacts",
    name: "Contacts",
    href: "/contacts",
    iconName: "Users",
  },
  {
    id: "sales",
    name: "Sales & Invoices",
    iconName: "ReceiptText",
    isCollapsible: true,
    defaultExpanded: true,
    items: [
      { name: "Clients & Prospects", href: "/clients" },
      { name: "Quotation & Estimates", href: "/quotations" },
      { name: "Proforma Invoices", href: "/proforma-invoices" },
      { name: "Invoices", href: "/invoices" },
      { name: "Recurring Invoices", href: "/invoices/recurring" },
      { name: "Payment Receipts", href: "/payment-receipts" },
      { name: "Sales Orders", href: "/sales-orders" },
      { name: "Delivery Challans", href: "/delivery-challans" },
      { name: "Credit Notes", href: "/credit-notes" },
    ],
  },
  {
    id: "purchases",
    name: "Purchases & Expenses",
    iconName: "CreditCard",
    isCollapsible: true,
    defaultExpanded: false,
    items: [
      { name: "Vendor Leads", href: "/vendor-leads" },
      { name: "Vendors & Suppliers", href: "/vendors" },
      { name: "Purchases & Expenses", href: "/expenditures" },
      { name: "Payout Receipts", href: "/payout-receipts" },
      { name: "Purchase Orders", href: "/purchase-orders" },
      { name: "Debit Notes", href: "/debit-notes" },
    ],
  },
  {
    id: "accounting",
    name: "Accounting",
    iconName: "BookOpen",
    isCollapsible: true,
    defaultExpanded: false,
    items: [
      { name: "Financial Dashboard", href: "/accounting" },
      { name: "Profit & Loss", href: "/reports/pl" },
      { name: "Accounts Receivable", href: "/reports/receivables" },
      { name: "Accounts Payable", href: "/reports/payables" },
      { name: "Cash Flow", href: "/reports/cashflow" },
      { name: "Transaction Ledger", href: "/accounts/ledgers" },
      { name: "Account Groups", href: "/accounts/account-groups", isGated: true },
      { name: "Voucher Books", href: "/accounts/voucher", isGated: true },
      { name: "Balance Sheet", href: "/reports/balancesheet", isGated: true },
      { name: "Trial Balance", href: "/reports/trialbalance", isGated: true },
    ],
  },
  {
    id: "crm",
    name: "Sales CRM & Leads",
    iconName: "Target",
    isCollapsible: true,
    defaultExpanded: false,
    isGated: true,
    badge: "Trial",
    items: [
      { name: "All Pipelines", href: "/leads/pipelines", isGated: true },
      { name: "Lead Forms", href: "/leads/forms", isGated: true },
      { name: "All Leads", href: "/leads", isGated: true },
    ],
  },
  {
    id: "inventory",
    name: "Products & Inventory",
    iconName: "Package",
    isCollapsible: true,
    defaultExpanded: false,
    items: [
      { name: "All Items", href: "/inventory" },
      { name: "Warehouses", href: "/inventory/warehouses" },
    ],
  },
  {
    id: "settings",
    name: "Business Settings",
    iconName: "Settings",
    isCollapsible: true,
    defaultExpanded: false,
    items: [
      { name: "General Settings", href: "/settings" },
      { name: "Company Profile", href: "/profile" },
    ],
  },
];
