# Refrens Reconstruction — Prioritized Implementation Roadmap

**Workspace**: `/home/amnay/refrens-reconstruction`  
**Target Design Reference**: `https://www.refrens.com/app/amnay-all`  
**Architecture**: Independent, modern full-stack web application (TypeScript / Next.js / Tailwind CSS / SQLite or Prisma).

---

## 1. Technical Architecture & Stack Recommendation

```
+------------------------------------------------------------------+
|                     Refrens Reconstruction UI                    |
|   (Next.js App Router, React 19, TypeScript, Tailwind CSS)      |
|  - Refrens Design System (Inter font, #7D3BDF Brand Purple)      |
|  - Lucide Icons, Radix UI Primitives, Headless UI Drawers        |
+------------------------------------------------------------------+
                                  |
                                  v
+------------------------------------------------------------------+
|                     State & Calculation Layer                    |
|  - Real-time Invoice & Tax Calculation Engine (CGST/SGST/VAT)    |
|  - Currency Formatting & Rounding (Multi-currency MAD/USD/EUR)   |
|  - PDF Generation Service (@react-pdf/renderer or html2canvas)   |
+------------------------------------------------------------------+
                                  |
                                  v
+------------------------------------------------------------------+
|                      Persistence & API Engine                    |
|  - Local SQLite Database with Prisma ORM / File Storage          |
|  - REST / Server Actions for Invoices, Clients, Expenses         |
|  - Seed Data & JSON Export/Import for Portability                |
+------------------------------------------------------------------+
```

---

## 2. Implementation Phases & Prioritized Milestones

```mermaid
flowchart TD
    P1[Phase 1: Discovery & Architecture] --> P2[Phase 2: App Shell & Design System]
    P2 --> P3[Phase 3: Contacts CRM - Clients & Vendors]
    P3 --> P4[Phase 4: Invoicing & Quotations Engine]
    P4 --> P5[Phase 5: Purchases & Expenses Management]
    P5 --> P6[Phase 6: Financial Dashboard & Payment Tracking]
    P6 --> P7[Phase 7: Offline/Local Data, PDF & Testing]
```

---

### Phase 1 — Discovery & Reverse Engineering (Complete)
- [x] Inspect accessible navigation, submenus, dashboards, forms, and workflows via REA and Playwright CDP.
- [x] Record design tokens: brand purple `#7D3BDF`, header `#6932BB`, Inter font, border radii (`8px`), button variants.
- [x] Document data structures: Invoice line items, taxes, discounts, client drawer fields, expense categories.
- [x] Establish safety boundary: Read-only observation, zero mutation of live data, zero credential extraction.
- [x] Produce comprehensive `DISCOVERY.md` and prioritized `ROADMAP.md`.

---

### Phase 2 — App Shell & Refrens Design System (Complete)
**Goal**: Create a pixel-accurate app frame matching the Refrens workspace.

- **Tasks**:
  1. [x] **Step 2.1: Next.js Layout Shell & Refrens Theme Tokens**:
     - Initialized Next.js project with TypeScript, Tailwind CSS, and essential libraries.
     - Implemented global typography (`Inter`), CSS variables, color tokens (`#7D3BDF` Brand Purple, `#6932BB` Topbar, `#E6007B` Accent), and utility classes (`tailwind.config.ts`, `globals.css`).
  2. [x] **Step 2.2: Refrens Left Sidebar Navigation**:
     - Built responsive sidebar (`Sidebar.tsx`, `navigation.ts`) with workspace header ("Amnay all", Basic Plan badge, business avatar).
     - Accordion menus (Dashboard, Contacts, Sales & Invoices, Purchases & Expenses, Accounting, CRM & Leads, Products & Inventory, Settings).
     - Active route highlighting (`bg-brand-light text-brand-primary`) and dynamic badge pills (`PRO`, `New`).
     - Bottom utility actions ("Invite Team Members", "Help & Support") and mobile collapse overlay.
  3. [x] **Step 2.3: Topbar & Global Search Header**:
     - Built sticky purple top navigation header (`TopNav.tsx`, `bg-brand-topbar`).
     - Global search button with keyboard modal trigger (`Ctrl + K`).
     - Notifications bell with unread badge counter (`10`).
     - Onboarding progress indicator (`0/5 Set up your business`) and account manager pill (`Meet Vivek`).
     - Workspace user profile dropdown with business name, plan tier, and account settings.
  4. [x] **Step 2.4: Core UI Atoms & Molecules**:
     - Button components (`Button.tsx`) with primary purple, secondary outline, ghost, accent, link variants, and pill option.
     - Status Badges (`Badge.tsx`) with default, brand, trial, success, warning, neutral, info, danger variants.
     - Card component (`Card.tsx`) with refined borders, shadows, and padding.
     - Standardized data table and slide-over drawer patterns uniformly implemented across all domain pages using Tailwind primitives (note: generic standalone `Table.tsx` / `Drawer.tsx` components were not extracted into isolated UI library wrappers).

---

### Phase 3 — Contacts CRM: Clients & Vendors (Complete)
**Goal**: Implement comprehensive client and supplier management.

- **Tasks**:
  1. [x] **Step 3.1: Contacts Navigation & Sub-routing**:
     - Integrated contacts sub-routing into sidebar navigation (`/clients` and `/vendors`).
     - Standardized breadcrumb and header layout matching Refrens specifications.
  2. [x] **Step 3.2: Client Directory & Creation Flow**:
     - Database schema & REST API for clients (`prisma/schema.prisma`, `GET/POST/PUT/DELETE /api/clients`).
     - Clients Directory View (`/clients`) with live search, status filter (`Active`/`Inactive`), sorting, and multi-selection.
     - Full RFC 4180 CSV export action (`refrens_clients.csv`).
     - "Add / Edit Client" slide-over drawer: Basic Info (organization name, contact person), Contact Details (email, phone), Billing & Shipping Address (address, city, country defaulting to Morocco), Tax IDs (ICE / Tax ID), Client Currency (defaulting to business currency MAD), and notes.
     - Strict server-side validation: required name, email regex formatting, and multi-tenant business isolation.
     - Relational aggregation displaying linked invoices and quotations counts per client.
  3. [x] **Step 3.3: Vendor Directory & Creation Flow**:
     - Database schema & REST API for vendors (`prisma/schema.prisma`, `GET/POST/PUT/DELETE /api/vendors`).
     - Vendors Directory View (`/vendors`) with keyword search, status filtering, category filtering, and sorting.
     - Full RFC 4180 CSV export action (`refrens_vendors.csv`).
     - "Add / Edit Vendor" slide-over drawer: Supplier name, contact person, email, phone, category (`Software & Cloud`, `Supplies`, `Legal & Accounting`, etc.), bank details (RIB / IBAN / Swift), tax ID, and vendor currency.
     - Vendor Detail slide-over profile drawer showing historical expense bills, payment status, and cumulative spending aggregation.
  4. [x] **Step 3.4: Cross-Module Contacts Integration**:
     - Relational linkage of Clients to Invoices, Quotations, Payment Receipts, Sales Returns, Credit Notes, and Customer Refunds.
     - Relational linkage of Vendors to Expenses, Payout Receipts, Purchase Orders, and Goods Receiving Notes (GRNs).
     - Automated cascade and set-null safeguards preserving historical document integrity.

---

### Phase 4 — Invoicing & Quotations Engine (Complete)
**Goal**: Build the flagship dynamic document creator and calculation engine.

- **Tasks**:
  1. [x] Invoices List View (`/invoices`):
     - Data table with document status filters (All, Draft, Sent, Paid, Overdue).
     - Quick action buttons (View, Download PDF, Edit, Duplicate, Delete).
     - Slide-over quick preview drawer and CSV export.
  2. [x] Interactive Invoice Creator (`/invoices/new`):
     - Document metadata header (Auto-generated `Invoice No.`, `PO Number`, `Invoice Date`, `Due Date`).
     - Billed By business selector and company logo upload.
     - Billed To client dropdown with instant "Add New Client" inline drawer.
     - Dynamic Line Items Table:
       - Line item title, description, quantity, unit dropdown, unit price.
       - Configurable tax rates (0%, 5%, 12%, 18%, 20%, custom VAT).
       - Add Row, Remove Row, and decimal-safe real-time calculations.
     - Discount modifiers (flat amount or percentage).
     - Customer notes and terms & conditions.
     - "Save As Draft", "Save & View", "Save & Create New" actions.
  3. [x] Quotations / Estimates (`/quotations` & `/quotations/new`):
     - Quote creation mirroring invoice generator with validity tracking.
     - Quotation numbering (`Q00001`, `Q00002`...).
     - Acceptance lifecycle (Draft, Sent, Accepted, Rejected, Expired, Converted).
     - One-click "Convert to Invoice" atomic transaction without duplicating client records.
     - Slide-over drawer with itemized breakdown and converted invoice links.
  4. [x] PDF Generation & Print Layout:
     - High-fidelity clean vector invoice & quotation PDF rendering matching the Refrens preview template with `#7D3BDF` branding.

---

### Phase 5 — Purchases & Expenses Management (Complete)
**Goal**: Enable expense recording, vendor invoice tracking, payment and payout receipts, and business branding.

- **Tasks**:
  1. [x] Vendors & Suppliers Directory (`/vendors`):
     - Comprehensive vendor management (create, edit, view, search, delete).
     - Track tax IDs (ICE), bank details/RIB, categories, and cumulative spending.
     - Slide-over profile drawer with historical expense bills.
     - CSV export (`refrens_vendors.csv`).
  2. [x] Purchases & Expenses Management (`/expenditures`):
     - Interactive expense tracker with status tabs (`ALL`, `PAID`, `PENDING`), categories, and payment modes.
     - Summary KPI cards: Total Spends, Settled Bills, Pending Balances, Input Tax/VAT.
     - Decimal-safe calculations for base amount + tax rate = total amount.
     - Auto-sequencing `EXP-0000X` references.
     - CSV export (`refrens_expenses.csv`).
  3. [x] "Record Expense" Modal/Drawer & Local Receipt Storage:
     - Multi-field expense recorder with live vendor linkage and quick vendor creation.
     - Local receipt file uploads (`/api/expenses/upload`) stored in `public/uploads/receipts/` supporting images and PDFs.
     - Dynamic receipt serving via `/uploads/[...path]` route for reliable post-startup file access.
     - Slide-over quick preview drawer with receipt download/preview.
  4. [x] Payment Receipts (`/payment-receipts`) & Payout Receipts (`/payout-receipts`):
     - Link customer payments against invoices and track outstanding balances.
     - Link outbound payouts against vendor expenses and track remaining balances.
     - Strict overpayment prevention logic and decimal-safe balance reconciliation.
     - Automatically update document status (e.g. `Draft`/`Sent` $\rightarrow$ `Partially Paid` $\rightarrow$ `Paid`).
     - Auto-generated receipt numbers (`PR-0000X`, `PO-0000X`).
     - Vector PDF generation with Refrens branding for both payment and payout receipts.
     - CSV export for both payment and payout records.
  5. [x] Business Logo Branding & PDF Layout Repair:
     - Fixed interactive logo upload area in `/quotations/new` and `/invoices/new`.
     - Instant image preview and server-side persistence in `public/uploads/logos/`.
     - Displayed business logo in saved quotation and invoice Quick View / preview drawers.
     - Vector PDF embedding of business logos in invoice and quotation downloads (both server-side and client-side).
     - Fixed header element overlaps: document title, numbering, date, validity/due, and status now flow independently.
     - Resolved line-item column collisions with dedicated column widths and margins.
     - Implemented dynamic multi-line text wrapping for long item descriptions and automated multi-page pagination with repeated headers and numbered footers.

---

### Phase 6 — Products & Inventory Management, Financial Dashboard & Analytics

#### Step 1: Products & Inventory Management (Complete)
- [x] Product Catalog Management (`/inventory`):
  - Comprehensive product catalog supporting Create, Read, Update, Delete (CRUD).
  - Search by name, SKU, or description; category filtering; and status tabs (`ALL`, `IN_STOCK`, `LOW_STOCK`, `OUT_OF_STOCK`).
  - Fields tracked: Name, SKU (unique per business), Category, Unit, Selling Price, Purchase Cost, Tax Rate, Stock Quantity, Reorder Threshold, and Status.
  - Multi-select row selection and CSV export (`refrens_inventory_*.csv`).
- [x] Stock Movements & Transaction Ledger:
  - Atomic stock movement transactions (`IN`, `OUT`, `ADJUSTMENT`) with reason and reference tags.
  - Strict negative-stock prevention (rejects `OUT` operations exceeding on-hand quantity with HTTP 400).
  - Chronological stock movement audit drawer with previous balance, delta, resulting balance, and timestamp.
  - Real-time stock projection preview during stock adjustments.
- [x] Summary KPI Metrics & Indicators:
  - Real-time calculation of Total Products, Total On-Hand Stock Units, Total Inventory Valuation (at cost), and Low/Out-of-Stock counts.
  - Visual badges indicating In Stock, Low Stock, and Out of Stock.
- [x] Invoice & Quotation Line Item Integration:
  - Interactive catalog quick-picker dropdown on invoice (`/invoices/new`) and quotation (`/quotations/new`) line item rows.
  - "+ Add from Catalog" action button to append catalog items directly to tables.
  - Prepopulates description, unit, rate, and tax rate from catalog while preserving custom edits, freeform lines, and accounting calculations.

#### Step 2: Financial Dashboard, Accounting & Reports (Complete)
- [x] Accounting & Financial Dashboard (`/accounting`):
  - 8 real-time KPI cards: Invoiced Revenue (Accrual), Cash Received (Cash Basis), Accounts Receivable (AR), Operating Profit (Accrual), Recorded Expenses (Accrual), Cash Disbursed (Cash Basis), Accounts Payable (AP), Net Cash Flow (Cash Basis).
  - Quick navigation hub linking to all reports: Profit & Loss, Accounts Receivable, Accounts Payable, Cash Flow, and Transaction Ledger.
  - Educational guide alert distinguishing accrual-basis invoicing from cash-basis payment collections.
  - Accounts Receivable Aging distribution bars (Current, 1-30, 31-60, 61-90, 90+ days).
  - Categorized vendor operating expenses distribution breakdown.
  - Recent Financial Activity stream with direct document links.
  - Summary CSV export (`Accounting_Summary_*.csv`).
- [x] Date-Filtered Profit & Loss Statement (`/reports/pl`):
  - Real-time Profit & Loss statement with date filtering (All, This Month, Last Month, This Quarter, This Year).
  - Live toggle between Accrual Basis (invoiced sales vs recorded bills) and Cash Basis (collected cash vs disbursed payouts).
  - Itemized revenue, discounts allowed, taxes collected, and categorized expense deductions.
  - Net operating profit / loss and operating profit margin percentages.
  - Vector PDF report generation with Refrens branding (`Profit_and_Loss_*.pdf`).
  - Structured CSV export (`Profit_and_Loss_*.csv`).
- [x] Accounts Receivable & Aging Report (`/reports/receivables`):
  - Full receivables tracker linking client invoices and customer payment receipts.
  - Overdue balance calculation, current (not due) tracking, and 5-tier aging buckets (`current`, `1-30`, `31-60`, `61-90`, `90+` days).
  - Accurate handling of partial payments preventing double-counting or overstated receivables.
  - Search by client name or invoice number, status filter (`OVERDUE`, `CURRENT`, `PARTIALLY_PAID`, `SENT`, `PAID`), and date filtering.
  - Vector PDF generation (`Accounts_Receivable_*.pdf`) and CSV export.
- [x] Accounts Payable Report (`/reports/payables`):
  - Comprehensive liabilities tracker linking logged vendor bills and payout settlement vouchers.
  - Summary KPIs: Total Outstanding Payables, Settled Vendor Bills, Pending Bills count, Total Bills Logged.
  - Category tags, date filtering, status filters (`PENDING`, `PAID`), and keyword search.
  - Vector PDF generation (`Accounts_Payable_*.pdf`) and CSV export.
- [x] Cash Flow Statement (`/reports/cashflow`):
  - Pure cash-basis statement derived exclusively from actual payment receipts (inflows) and payout receipts (outflows).
  - Inflows and outflows categorized and aggregated by payment method (Bank Transfer, Cash, Card, etc.).
  - Chronological cash movements table with receipt references, contacts, and directional indicators.
  - Vector PDF generation (`Cash_Flow_Statement_*.pdf`) and CSV export.
- [x] General Transaction Ledger (`/accounts/ledgers`):
  - Unified chronological audit ledger aggregating Invoices, Payment Receipts, Expenses, and Payout Receipts.
  - Debits and credits totals with net ledger balance calculation.
  - Document type filter (`INVOICE`, `PAYMENT_RECEIPT`, `EXPENSE`, `PAYOUT_RECEIPT`), date presets, and search.
  - Clickable document links navigating directly to underlying source transactions.
  - Vector PDF generation (`Transaction_Ledger_*.pdf`) and CSV export.
- [x] Navigation Integration & Design System:
  - Updated sidebar navigation (`src/lib/navigation.ts`) with ungated active links to Financial Dashboard, P&L, AR, AP, Cash Flow, and Ledger.
  - Reusable vector PDF generator service (`src/lib/financial-pdf.ts`) supporting all 5 financial statement formats.
  - Browser CSV export engine (`src/lib/csv-export.ts`) with quote/character escaping.

---

### Phase 7 — Data Portability, Settings & Quality Assurance (Complete)
**Goal**: Deliver a polished, self-contained standalone application.

#### Step 1: Business Settings & Profile (Complete)
- [x] Business Identity & Branding (`/settings` & `/profile`):
  - Company Name, Tax Identification Number (ICE/VAT/GSTIN), Official Email & Phone, Physical Registered Address, City, Country.
  - Interactive Logo Upload (`/api/business/logo`) supporting PNG/JPEG/WEBP/SVG up to 5MB with live preview and removal.
  - Dynamic branding in Sidebar navigation reflecting business name, plan, and company logo/avatar.
- [x] International Currency & Tax Label Customization:
  - Base accounting currency selection (MAD, USD, EUR, GBP, CAD, AUD, INR, AED, SAR, CHF, JPY, and custom currency codes).
  - Configurable international tax header label (e.g. `VAT`, `TVA`, `GST`, `Sales Tax`, or custom label).
- [x] Bank Details & Payment Settlement Instructions:
  - Structured bank wire instructions (Bank name, Account Number, IBAN/RIB, SWIFT/BIC).
  - Embedded into invoice and quotation PDF rendering (`src/lib/pdf-generator.ts`) under "BANK / PAYMENT INSTRUCTIONS".
- [x] Document Numbering & Terms Preferences:
  - Default invoice prefix (e.g. `INV-` or `A`) integrated into automatic numbering generator.
  - Default quotation prefix (e.g. `EST-` or `Q`) integrated into quotation generator.
  - Default payment credit period (e.g. 15, 30 days) automatically calculating due dates on new invoices.
  - Default customer notes and terms & conditions pre-populated on new invoices and quotations.
- [x] Persistence & Validation:
  - Server-side input validation on `PUT /api/business` (email regex, currency code lengths, non-empty business name).
  - Schema extension with Prisma and SQLite persistence (`prisma/schema.prisma`).
  - Backward compatibility preserving historical document amounts, tax calculations, and discount rules.

#### Step 2: Data Import/Export (Complete)
- [x] Full JSON Workspace Backup Engine:
  - Versioned backup format (`v1.0.0`) capturing all business settings, clients, vendors, products, stock movements, invoices, line items, quotations, expenses, payments, payouts, and foreign key relationships.
  - SHA-256 manifest checksum for structural verification (`/api/backup/export?type=json`).
- [x] Portable ZIP Export with Manifest & Media Files:
  - Packages `workspace-data.json`, `manifest.json`, company logo, and expense receipt attachments (`/api/backup/export?type=zip`).
  - File integrity verification and strict path traversal protection preventing directory escapes.
- [x] Global RFC 4180 CSV Module Exports:
  - Dedicated CSV export engine for 9 distinct modules (`/api/backup/export/csv?module=...`): Invoices, Invoice Items, Quotations, Expenses, Clients CRM, Vendors CRM, Products & Inventory, Payment Receipts, and Payout Receipts.
- [x] Pre-Flight Preview & Validation Engine:
  - Non-mutating read-only analysis endpoint (`/api/backup/validate`) supporting `.json` and `.zip` uploads.
  - Side-by-side affected records comparison showing current vs backup counts and net change.
  - Rejection of corrupted JSON, broken foreign key references, and path traversal attempts.
- [x] Safe Transactional Workspace Restore:
  - Atomic Prisma transaction execution with reverse-dependency deletion and ordered insertion (`/api/backup/restore`).
  - Strict user confirmation safety gate requiring explicit opt-in before any database write.
  - Isolated test database verification (`/tmp/refrens-test-restore-isolate.db`) proving zero mutation to active `dev.db`.
- [x] Settings Integration:
  - Dedicated "Backup & Restore" tab in `/settings` (`src/components/business/BackupRestoreSection.tsx`) with download actions, CSV quick-export grid, drag-and-drop file inspector, preview comparison table, and confirmation modal.

#### Step 3: Integration & Quality Assurance (Complete)
- [x] Catalog Product Relationship Persistence (`productId`):
  - Fixed line item submission payload and form initialization in Invoice Editor (`src/app/invoices/new/page.tsx`) to pass catalog `productId`.
  - Fixed Quotation Editor (`src/app/quotations/new/page.tsx`) to retain and submit `productId`.
  - Fixed Invoice Duplication (`PATCH /api/invoices`) to preserve catalog `productId`.
  - Fixed Quotation Duplication (`PATCH /api/quotations`) to preserve catalog `productId`.
  - Fixed Quotation-to-Invoice Conversion (`PATCH /api/quotations`) to carry over catalog `productId` into generated invoice line items.
  - Added duplicate conversion protection rejecting subsequent conversion calls if a quotation is already converted.
  - Preserved manually entered custom line items with `productId: null`.
  - Historical records preserved untouched without heuristic relinking.
- [x] Cross-Module Integration Verification:
  - Product selection → Invoice/Quotation → Saved items with product SKU relation → Vector PDF generation.
  - Payment Receipts → Invoice outstanding balance calculation → Transactional status updates ("Partially Paid" / "Paid").
  - Payout Receipts → Supplier Expense reconciliation → Accounts Payable integration.
  - Workspace Backup JSON/ZIP export & restore: verified catalog product relations and `productId` links are fully preserved.
  - Multi-currency preservation: historical document currencies (e.g., EUR, USD) remain strictly preserved regardless of base business currency changes.
- [x] Automated Integration & Regression Suite (`test_phase7_step3.ts`):
  - 10 automated test suites executed against isolated temporary SQLite databases.
  - Zero-mutation verification ensuring 100% data integrity on active `dev.db`.

#### Step 4: Financial Calculations & Accounting Audit (Complete)
- [x] Decimal-Safe Line Item & Document Calculations:
  - Preserved standard calculation order: line base (`round2(qty * rate)`) -> line discount (`round2(rawBase * discount / 100)`) -> line net amount -> line tax (`round2(netAmount * taxRate / 100)`) -> document subtotal -> document discount (`PERCENT` or `FLAT`) -> grand total (`subtotal - discountTotal + taxTotal`).
  - Audited mixed tax rates (0%, 10%, 14%, 20%), fractional quantities (e.g. 2.375 units @ $149.99), line discounts, and document-level discounts.
  - Documented calculation order: Line discount reduces taxable base; document discount applies to subtotal post-line-discount.
- [x] Overpayment & Duplicate Payment Protection:
  - Enforced unique sequence guard for `PaymentReceipt.receiptNumber` and `PayoutReceipt.receiptNumber` on creation and updates (`src/app/api/payment-receipts/route.ts`, `src/app/api/payout-receipts/route.ts`).
  - Enforced transactional overpayment rejection: payments exceeding invoice `balanceDue` or payouts exceeding expense `balanceDue` are rejected with HTTP 400.
  - Added strict check preventing additional payments against already fully paid invoices (`status: "Paid"` or `balanceDue <= 0`) and settled supplier bills.
  - Added currency mismatch guard rejecting payments in a different currency than the linked invoice/expense without explicit exchange rates.
- [x] Strict Multi-Currency Financial Reporting Isolation:
  - Fixed cross-currency summing bug in `/api/reports`: financial reports now query available currencies across the workspace and isolate calculations strictly by `activeCurrency` (query parameter `?currency=...` defaulting to `business.currency`).
  - Multi-currency portfolio summary: added `availableCurrencies` and `multiCurrencySummary` to all report responses (P&L, AR, AP, Cash Flow, Ledger, and Accounting Dashboard), providing non-blended side-by-side totals.
  - Updated report frontends (`/accounting`, `/reports/pl`, `/reports/receivables`, `/reports/payables`, `/reports/cashflow`, `/accounts/ledgers`) with live currency selector and portfolio view.
- [x] Financial Statements & Ledger Integrity:
  - Accrual vs Cash P&L: Accrual tracks sales/expenses upon issuance; Cash tracks collected receipts and disbursed payouts.
  - Accounts Receivable & 5-Tier Aging: `Current`, `1-30`, `31-60`, `61-90`, `90+` days overdue buckets independently verified to sum exactly to `totalReceivables`.
  - Accounts Payable: outstanding liabilities and settled vendor expenses independently audited.
  - Cash Flow Statement: cash movements chronologically indexed with payment method groupings.
  - Transaction Ledger: debits (invoices, payments) and credits (expenses, payouts) with net balance calculation.
- [x] Portable Vector PDFs & CSV Exports:
  - Vector PDF generator (`src/lib/financial-pdf.ts`) verified for P&L, AR, AP, Cash Flow, and Ledger with active currency and business metadata.
  - Backup export & restore verified: financial amounts maintain exact decimal precision (`|diff| < 0.0001`).
- [x] Automated Audit & Zero-Mutation Verification (`test_phase7_step4.ts`):
  - 25 automated tests executed against isolated temporary SQLite databases.
  - 100% Zero-mutation verification ensuring complete data integrity on active `prisma/dev.db`.

#### Step 5: Final Bug Fixes, Regression Testing & Optimization (Complete)
- [x] Multi-Currency Document Creation & Currency Selection:
  - Added dedicated currency dropdowns in Invoice Metadata Box (`src/app/invoices/new/page.tsx`) and Quotation Metadata Box (`src/app/quotations/new/page.tsx`), defaulting to the business base currency while supporting standard and custom international currencies (MAD, USD, EUR, GBP, CAD, AUD, INR, AED, SAR, CHF, JPY).
  - Preserved historical invoice and quotation currencies without automatic conversion or data alteration.
- [x] Unlinked Payment & Payout Currency Synchronization:
  - Added explicit currency selector for unlinked customer advance payments (`src/app/payment-receipts/page.tsx`) and unlinked general supplier payouts (`src/app/payout-receipts/page.tsx`).
  - When linked to an invoice or expense, currency is automatically locked to that document's currency with a visual indicator, preventing accidental currency mismatches while maintaining backend validation.
- [x] Cross-Module Data Integrity & Historical Preservation:
  - Preserved historical line items with `productId: null`; no heuristic or automatic relinking applied.
  - Retained negative-stock prevention with atomic transactions while keeping automatic inventory deductions deferred.
  - Preserved decimal precision across multi-tax calculation rules (`round2`).
- [x] Security Controls & Documentation of Deferred Features:
  - Documented production security posture: current application operates in a trusted standalone local/single-tenant environment. Multi-tenant RBAC and session authentication are deferred to subsequent production deployment phases.
- [x] Comprehensive Automated Regression Suite (`test_phase7_step5.ts`):
  - 14 automated tests covering multi-currency document creation, advance payment and payout receipt currency handling, overpayment guards, inventory constraints, financial isolation, and backup verification executed on isolated SQLite clones.
  - 100% Zero-mutation verification on active database `prisma/dev.db` (all 90 live records across 12 tables remained strictly unchanged).
  - Clean Next.js production build (`npm run build`) succeeded across all 57 routes.

---

### Phase 8 — Advanced Inventory, Stock Automation & Sales Fulfillment (Complete)
**Goal**: Connect product catalog inventory directly with the sales lifecycle through controlled, atomic, and idempotent fulfillment.

#### Step 1: Inventory Fulfillment Lifecycle & Stock Automation (Complete)
- [x] Controlled Explicit Stock Deduction Workflow:
  - Independent fulfillment state decoupled from invoice draft/payment lifecycle.
  - Draft invoices, invoice viewing, and duplication never deduct stock.
  - Dedicated "Confirm Fulfillment & Dispatch" trigger with pre-flight stock availability verification.
  - Insufficient stock validation rejecting deduction atomically across all items without partial movements.
  - Service / custom invoice items (`productId: null`) ignored during deduction.
- [x] Idempotent & Atomic Transaction Execution:
  - Atomic Prisma transactions deducting product `stockQuantity` and appending audit-compliant `StockMovement` records (`type: "OUT"`).
  - Duplicate dispatch protection preventing double stock deduction on repeated requests.
  - Decimal quantity support with fractional units (e.g. 2.5 kg).
  - Historical invoices preserved as unfulfilled without retroactive stock movements.
- [x] Edits, Cancellations & Reversal Workflows:
  - Guarding fulfilled invoices against silent line item or quantity edits in `PUT /api/invoices`.
  - Guarding fulfilled invoices against deletion in `DELETE /api/invoices`.
  - Compensating reversal movements (`type: "IN"`, `reference: "REV-..."`) restoring stock exactly once without deleting historical audit logs.
- [x] UI/UX Integration:
  - Fulfillment status badge in Invoice list and Quick View drawer (`UNFULFILLED`, `FULFILLED`, `REVERSED`).
  - Pre-flight stock check panel showing available stock vs requested quantity.
  - "Fulfill & Dispatch" and "Reverse Fulfillment" actions with confirmation modals.
  - Cross-module link from Stock Movement history in `/inventory` directly referencing fulfilled invoices.
- [x] Unit-Aware Quantity Validation & Spinner Increment Fix:
  - Count-based unit classification (`Pcs`, `Units`, `Items`, `Box`, `Set`, `Nos`, `Pack`) enforcing integer increments (`step="1"`, `min="1"`) on UI number inputs to prevent accidental micro-decimals (`1.01`, `5.01`).
  - Strict validation (`validateQuantityForUnit`) across Invoice & Quotation form editors, API boundaries (`/api/invoices`, `/api/quotations`, `/api/products/stock`), and inventory fulfillment engine (`fulfillInvoice`).
  - Preserved fractional quantity capabilities for measurement-based units (`Kg`, `Liters`, `Meters`, `Hours`).
  - Inline error feedback ("Whole number only" / "Must be > 0") and submission blocking for invalid inputs.
  - Zero modification or rounding of historical records; active `prisma/dev.db` verified completely untouched.
- [x] Automated Verification:
  - Comprehensive test suite `test_phase8_step1.ts` (32/32 tests passed) running on isolated temporary database copies.
  - Unit-aware quantity validation test suite `test_quantity_validation.ts` (31/31 tests passed).
  - Regression suite `test_phase7_step5.ts` (14/14 tests passed).
  - 100% Zero-mutation verification on active database `prisma/dev.db`.
  - Clean Next.js production build (`npm run build`) succeeded across all 58 routes.

#### Step 2: Sales Returns, Credit Notes & Customer Refunds (Complete)
- [x] Sales Return Management:
  - Linked returns to original invoices with full and partial item selection.
  - Tracking of original quantity, previously returned quantity, and remaining returnable ceiling.
  - Strict prevention of cumulative returns exceeding original invoice quantities.
  - Unit-aware validation enforcing whole numbers for count units (`Pcs`, `Units`, etc.) and decimal precision for measurement units (`Kg`, `Hours`).
  - Unit-aware Sales Return & Credit Note quantity input fix:
    - Fixed spinner attributes in `/credit-notes` modal: dynamic `min={isCountUnit ? "1" : "0.0001"}` and `step={isCountUnit ? "1" : "any"}` to prevent fractional step increments (e.g. `1.0001` or `1.01`) on count-based products (`Pcs`, `Units`, `Items`, `Box`, `Set`).
    - Clear inline validation messages ("Whole number only", "Max: X", "Must be > 0") displayed beneath quantity inputs.
    - Client-side form pre-submission guard and disabled button states blocking submissions containing invalid or exceeding quantities.
    - Preserved valid decimal entry and precision for measurement-based units (`Kg`, `Meters`, `Hours`, `Liters`).
    - Full partial-return quantity accuracy, remaining-returnable ceiling enforcement, and atomic physical restocking maintained.
  - Draft and Confirmed lifecycle states preventing duplicate confirmations.
- [x] Controlled Physical Stock Restocking:
  - Automatic restocking only for resaleable items marked `RESTOCK` on fulfilled invoices.
  - Damaged goods explicitly discarded without increasing stock.
  - Unfulfilled and reversed invoices handled safely without manufacturing false physical inventory movements.
  - Idempotent and atomic transactions generating audit-compliant `StockMovement` records (`RET-SR-XXXXX`).
  - Active Fulfillment Cycle & Reversal Inventory Restoration Limits:
    - Fulfillment reversal strictly prevents restoring quantities already returned and restocked via Confirmed Sales Returns.
    - Supports partial reversals that restore only the net unreturned balance (`dispatchedQty - alreadyRestockedQty`).
    - Multi-fulfillment cycle isolation (`Fulfill -> Reverse -> Fulfill`): only active cycle movements are reversible, preventing cross-cycle double restoration.
    - Full return locks reversal (`canReverse: false`) with descriptive feedback explaining all items were already returned.
- [x] Credit Notes Workflow & Financial Documents:
  - Auto-generated sequential credit note numbering (`CN-00001`).
  - Full and partial crediting preserving original invoice line prices, tax rates, and discounts.
  - Enforced cumulative credit ceilings preventing credits exceeding remaining invoice balances.
  - Safe voiding safeguards preventing voiding credit notes with active cash refunds.
  - Professional PDF generation (`generateCreditNotePDF` and `GET /api/credit-notes/pdf`).
  - Credit Note PDF layout corrections:
    - Display original invoice number as document reference (`Original Invoice: A00030`), eliminating `PO Number: Ref Invoice` labeling.
    - Valid date formatting avoiding `Invalid Date` or mapping invoice strings to date fields.
    - Suppressed unnecessary bank/payment instructions on Credit Notes (`showPaymentInstructions: false`).
    - Clean structured wrapping for customer details (Attn / Email / Phone, Address, Tax ID) in the "CREDITED TO" section.
    - Preserved invoice and quotation PDF rendering and behavior without regression.
- [x] Customer Cash Refunds:
  - Auto-generated sequential refund numbering (`RF-00001`).
  - Strict cash overpayment validation ensuring refunds are backed by actual customer cash payments rather than unpaid balance reductions.
  - Full and partial refunds with cumulative balance tracking and over-refund prevention.
  - Atomic transactions updating credit note `refundedAmount` without altering historical payment receipts.
- [x] Accounting & Financial Reports Integration:
  - P&L revenue adjusts for issued credit notes in active currency without cross-currency contamination.
  - Accounts Receivable (AR) reflects net balance due considering invoice credits.
  - Cash Flow reports customer cash refunds as explicit outflows:
    - Gross Cash Inflows report customer payment receipts (+USD 40,000 for PR-00079 & PR-00080).
    - Gross Cash Outflows report supplier payouts and customer refunds (-USD 27,770 for PO-00003 USD 7,770 + Refunds USD 20,000).
    - Net Cash Movement reflects true cash change (USD 12,230).
    - Outflows by payment method accurately aggregates both vendor payouts and customer refunds.
    - Cash Movements chronological table and Cash Flow PDF display refunds (RF-00001, RF-00002) as explicit negative outflows with links to `/credit-notes`.
    - P&L and Multi-Currency summary retain strict per-currency isolation, confirming EXP-00023 (MAD 7,350) and PO-00003 (USD 7,770) remain separate transactions across MAD and USD.
- [x] UI/UX Workspace Management:
  - Dedicated `/credit-notes` workspace hub with tabs for Credit Notes, Sales Returns, and Customer Refunds.
  - Modals for issuing credit notes, recording sales returns, and recording cash refunds.
  - Real-time remaining creditable and refundable indicators.
  - Read-Only Quick View Previews (Credit Notes, Sales Returns & Customer Refunds):
    - Added responsive slide-over drawers across all three sections matching the Invoice Quick View visual style.
    - Credit Note Quick View displays credit note number, issue date, status badge, business information, customer details, original invoice reference with navigation link, credited line items (product, description, quantity, rate, tax rate, and amount), subtotal, tax total, discount total, total credited amount (Accounts Receivable reduction), actually refunded cash, remaining refundable balance, linked Sales Return reference, reason, notes, a related Customer Refunds table with active status badges, and footer actions (Record Refund, Void Credit Note, Download PDF, and Close).
    - Credit Note table rows include a dedicated View/Eye action button alongside Download PDF, and clickable Credit Note numbers (e.g. `CN-00004`) to trigger the Quick View drawer.
    - Sales Return Preview displays return number, date, status, original invoice link, customer info, return reason, notes, product lines with condition (Resaleable/Damaged), restock decision (RESTOCK/DISCARD), actual physical restock confirmation, linked Credit Note reference, and linked `StockMovement` audit logs (`RET-SR-XXXXX`).
    - Customer Refund Preview displays refund number, date, customer info, original invoice link, linked Credit Note, payment method, reference, notes, Credit Note total, cumulative refunded amount, and a clear breakdown of all individual refunds against the Credit Note with active view highlighting.
    - Keyboard Escape key and backdrop/X click support for clean closing with zero data mutations.
  - Derived Lifecycle Status Indicators in Invoice Quick View drawer:
    - Fulfillment: `UNFULFILLED` / `FULFILLED` / `REVERSED`
    - Sales Returns: `NOT RETURNED` / `PARTIALLY RETURNED` / `FULLY RETURNED`
    - Credit Notes: `NOT CREDITED` / `PARTIALLY CREDITED` / `FULLY CREDITED`
    - Cash Refunds: `NOT REFUNDED` / `PARTIALLY REFUNDED` / `FULLY REFUNDED`
    - Fixed invoice-level refund status derivation to compare total refunds against the original invoice total rather than the credited amount (Invoice A00035 correctly shows `PARTIALLY REFUNDED` with exact amount coverage USD 9,000.00 / USD 29,000.00).
    - Credit Note settlement status is independently retained at the Credit Note level.
    - Derived directly from actual confirmed/issued records while preserving existing payment statuses.
- [x] Workspace Backup Compatibility:
  - Extended JSON/ZIP workspace backup and restore to support `salesReturns`, `salesReturnItems`, `creditNotes`, `creditNoteItems`, and `customerRefunds`.
  - Maintained backward compatibility with v1.0.0 backups.
- [x] Automated Verification:
  - Dedicated test suite `test_phase8_step2.ts` (36/36 tests passed) on isolated SQLite database clones.
  - Targeted Inventory Integrity Audit suite `test_inventory_integrity_audit.ts` (30/30 tests passed):
    - Confirmed exact dispatched quantities deduction and duplicate dispatch idempotency.
    - Verified edge case 1: fulfill -> partial return -> reversal net quantity restoration (restores only unreturned units, prevents double-restocking).
    - Verified edge case 2: fulfill -> full return -> reversal strictly blocked (`canReverse: false`, `reasonNotReversible`).
    - Verified edge case 3: fulfill -> full reversal -> return does not manufacture false physical stock.
    - Verified edge case 5: multi-fulfillment cycles (`fulfill -> reverse -> fulfill again -> return`) without cross-cycle contamination.
    - Replicated live test cases A00030 and A00032 with 100% mathematical consistency.
  - Sales Return quantity input fix test suite `test_sales_return_quantity_fix.ts` (44/44 tests passed).
  - Credit Note PDF verification suite `test_credit_note_pdf_corrections.ts` (24/24 tests passed).
  - Customer Refund Status & Cash Flow Integrity test suite `test_customer_refund_cashflow_integrity.ts` (19/19 tests passed):
    - Verified Invoice A00035 derives `PARTIALLY REFUNDED` with exact coverage USD 9,000 / USD 29,000.
    - Verified lifecycle full, partial, and zero refund derivations on isolated database clones.
    - Verified Cash Flow API reports gross inflows USD 40,000, gross outflows USD 27,770, and net movement USD 12,230.
    - Verified Cash Flow PDF generation buffer integrity.
    - Verified strict isolation of EXP-00023 (MAD 7,350) and PO-00003 (USD 7,770).
  - Unpaid Invoice Cash Refund Protection audit suite `test_unpaid_invoice_refund_protection.ts` (30/30 tests passed):
    - Confirmed UI disables inputs and submit button with clear ineligibility banner explaining that credit notes on unpaid invoices reduce balance due with no customer cash received to refund.
    - Verified `POST /api/refunds` strictly returns HTTP 400 Bad Request validation response with descriptive error message (never HTTP 500).
    - Verified atomic transaction rollback: zero `CustomerRefund` records created, zero balance mutations on credit notes or invoices.
    - Verified repeated rejected requests produce zero financial report changes and zero cash movements.
    - Confirmed credit notes on unpaid invoices reduce Accounts Receivable (e.g. from $1,500 to $1,000) while generating exactly $0.00 cash outflows.
  - Credit Note, Sales Return & Customer Refund Previews test suite `test_preview_functionality.ts` (43/43 tests passed):
    - Verified single Credit Note fetch loads exact credit note number, total, refunded amount, customer, invoice reference, and credited line items.
    - Verified single Sales Return fetch loads exact return number, customer, invoice reference, returned item details, and linked stock movements.
    - Verified single Customer Refund fetch loads exact refund number, amount, payment method, linked Credit Note reference, and breakdown of all refunds on the credit note.
    - Confirmed graceful HTTP 404 error handling for non-existent record queries across all endpoints without application crashes.
    - Verified item inspection precision: resaleable restocked products vs damaged discarded products accurately mapped.
    - Verified zero database mutations from preview actions.
  - Existing regression suites verified: `test_phase8_step1.ts` (32/32), `test_quantity_validation.ts` (31/31), `test_phase7_step5.ts` (14/14).
  - 100% Zero-mutation verification on active database `prisma/dev.db`.
  - Clean Next.js production build (`npm run build`) succeeded across all 58 routes.

#### Step 3: Purchase Orders & Automated Goods Receiving (Complete)
- [x] Purchase Order Lifecycle & Supplier Commitments:
  - Auto-generated sequential purchase order numbering with collision-free namespace (`PUR-00001`), completely isolating POs from Payout Receipts (`PO-00001`).
  - Strict decoupling of order creation/issuance from stock: creating, saving, and issuing a Purchase Order generates exactly 0 stock movements and 0 stock deductions.
  - Multi-item support with catalog product picker and custom service item support (`productId: null`).
  - Unit-aware quantity validation enforcing positive whole numbers for discrete count units (`Pcs`, `Box`, `Set`, `Units`) and decimal precision for measurement units (`Kg`, `Liters`, `Meters`, `Hours`).
  - Decimal-safe line item and document totals calculation (`calculatePurchaseOrderTotals`) handling gross subtotals, line discounts, percentage and flat order discounts, and tax rates.
  - State machine lifecycle: `Draft` -> `Issued` -> `Partially Received` -> `Fully Received` -> `Cancelled`.
  - Professional vector PDF generation (`generatePurchaseOrderPDF` and `GET /api/purchase-orders/pdf`).
- [x] Automated Goods Receiving Notes (GRN) & Atomic Physical Inventory Receipts:
  - Auto-generated sequential GRN numbering (`GRN-00001`).
  - Controlled receiving trigger: receiving permitted only on `Issued` or `Partially Received` POs; strictly blocked on `Draft`, `Cancelled`, or `Fully Received` orders.
  - Cumulative receiving ceiling enforcement: receiving quantities are strictly bounded by `orderedQuantity - alreadyReceivedQuantity`, preventing over-receiving.
  - Atomic transactions executing within a single database transaction:
    - Creates `GoodsReceivingNote` (`Confirmed`) and `GoodsReceivingNoteItem` records.
    - Increments `Product.stockQuantity` and appends audit-compliant `StockMovement` records (`type: "IN"`, `reference: "GRN-XXXXX"`).
    - Increments `PurchaseOrderItem.receivedQuantity`.
    - Automatically updates `PurchaseOrder.status` to `Partially Received` or `Fully Received`.
    - Automatically skips inventory movements for custom non-catalog service items without failing the receipt.
  - Idempotent execution and duplicate GRN rejection.
- [x] Reversal & Restocking Safeguards:
  - Reversal of Confirmed Goods Receiving Notes with pre-flight inventory sufficiency checks (prevents reversing into negative stock).
  - Creates compensating audit-compliant `StockMovement` records (`type: "OUT"`, `reference: "REV-GRN-XXXXX"`).
  - Automatically updates PO status back (`Fully Received` -> `Partially Received` -> `Issued`).
- [x] Cross-Module Financial Integration:
  - Linking supplier bills / expenses (`Expense`) directly to purchase orders (`linkExpenseToPurchaseOrder`).
  - Tracking cumulative billed amounts and unbilled balances against PO totals.
- [x] UI/UX Workspace Management & Dropdown Corrections:
  - Dedicated `/purchase-orders` workspace with tabs for **Purchase Orders** and **Goods Receiving Notes (GRN)**.
  - Real-time KPI metric cards (Total Orders, Awaiting Receiving, Fully Received, Goods Receiving Notes).
  - Filter bar supporting search, status filter, vendor filter, and refresh.
  - Interactive "Create Purchase Order" modal with live dynamic calculation and catalog selection.
  - Resolved Vendor / Supplier dropdown loading: rectified API response shape mapping (`vData.data || vData.vendors`), populated existing eligible suppliers (e.g. Cloud Infrastructure Services, Maroc Telecom, test 2, test 3 tst), added `-- Select Vendor / Supplier --` placeholder, supplier counter, and defensive modal fetching.
  - Resolved Catalog Product / Description selector: rectified API response shape mapping (`prodData.data || prodData.products`), populated existing catalog items (e.g. Laptop SKU-5267, phone SKU LAP-001) with SKU and formatted purchase cost, automated autofill of unit, purchase cost (with fallback to selling price), and default tax rate while permitting user overrides, preserved Custom Non-Catalog Item option (`productId: null`), and enforced relationship integrity checks preventing silent saving with broken catalog IDs.
  - Action Button Layout Fix: resolved text wrapping and overlapping on "Create Purchase Order" and "Receive Goods (GRN)" action buttons by adding `whitespace-nowrap shrink-0`, responsive button flex containers (`flex flex-wrap sm:flex-nowrap`), and updating `baseStyles` in `Button.tsx`.
  - Interactive "Receive Goods (GRN)" modal with remaining receivable ceiling indicators, unit validation, and condition tracking (Good, Damaged, Defective).
  - Purchase Order Quick View Drawer: Order details, vendor info, fulfillment progress bar (% of units received), item breakdown, linked GRNs, linked supplier bills, and actions (Download PDF, Receive Goods, Issue Order, Cancel Order).
  - GRN Quick View Drawer: GRN details, linked PO and vendor, items received table, condition badges, and linked `StockMovement` audit logs (`GRN-XXXXX`).
- [x] Vendor Default Currency & Independent Purchase Order Currency Integration:
  - Configurable Vendor Default Currency: Added default currency selector to Create/Edit Vendor drawer (`src/app/vendors/page.tsx`), initialized from workspace business currency (`/api/business`), supporting international codes (MAD, USD, EUR, GBP, CAD, AUD, INR, AED, SAR, CHF, JPY) and custom codes.
  - Historical Record & Financial Isolation: Changing a vendor's default currency applies strictly to future transactions, leaving historical expenses, payouts, purchase orders, and ledger records untouched.
  - Vendor UI Integration: Rendered vendor default currency badges in the Vendors directory table and dedicated currency metadata row in the Vendor View profile drawer.
  - Independent Purchase Order Currency Selector: Added prominent Currency dropdown in the Purchase Order creation header (`src/app/purchase-orders/page.tsx`). Defaults to the selected vendor's default currency or business currency while permitting manual user overrides.
  - User Intent Protection: Changing vendors on a draft order detects manual currency overrides and prompts confirmation before modifying deliberate currency selections.
  - Currency Lock upon Order Issuance: Enforced strict immutability in `PUT /api/purchase-orders` locking currency once a Purchase Order is issued (`status !== "Draft"`).
  - Catalog Product Currency Mismatch Safeguard: When a catalog product (priced in business currency) is linked to a differently denominated PO (e.g. USD or EUR), automatic price copying is suppressed; requires an explicit purchase cost entered in the PO currency and displays an inline warning banner, preventing silent FX reinterpretation.
  - Supplier Bill & PO Currency Compatibility Validation: Enforced strict currency matching in `linkExpenseToPurchaseOrder` (`src/lib/purchasing.ts`), rejecting cross-currency linking between mismatched supplier bills and POs with HTTP 400.
  - Vector PDF & Document Alignment: Generated Purchase Order vector PDFs and Quick View drawers reflect the exact transaction currency across line items, subtotals, taxes, and totals without automatic FX conversions.
- [x] Workspace Backup Compatibility:
  - Extended JSON/ZIP backup and restore to support `purchaseOrders`, `purchaseOrderItems`, `goodsReceivingNotes`, and `goodsReceivingNoteItems`.
  - Added module CSV exports for `"purchase-orders"` and `"goods-receiving"`.
  - Maintained backward compatibility with v1.0.0 backups and unmigrated database schemas.
- [x] Automated Verification:
  - Dedicated Vendor & Purchase Order Currency test suite `test_vendor_and_po_currency_fix.ts` (33/33 tests passed):
    - Verified existing dev.db vendor currencies remain valid.
    - Verified new vendor creation with USD default currency.
    - Verified vendor currency update to EUR without mutating historical USD expenses.
    - Verified PO initialization with vendor default currency and independent override to GBP/USD.
    - Verified currency lock preventing modification of non-draft POs.
    - Verified catalog product currency mismatch safeguard (zero auto-price copy, explicit USD rate required).
    - Verified cross-currency bill linking rejection (`linkExpenseToPurchaseOrder` error on MAD bill vs USD PO).
    - Verified successful linking for matching currency bills.
    - Verified GRN receiving and stock movement on multi-currency POs.
    - Verified 100% zero-mutation integrity on active `prisma/dev.db`.
  - Dedicated Purchase Order Dropdowns & UI Fix test suite `test_purchase_orders_dropdowns_fix.ts` (45/45 tests passed).
  - Comprehensive automated test suite `test_phase8_step3.ts` (69/69 tests passed) on isolated SQLite database clones.
  - Existing regression test suites verified: `test_phase8_step1.ts` (32/32 tests passed), `test_phase8_step2.ts` (36/36 tests passed), `test_preview_functionality.ts` (43/43 tests passed), `test_unpaid_invoice_refund_protection.ts` (30/30 tests passed), `test_customer_refund_cashflow_integrity.ts` (19/19 tests passed).
  - 100% Zero-mutation verification on active database `prisma/dev.db`.
  - Clean Next.js production build (`npm run build`) succeeded across all 58 routes with 0 errors.

#### Step 4: Multi-Warehouse Management & Batch Tracking (Complete)

##### Step 4.1: Warehouse Foundation & Location-Based Inventory (Complete)
- [x] Data Model Design & Referential Integrity:
  - Designed minimal, non-destructive warehouse foundation models: `Warehouse` and `WarehouseStock`.
  - `Warehouse`: Unique ID, business relation, warehouse name, optional uppercase unique facility code (`code`), street address, city, country (`Morocco`), status (`Active` / `Inactive`), `isDefault` flag, and facility notes.
  - `WarehouseStock`: Unique ID, foreign keys to `Warehouse` and `Product`, available on-hand quantity with decimal precision (`Float`), and composite unique constraint `@@unique([warehouseId, productId])` preventing duplicate product balance records per location.
  - Cascade relationship from `Business` and `Product` with application-level deletion safeguards preventing loss of inventory history.
  - Zero modifications to existing tables (`Product`, `StockMovement`, `Invoice`, etc.), eliminating ALTER TABLE risk on existing production schemas.
- [x] Legacy Inventory Migration & Initialization Strategy:
  - Idempotent, non-destructive legacy stock initialization (`initializeWarehouseStockFromProducts`).
  - Automatic provisioning of single Default Warehouse (`Main Warehouse`, `WH-MAIN`) per business.
  - Initializes warehouse opening balances directly from current `Product.stockQuantity`.
  - Snapshot opening balances: does NOT manufacture artificial `StockMovement` IN movements, preventing double-counting or phantom procurement history.
  - Historical transactions, documents, and stock movements strictly preserved without retroactive mutations.
  - Full decimal precision preserved across count and measurement units (e.g. 250.75 Meters).
  - Idempotency guard: repeating initialization skips existing records without duplicating stock balances.
- [x] Inventory Consistency & Reconciliation Engine:
  - Real-time stock reconciliation service (`reconcileWarehouseStock`) comparing global `Product.stockQuantity` against summed warehouse balances across all locations.
  - Computes per-product sync status (`IN_SYNC` vs `DISCREPANCY`) and net variance without modifying historical data.
  - Global `Product.stockQuantity` remains authoritative throughout Step 4.1, preventing stale warehouse allocations from disrupting sales fulfillment or GRN receipts.
- [x] Warehouse Management Backend & APIs (`/api/warehouses`):
  - `GET /api/warehouses`: List facilities with query search and status filtering; fetch single warehouse by `?id=...`; execute consistency check via `?action=reconcile`.
  - `POST /api/warehouses`: Create warehouse; execute explicit initialization via `action: "initialize"`; set default facility via `action: "set-default"`.
  - `PUT /api/warehouses`: Update facility metadata with business validation (prevents deactivating or unsetting the default facility without replacement).
  - `DELETE /api/warehouses`: Restrictive deletion guard blocking deletion of default warehouse and facilities with non-zero stock balances.
  - Defensive database error handling catching `P2021` to support unmigrated production databases before explicit migration approval.
- [x] UI/UX Workspace Management (`/inventory/warehouses`):
  - Fully responsive, polished warehouse management workspace reusing Refrens design system.
  - Quick KPI summary cards (Total Facilities, Default Facility, Consolidated Stored Units, Stock Sync Status).
  - Search and status filter bar (`Active`, `Inactive`, `All`).
  - Warehouses data table displaying name, code, location, status badge, default indicator, product count, total units, and action triggers.
  - Quick View slide-over drawer displaying facility details, inventory valuation, and itemized location stock breakdown.
  - Interactive Create/Edit Warehouse drawer modal with real-time validation.
  - Interactive Stock Reconciliation drawer showing itemized comparison between catalog stock and location sums with visual status indicators.
  - Non-destructive opening balance initialization modal with explicit safety confirmations.
  - Clear architectural notice explaining that warehouse balances represent storage locations while global deduction remains authoritative.
  - Added direct navigation link between `/inventory` and `/inventory/warehouses`, and un-gated sidebar navigation item in `navigation.ts`.
- [x] Workspace Backup & Restore Compatibility:
  - Extended JSON/ZIP workspace backup and restore to support `warehouses` and `warehouseStocks`.
  - Added module CSV export for `"warehouses"` (`GET /api/backup/export/csv?module=warehouses`).
  - Verified older backup backward compatibility: backups without warehouse data validate and restore without error, enabling seamless lazy provisioning.
- [x] Comprehensive Automated Verification (`test_phase8_step4_1.ts`):
  - 19 core test specifications (77/77 assertions passed) executed on isolated temporary SQLite databases:
    1. Default warehouse creation & lazy provisioning.
    2. Exactly one default warehouse per business enforcement.
    3. Warehouse creation & editing.
    4. Duplicate warehouse code rejection.
    5. Active/inactive warehouse lifecycle guards.
    6. Stock initialization from existing product quantities.
    7. Idempotent initialization (zero duplication on repeat runs).
    8. No artificial stock movement creation.
    9. Global stock unchanged after initialization.
    10. Decimal stock quantity preservation.
    11. Reconciliation of global vs warehouse quantities.
    12. Composite unique constraint validation (`warehouseId_productId`).
    13. Restrictive deletion safeguards (default facility and non-zero balances blocked).
    14. Legacy inventory functionality and manual movements unaffected.
    15. GRN receiving and sales fulfillment regression compatibility.
    16. Sales return restock and reversal compatibility.
    17. Workspace backup export and restore compatibility.
    18. Older backup backward compatibility.
    19. 100% Zero-mutation verification on active database `prisma/dev.db` (SHA256 verified byte-for-byte identical).
  - Full regression test suites verified: `test_phase8_step3.ts` (69/69), `test_vendor_and_po_currency_fix.ts` (33/33), `test_purchase_orders_dropdowns_fix.ts` (45/45), `test_phase8_step2.ts` (36/36), `test_phase8_step1.ts` (32/32), `test_preview_functionality.ts` (43/43), `test_inventory_integrity_audit.ts` (30/30), `test_unpaid_invoice_refund_protection.ts` (30/30), `test_customer_refund_cashflow_integrity.ts` (19/19).
  - Clean Next.js production build (`npm run build`) succeeded across all 59 routes with 0 errors.

##### Step 4.2: Inter-Warehouse Transfers & Stock Adjustments (Complete — Verified & Hardened)
- **Data Models**:
  - `WarehouseTransfer`: Inter-facility transfer orders with sequence `WTR-00001`, source/destination tracking, status (`Draft`, `Confirmed`, `Reversed`, `Cancelled`), notes, and audit timestamps.
  - `WarehouseTransferItem`: Line-item product transfers with quantities, unit validation, and item notes.
  - `WarehouseStockAdjustment`: Location-specific stock adjustments with sequence `ADJ-00001`, warehouse & product tracking, adjustment type (`Increase`, `Decrease`), quantities, mandatory reasons, audit notes, status (`Draft`, `Confirmed`, `Reversed`, `Cancelled`), and linked `StockMovement`.
- **Core Engine & Business Rules (`src/lib/warehouse.ts`)**:
  - Pre-flight consistency validation (`validateProductWarehouseConsistency`): Enforces that `SUM(WarehouseStock.quantity) == Product.stockQuantity` for affected products before allowing transfer execution or stock adjustments. Discrepancies are flagged and block mutations until reconciled.
  - **Warehouse Transfers Lifecycle**:
    - Draft creation: validates source/destination existence, active status, source != destination, positive unit-aware quantities. Zero stock impact.
    - Atomic Confirmation: atomically decrements source warehouse stock and increments destination warehouse stock.
    - Global Stock Invariant: Transfers strictly preserve global `Product.stockQuantity` (net change zero); zero artificial `StockMovement` records created to prevent distorting financial/sales movement reports.
    - Reversal: atomically reverses stock from destination back to source; guards against destination stock depletion.
    - Cancellation & Draft Deletion: draft transfers can be cancelled or deleted; confirmed/reversed transfers are permanently protected.
  - **Stock Adjustments Lifecycle**:
    - Draft creation: validates warehouse, product, adjustment type, unit-aware quantity, and mandatory reason.
    - Atomic Confirmation: atomically updates both `WarehouseStock` and `Product.stockQuantity`. Creates an audit-compliant global `StockMovement` (`IN` for Increase, `OUT` for Decrease) referencing the adjustment number.
    - Decrement Guard: strictly prevents decreasing location stock below zero or below available warehouse quantity.
    - Reversal: requires non-empty reversal reason, creates compensating adjustment and compensating `StockMovement` (`REV-ADJ-...`), restoring exact previous balances.
  - **Warehouse Deletion Guard**:
    - Prohibits deleting any warehouse referenced by historical `WarehouseTransfer` or `WarehouseStockAdjustment` records.
- **Backend API Routes**:
  - `/api/warehouses/transfers`: GET list/single, POST draft/confirm/reverse/cancel, DELETE draft with defensive `P2021` unmigrated table handling.
  - `/api/warehouses/adjustments`: GET list/single (serializes both `type` and `adjustmentType`), POST draft/confirm/reverse (validates required reason)/cancel, DELETE draft with defensive `P2021` handling.
- **UI Enhancements & Final Bug Fixes (`src/app/inventory/warehouses/page.tsx`)**:
  - 3-tab layout: "Facilities & Overview", "Warehouse Transfers", "Stock Adjustments".
  - **BUG-01 Fix (Unit-Aware Quantity Validation & Spinner Steps)**:
    - Reuses `isCountBasedUnit` and `validateQuantityForUnit` from `@/lib/invoice-utils`.
    - Dynamic spinner attributes for count-based units (`Pcs`, `Units`, `Items`, `Box`, `Set`): `step="1"`, `min="1"`.
    - Preserves decimal precision for continuous measurement units (`Kg`, `Liters`, `Meters`): `step="any"`, `min="0.001"`.
    - Real-time inline validation feedback below inputs rejecting fractional values (e.g. `3.001 Pcs` or `1.5 Box`) without silent rounding.
    - Client-side form pre-submission blocking and disabled submit button states when invalid quantities are present in Transfer items or Adjustment form.
  - **BUG-02 Fix (Adjustment Type & Sign Alignment)**:
    - Fixed schema vs UI field name discrepancy (`adjustmentType` vs `type`). API serializes both properties.
    - Normalized `fetchAdjustments` and `handleOpenAdjustmentDetail` to check `adjustmentType || type || "Increase"`.
    - Table view correctly renders green `+quantity` badge for Increase adjustments and red `-quantity` badge for Decrease adjustments.
    - Adjustment Quick View drawer correctly renders `{type} (+/- quantity unit)` with matching emerald/rose styling.
    - Verified CSV export matches stored type.
  - **BUG-03 Fix (Crash-Safe Stock Adjustment Reversal)**:
    - Eliminated runtime crash `TypeError: Cannot read properties of undefined (reading 'toLowerCase')` caused by undefined `.type`.
    - Rich, crash-safe confirmation modal displaying adjustment reference, warehouse facility, product (name & SKU), original adjustment (type, sign, quantity, unit), and exact compensating action (`Decrease (OUT)` or `Increase (IN)`).
    - Enforced mandatory reversal reason input; submit button disabled until valid reason is entered.
    - Atomic reversal updates balances and refreshes adjustments list, facilities, and product balances without UI reload.
- **Backup & Restore Integration (`src/lib/backup-service.ts`)**:
  - Extended `WorkspaceBackupData`, `WorkspaceBackupManifest`, `getWorkspaceBackupData`, and `validateBackup` for transfers and adjustments.
  - `restoreWorkspace`: deletes in reverse dependency order (`warehouseStockAdjustment` -> `warehouseTransferItem` -> `warehouseTransfer`), restores in forward dependency order without replaying stock transactions.
  - CSV exports: added `"warehouse-transfers"` and `"stock-adjustments"` modules.
- **Automated Verification Suites**:
  - Focused Bug Fixes Suite `test_phase8_step4_2_final_fixes.ts` (64/64 assertions passed) on isolated SQLite database clones.
  - Comprehensive Step 4.2 Lifecycle Suite `test_phase8_step4_2.ts` (91/91 assertions passed).
  - Foundation Regression Suite `test_phase8_step4_1.ts` (77/77 assertions passed).
  - Purchasing Regression Suite `test_phase8_step3.ts` (69/69 assertions passed).
  - Unit Quantity Validation Suite `test_quantity_validation.ts` (31/31 assertions passed).
  - Clean Next.js production build (`npm run build`) succeeded across all 61 routes with 0 errors.
  - 100% Zero-mutation verification on active database `prisma/dev.db` (SHA256 verified byte-for-byte identical: `394278bcfdbcefa4a41419e5e32e02de3916bd18846a133ac1d46ba2b17c9641`).

##### Step 4.3: Location-Aware Inventory Integration (Complete — Fully Verified)
- **Data Schema Enhancements (`prisma/schema.prisma`)**:
  - `StockMovement.warehouseId`: Nullable foreign key relation to `Warehouse` attributing every physical stock movement (inflows, outflows, returns, reversals) to a specific facility.
  - `GoodsReceivingNote.warehouseId`: Nullable foreign key relation to `Warehouse` tracking the destination facility of received supplier goods.
  - `SalesReturn.warehouseId`: Nullable foreign key relation to `Warehouse` recording the restock destination facility for customer returns.
  - Maintained reverse relations on `Warehouse` (`goodsReceivingNotes`, `salesReturns`, `stockMovements`).
  - Strict zero-mutation boundary observed on active database `dev.db`; SQL migration prepared for user execution.
- **Location-Aware Inflows: Goods Receiving Notes (`src/lib/purchasing.ts`)**:
  - Destination warehouse selection: GRNs receive into an explicitly selected warehouse (or default active facility).
  - Condition-aware stock updates: only "Good" condition items increment location `WarehouseStock.quantity` and global `Product.stockQuantity`. "Damaged" or "Defective" items are safely quarantined without inflating saleable stock.
  - Location-attributed movements: logs `StockMovement` with `warehouseId` and `type: "IN"`.
  - Reversal guard: GRN reversal or cancellation decrements stock from the original destination warehouse with pre-flight guards against negative warehouse balances, creating compensating `StockMovement` with `warehouseId` and `type: "OUT"`.
- **Location-Aware Outflows: Sales Invoice Fulfillment (`src/lib/fulfillment.ts`)**:
  - Source warehouse selection: Invoice fulfillment drawer allows choosing a dispatch facility (defaults to primary facility).
  - Local stock availability checking: Pre-flight checks verify both global product consistency and that the selected facility has sufficient local stock for all line items before deducting.
  - Atomic double-entry deduction: Atomically decrements global `Product.stockQuantity` and location `WarehouseStock.quantity`.
  - Movement attribution: Creates `StockMovement` with `warehouseId` and `type: "OUT"`.
  - Full tracking: Stores `fulfillmentWarehouseId` and resolves source warehouse info in `getInvoiceFulfillmentInfo`.
  - Cycle-aware fulfillment reversal: Restores stock back to the original source warehouse attributed to each movement. Automatically accounts for any Sales Returns already restocked in the cycle to avoid double-restocking. Compensating `StockMovement` created with `warehouseId` and `type: "IN"`.
- **Location-Aware Customer Returns (`src/lib/returns.ts`)**:
  - Restock destination routing: Sales return creation accepts `warehouseId` (defaults to the invoice's fulfillment warehouse, falling back to default warehouse).
  - Restocking execution: When return is confirmed, resaleable items atomically increment the specified warehouse's `WarehouseStock.quantity` and global `Product.stockQuantity`. Creates `StockMovement` with `warehouseId` and `type: "IN"`.
- **Core Inventory Invariant Preserved (`src/lib/warehouse.ts`)**:
  - `validateProductWarehouseConsistency`: Guarantees `SUM(WarehouseStock.quantity) == Product.stockQuantity` holds across all GRN receipts, GRN reversals, invoice fulfillments, fulfillment reversals, sales returns, warehouse transfers, and stock adjustments.
  - Lazy opening balance provisioning: Gracefully provisions initial balances for legacy products with zero existing warehouse stock records without modifying catalog quantities or corrupting ledger history.
- **UI Enhancements & Source Warehouse Fulfillment Fix (`src/app/invoices/page.tsx`)**:
  - `/invoices` (Invoice Quick View & Fulfillment):
    - Replaced native browser `window.confirm()` popup with a dedicated **Application Fulfillment Confirmation Modal** and **Application Reversal Confirmation Modal**.
    - **Dispatch Source Warehouse Selector**: prominent selector card with active facility names and codes (`name (code) • Default Facility`), pre-selecting the default facility while allowing selection of any active warehouse.
    - **Live Local Availability Refresh**: table updates per-product local stock and status dynamically as the user changes warehouse selection.
    - **Clear Column Attribution**: table headers explicitly state `Wh Stock ({code/name})` and row status indicates `in {code/name}` eliminating ambiguity.
    - **Pre-Flight Insufficient Stock Warnings**: clear alert banners explaining which products have insufficient stock in the selected location, and disabling confirmation until a valid facility with sufficient stock is chosen.
    - **Strict API Attribution**: confirms and passes explicit `warehouseId: selectedWarehouseId` to `POST /api/invoices/fulfillment`, preventing unintended silent fallback to the default warehouse.
    - **Post-Fulfillment Display**: displays exact dispatched facility name and code in status banner; reversal modal displays source facility being restocked.
  - `/purchase-orders`: Destination Warehouse dropdown in Goods Receiving modal; Warehouse column in GRN history table; Destination Warehouse badge in GRN Quick View drawer.
  - `/credit-notes`: Restock Destination Warehouse selector in Return modal (pre-selected to invoice's fulfillment warehouse); Warehouse column in Sales Returns list table; Restock Warehouse in Quick View drawer.
  - `/inventory`: Warehouse facility column added to the Stock Movement Audit Ledger table for full movement traceability.
- **Fulfillment Lifecycle & Invoice Identity Isolation Fix (`src/lib/fulfillment.ts`, `src/lib/invoice-utils.ts`, `src/app/api/invoices/route.ts`, `src/app/invoices/page.tsx`)**:
  - **Full Multi-Cycle Re-Fulfillment Support (BUG-01)**:
    - Supported the full lifecycle progression: `UNFULFILLED -> FULFILLED -> REVERSED -> FULFILLED (new cycle)`.
    - In `src/lib/fulfillment.ts`, decoupled the re-fulfillment eligibility check from naive movement counts, evaluating active movements (`createdAt > lastRevTime`) and permitting a clean new fulfillment cycle when active unreversed dispatches equal zero.
    - Preserved accounting for intermediate Sales Returns in previous cycles, ensuring that reversals and re-fulfillments maintain invariant `SUM(WarehouseStock) == Product.stockQuantity`.
    - In `src/app/invoices/page.tsx`, ensured the Source Warehouse selector card and action buttons remain visible and fully interactive when an invoice is in `REVERSED` status, displaying dynamic button copy `"Re-fulfill Invoice & Deduct Stock"` and pre-flight local stock validation.
  - **Document-Instance Movement Isolation & Sequence Protection (BUG-02)**:
    - In `src/lib/fulfillment.ts` and `src/app/api/invoices/route.ts`, bound stock movements to the specific invoice document instance by checking `(Invoice ID: ${invoice.id})` in the movement reason and verifying creation timestamp `m.createdAt >= invoice.createdAt`. This guarantees that if an invoice number is reused, the new invoice document starts with clean `UNFULFILLED` status and zero movements rather than inheriting audit movements of a deleted predecessor.
    - In `src/lib/invoice-utils.ts`, enhanced `generateNextInvoiceNumber` to scan both `prisma.invoice` and historical `StockMovement` records (`INV-${prefix}*`), ensuring deleted invoice numbers with historical stock movements are permanently retired and never reused.
    - In `src/app/api/invoices/route.ts`, added pre-flight rejection against manual invoice number collisions with existing audit references, and established a strict audit guard in `DELETE /api/invoices` preventing the deletion of any invoice with linked stock movements, sales returns, credit notes, or payment receipts.
- **Backup & Restore Integration (`src/lib/backup-service.ts`)**:
  - Referential integrity validation: `validateBackup` rejects dangling warehouse references on movements, GRNs, and returns.
  - Full backward compatibility: Genuine legacy backups (where `warehouseId` is null/omitted) validate and restore without error.
  - Restores `warehouseId` on `stockMovements`, `goodsReceivingNotes`, and `salesReturns`.
  - Module CSV export: Added `"Warehouse"` column for `goods-receiving` export.
- **Automated Verification Suites**:
  - Dedicated Lifecycle & Identity Suite `test_phase8_step4_3_invoice_lifecycle_fix.ts` (24/24 assertions passed) covering multi-cycle re-fulfillment, source warehouse re-selection, audit ledger preservation, document-instance isolation, deletion guards, sequence generation, and inventory invariants.
  - Focused Fulfillment UI Fix Suite `test_phase8_step4_3_fulfillment_ui_fix.ts` (23/23 assertions passed).
  - Dedicated Integration Suite `test_phase8_step4_3.ts` (8/8 test suites passed) on isolated SQLite database clones.
  - Bug Fixes Suite `test_phase8_step4_2_final_fixes.ts` (64/64 assertions passed).
  - Transfers & Adjustments Suite `test_phase8_step4_2.ts` (91/91 assertions passed).
  - Warehouse Foundation Suite `test_phase8_step4_1.ts` (77/77 assertions passed).
  - Purchasing Integration Suite `test_phase8_step3.ts` (69/69 assertions passed).
  - Returns & Credit Notes Suite `test_phase8_step2.ts` (36/36 assertions passed).
  - Fulfillment & Stock Automation Suite `test_phase8_step1.ts` (32/32 assertions passed).
  - TypeScript Compilation (`npx tsc --noEmit`): 0 errors.
  - Next.js Production Build (`npm run build`): All 61 routes compiled with 0 errors.
  - Active Database Safety (`prisma/dev.db`): SHA256 verified byte-for-byte identical (`6c417947dcddeb737b51a9ad94a21cb1bfa5b98fc1d1ea9311baa24dcb6e2b3d`).
- **Pending Database Migration SQL**:
  ```sql
  ALTER TABLE "StockMovement" ADD COLUMN "warehouseId" TEXT REFERENCES "Warehouse"("id") ON DELETE SET NULL;
  ALTER TABLE "GoodsReceivingNote" ADD COLUMN "warehouseId" TEXT REFERENCES "Warehouse"("id") ON DELETE SET NULL;
  ALTER TABLE "SalesReturn" ADD COLUMN "warehouseId" TEXT REFERENCES "Warehouse"("id") ON DELETE SET NULL;
  ```

##### Step 4.4: Batch & Serial Number Tracking & Traceability (Complete — Fully Verified)
- **Data Schema Enhancements (`prisma/schema.prisma`)**:
  - `Product.trackingMode`: Canonical tracking mode enum/string (`"NONE"`, `"BATCH"`, `"SERIAL"`).
  - `Product.trackingAllocated`: Boolean flag guaranteeing idempotent opening stock allocation.
  - `InventoryBatch`: Normalized batch/lot model tracking `lotNumber`, `productId`, `manufactureDate`, `expiryDate`, and timestamps.
  - `WarehouseBatchStock`: Junction model linking `batchId` and `warehouseId` with `quantity`, establishing location-specific lot quantities.
  - `InventorySerial`: Normalized unit-level serial model tracking `serialNumber`, `productId`, `warehouseId`, `batchId`, `status` (`"Available"`, `"Dispatched"`, `"Damaged"`, `"Cancelled"`), `notes`, and timestamps. Unique compound index on `[productId, serialNumber]`.
  - `InventoryTrackingEvent`: Comprehensive immutable audit trail capturing `productId`, `batchId`, `serialId`, `warehouseId`, `action` (`"RECEIVE"`, `"RECEIVE_DAMAGED"`, `"DISPATCH"`, `"TRANSFER_OUT"`, `"TRANSFER_IN"`, `"ADJUST_INCREASE"`, `"ADJUST_DECREASE"`, `"RETURN_RESTOCK"`, `"RETURN_DISCARD"`, `"OPENING_ALLOCATION"`, `"REVERSAL"`), `quantity`, `sourceRef`, `notes`, and `createdAt`.
  - Strict zero-mutation boundary observed on active database `dev.db`.
- **Product Tracking UI & Traceability Integration (Final Fix)**:
  - **Product Create & Edit Drawer (`src/app/inventory/page.tsx`)**:
    - Clearly labeled **"Inventory Tracking Mode"** configuration card with interactive selectors for `NONE` (Standard Inventory), `BATCH` (Batch/Lot tracking with expiry & FEFO), and `SERIAL` (Individual serial numbers).
    - **Unit Compatibility Guard**: Disables `SERIAL` mode and presents inline warning when continuous measurement units (`Kg`, `Liters`, `Meters`) are chosen.
    - **Safe Initial Stock**: Initial stock input is forced to `0` and locked for tracked products, with an explanatory message instructing users to receive tracked stock via GRN or Adjustments.
    - **Product Quick View Drawer**: Displays active tracking mode badge and includes a direct link button `"View in Traceability"` navigating to `/inventory/warehouses?tab=traceability&product=${id}`.
    - **Catalog Table**: Product list table displays color-coded badges (`BATCH` in blue, `SERIAL` in purple) next to category.
  - **Goods Receiving (GRN) Traceability (`src/app/purchase-orders/page.tsx`)**:
    - Receiving items table dynamically presents batch input fields (`Lot / Batch #`, `Expiry Date`) or serial textarea (`Serial Numbers (N required)`) for tracked line items.
    - Sends structured `batch` and `serials` payloads to `POST /api/goods-receiving`.
  - **Sales Invoice Fulfillment (`src/app/invoices/page.tsx`, `src/lib/fulfillment.ts`)**:
    - `getInvoiceFulfillmentInfo` populates `availableBatches` (sorted by FEFO) and `availableSerials` for line items.
    - Fulfillment confirmation modal provides lot/batch selector and serial number pickers, preventing dispatch of expired lots and enforcing exact quantities.
    - Passes `lineItemTracking` to `POST /api/invoices/fulfillment`.
  - **Warehouse Transfer & Adjustment Calling Conventions (`src/lib/warehouse.ts`)**:
    - Normalized `confirmWarehouseTransfer`, `reverseWarehouseTransfer`, and `confirmWarehouseStockAdjustment` to transparently support overloaded argument patterns `(id, client, options)` and `(id, options, client)` without runtime ambiguity.
  - **Sales Returns Restock Invariant (`src/lib/returns.ts`)**:
    - Aligned `isResaleable` condition check to accept both `"Resaleable"` and `"Good"`, ensuring that restocked serials and inventory balances increment atomically.
- **Tracking Core Engine (`src/lib/tracking.ts`)**:
  - **Unit Restriction Enforcement**: `SERIAL` tracking strictly requires count-based units (`Pcs`, `Units`, `Box`, `Items`, `Set`). Fractional continuous measurement units (`Kg`, `Liters`, `Meters`) reject serial tracking with descriptive error.
  - **First-Expired-First-Out (FEFO) Engine**: Automatic sorting of available batches by earliest `expiryDate` ascending, blocking dispatch of expired lots.
  - **Serial Number Uniqueness & Lifecycle State Guard**: Prevents duplicate active serials per product, rejects dispatch of non-available serials, and transitions serial status across dispatches, returns, transfers, and reversals.
  - **Opening Stock Allocation Engine**: Transparent, idempotent initial batch/serial allocation for products with existing stock before tracking mode activation.
- **Operational Lifecycle Integrations**:
  - **Inbound Goods Receiving (`src/lib/purchasing.ts`)**:
    - GRN line items capture lot number, manufacture date, expiry date, and serial number lists.
    - Good condition receipts create/increment `InventoryBatch` / `WarehouseBatchStock` and register `"Available"` `InventorySerial` units.
    - Damaged/defective receipts quarantine stock and register `"Damaged"` serials with `"RECEIVE_DAMAGED"` audit events.
    - GRN reversals deduct received batch quantities, cancel registered serials, and log `"REVERSAL"` audit events.
  - **Outbound Sales Fulfillment (`src/lib/fulfillment.ts`)**:
    - Dispatches require batch allocation (`batchId` + `quantity`) or serial selections (`serialId` list).
    - Strict validation ensures allocated batches exist in source warehouse, have sufficient quantity, and are not expired (FEFO guard).
    - Atomically updates batch balances, transitions serials to `"Dispatched"`, and logs `"DISPATCH"` tracking events linked to invoice reference (`INV-...`).
  - **Fulfillment Reversals & Multi-Cycle Re-fulfillment (`src/lib/fulfillment.ts`)**:
    - Reversals restore exact batch quantities to source warehouse, return serials to `"Available"`, and log `"REVERSAL"` audit events (`REV-...`).
    - Full multi-cycle re-fulfillment supported (`UNFULFILLED -> FULFILLED -> REVERSED -> FULFILLED (new cycle)`).
  - **Customer Sales Returns (`src/lib/returns.ts`)**:
    - Restock action (`RESTOCK`) returns batch quantities to specified warehouse, resets serial status to `"Available"`, and logs `"RETURN_RESTOCK"` events.
    - Discard action (`DISCARD`) leaves saleable stock intact, transitions serials to `"Damaged"`, and logs `"RETURN_DISCARD"` events.
  - **Warehouse Transfers (`src/lib/warehouse.ts`)**:
    - Transfers move batch stock between facilities and re-assign `InventorySerial.warehouseId` to the destination warehouse. Logs `"TRANSFER_OUT"` and `"TRANSFER_IN"` audit events.
  - **Stock Adjustments (`src/lib/warehouse.ts`)**:
    - Increase adjustments require batch/serial specifications, incrementing lot stock and registering serials.
    - Decrease adjustments deduct from specified batches and retire selected serials.
    - Adjustment reversals compensate batch balances and restore or retire serials accordingly.
- **Traceability UI (`src/app/inventory/warehouses/page.tsx`)**:
    - 4th Tab: **"Batch & Serial Traceability"** with real-time total entity badge.
    - Deep-link query parameter parsing (`?tab=traceability&product=...`).
    - Subtab navigation: **Batches / Lots** vs **Serialized Units**.
    - Search query filter, Product filter, Warehouse filter, and Status filter.
    - Empty states include quick navigation action `"Configure Tracked Products in Inventory"`.
    - **Batches Table**: Lot #, Product, Expiry (with "FEFO Blocked" and "Expiring Soon" alert badges), Available Qty, Warehouse Allocation breakdown, Status, and "Audit Trail" button.
    - **Serials Table**: Serial #, Product, Linked Batch, Current Warehouse, Status badge (`Available`, `Dispatched`, `Damaged`, `Cancelled`), Registered date, and "Audit Trail" button.
    - **Traceability Drawer**: Slide-over drawer presenting a complete chronological audit trail of all `InventoryTrackingEvent` entries.
    - Direct CSV export buttons for batches and serials.
- **Backup & Restore Integration (`src/lib/backup-service.ts`)**:
  - Full backup extraction and validation for `inventoryBatches`, `warehouseBatchStocks`, `inventorySerials`, and `inventoryTrackingEvents`.
  - Referential integrity validation ensuring batches, stocks, and serials reference valid products and warehouses.
  - Transactional restore preserving complete audit history and tracking states.
  - Modular CSV export support for `"batches"` and `"serials"`.
- **Automated Verification Suites**:
  - Dedicated Product UI Fix Suite `test_phase8_step4_4_product_ui_fix.ts` (**22/22 assertions passed** with 0 errors) on isolated SQLite database clones.
  - Dedicated Step 4.4 Traceability Suite `test_phase8_step4_4.ts` (**27/27 assertions passed** with 0 errors).
  - Lifecycle & Identity Fix Suite `test_phase8_step4_3_invoice_lifecycle_fix.ts` (**24/24 passed**).
  - Fulfillment UI Fix Suite `test_phase8_step4_3_fulfillment_ui_fix.ts` (**23/23 passed**).
  - Bug Fixes Suite `test_phase8_step4_2_final_fixes.ts` (**64/64 passed**).
  - TypeScript Compilation (`npx tsc --noEmit`): **0 errors**.
  - Next.js Production Build (`npm run build`): **All 61 routes compiled with 0 errors**.
  - Active Database Safety (`prisma/dev.db`): SHA256 verified byte-for-byte identical (`9399534f7530237bb82e01564e033e242b094191855721d837e0560fc9689a7f`).
- **Pending Database Migration SQL**:
  ```sql
  -- Step 4.4 Batch and Serial Tracking Migration
  ALTER TABLE "Product" ADD COLUMN "trackingType" TEXT NOT NULL DEFAULT 'NONE';
  ALTER TABLE "Product" ADD COLUMN "trackingAllocated" BOOLEAN NOT NULL DEFAULT 0;

  CREATE TABLE "InventoryBatch" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "lotNumber" TEXT NOT NULL,
      "productId" TEXT NOT NULL,
      "manufactureDate" DATETIME,
      "expiryDate" DATETIME,
      "notes" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL,
      FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE
  );

  CREATE TABLE "WarehouseBatchStock" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "batchId" TEXT NOT NULL,
      "warehouseId" TEXT NOT NULL,
      "quantity" REAL NOT NULL DEFAULT 0,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL,
      FOREIGN KEY ("batchId") REFERENCES "InventoryBatch" ("id") ON DELETE CASCADE,
      FOREIGN KEY ("warehouseId") REFERENCES "Warehouse" ("id") ON DELETE CASCADE
  );

  CREATE TABLE "InventorySerial" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "serialNumber" TEXT NOT NULL,
      "productId" TEXT NOT NULL,
      "warehouseId" TEXT,
      "batchId" TEXT,
      "status" TEXT NOT NULL DEFAULT 'Available',
      "notes" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL,
      FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE,
      FOREIGN KEY ("warehouseId") REFERENCES "Warehouse" ("id") ON DELETE SET NULL,
      FOREIGN KEY ("batchId") REFERENCES "InventoryBatch" ("id") ON DELETE SET NULL
  );

  CREATE TABLE "InventoryTrackingEvent" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "productId" TEXT NOT NULL,
      "batchId" TEXT,
      "serialId" TEXT,
      "warehouseId" TEXT,
      "action" TEXT NOT NULL,
      "quantity" REAL NOT NULL DEFAULT 1,
      "sourceRef" TEXT,
      "notes" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE,
      FOREIGN KEY ("batchId") REFERENCES "InventoryBatch" ("id") ON DELETE SET NULL,
      FOREIGN KEY ("serialId") REFERENCES "InventorySerial" ("id") ON DELETE SET NULL,
      FOREIGN KEY ("warehouseId") REFERENCES "Warehouse" ("id") ON DELETE SET NULL
  );

  CREATE UNIQUE INDEX "WarehouseBatchStock_batchId_warehouseId_key" ON "WarehouseBatchStock"("batchId", "warehouseId");
  CREATE UNIQUE INDEX "InventorySerial_productId_serialNumber_key" ON "InventorySerial"("productId", "serialNumber");
  CREATE INDEX "InventoryTrackingEvent_productId_idx" ON "InventoryTrackingEvent"("productId");
  CREATE INDEX "InventoryTrackingEvent_batchId_idx" ON "InventoryTrackingEvent"("batchId");
  CREATE INDEX "InventoryTrackingEvent_serialId_idx" ON "InventoryTrackingEvent"("serialId");
  CREATE INDEX "InventoryTrackingEvent_warehouseId_idx" ON "InventoryTrackingEvent"("warehouseId");
  ```

##### Step 4.4 Discrepancy Fix: Critical Warehouse Stock Discrepancy Investigation & Resolution (Complete — Fully Verified)
- **Problem Statement**:
  - Manual verification discovered an inventory reconciliation discrepancy for product `"Serial Test Laptop"` (`SKU-1796`, `SERIAL` tracking mode, `Pcs`):
    - `Product.stockQuantity = 5 Pcs`
    - `WH-2 WarehouseStock = 5 Pcs`
    - `TestWH (Default) WarehouseStock = 5 Pcs`
    - `SUM(WarehouseStock) = 10 Pcs` vs `Global Stock = 5 Pcs` (Variance: `-5 Pcs`).
    - Serials: Exactly 5 Available in WH-2 (`SER-TEST-001` .. `SER-TEST-005`), 2 Damaged in non-saleable state (`SER-TEST-006`, `SER-TEST-007`).
    - Receiving history: Single confirmed receipt into WH-2 via `GRN-00011` (`PUR-00006`). Zero receipts, transfers, or adjustments into `TestWH`.
- **Forensic Root Cause Analysis**:
  1. **Phantom Stock Provisioning in `initializeWarehouseStockFromProducts` (`src/lib/warehouse.ts`)**:
     - When "Initialize Default Warehouse Stock" was triggered (via `POST /api/warehouses` `{ action: "initialize" }`), the loop checked `db.warehouseStock.findUnique({ where: { warehouseId: defaultWarehouse.id, productId: product.id } })`.
     - Because `Serial Test Laptop` had stock exclusively in `WH-2`, the default warehouse record was `null`.
     - The function naively assumed any product without a default warehouse row held all its global stock (`product.stockQuantity = 5`) in the default warehouse, and executed `await db.warehouseStock.create({ data: { warehouseId: defaultWarehouse.id, productId, quantity: 5.0 } })`.
     - This immediately duplicated the 5 units in the default warehouse, inflating total warehouse stock to 10 Pcs with a -5 Pcs variance.
  2. **Deceptive Location Stock Reporting in `getInvoiceFulfillmentInfo` (`src/lib/fulfillment.ts`)**:
     - Lines 204–206 previously contained: `else if (selectedWarehouse.isDefault) { warehouseStock = availableStock; }`.
     - When inspecting fulfillment eligibility in Quick View with the default warehouse selected, if the product had no record in `TestWH`, it returned `warehouseStock = 5` (catalog global stock) instead of 0.
     - This falsely led users/tests to believe `TestWH` possessed 5 units, enabling the fulfillment button and triggering consistency guard rejections (`difference: -5 Pcs`).
  3. **Untracked Opening Stock Fallback in Core Operations (`purchasing.ts`, `returns.ts`, `fulfillment.ts`)**:
     - Legacy provisioners assumed zero warehouse records meant catalog stock should default to `defWh`. Tracked products (`BATCH`/`SERIAL`) should never have untracked opening stock provisioned automatically.
  4. **Multi-Convention Signature Ambiguity in `confirmWarehouseStockAdjustment` (`src/lib/warehouse.ts`)**:
     - Internal argument parsing could fail to resolve an isolated test client when `clientOrOptions` was `undefined` or an options object, risking unintended fallback to `prisma/dev.db`.
- **Architectural Corrections Applied**:
  - **Dynamic Warehouse Allocation Audit in `initializeWarehouseStockFromProducts`**:
    - Queries all existing `WarehouseStock` rows across all locations for each product: `const totalAllocated = allWhStocks.reduce(...)`.
    - Computes remaining unallocated legacy stock: `Math.max(0, globalStock - totalAllocated)`.
    - For tracked products (`BATCH`/`SERIAL`), untracked opening balance is strictly 0.
    - If `unallocated > 0` for untracked products, allocates only the exact remaining delta to `defaultWarehouse`. If `unallocated <= 0`, skips creation. `SUM(WarehouseStock) == globalStock` is mathematically guaranteed.
  - **Strict Location Stock Truth in `getInvoiceFulfillmentInfo`**:
    - Default warehouse fallback to `availableStock` now strictly requires `!anyWs && !isTracked`.
    - If a product has stock in another warehouse (e.g. WH-2) or is tracked, `warehouseStock` for an unallocated facility accurately evaluates to `0`, correctly disabling fulfillment from that location.
  - **Tracked Product Guards in Provisioning Workflows**:
    - `confirmGoodsReceipt` (`purchasing.ts`), `processRestocking` (`returns.ts`), `fulfillInvoice` (`fulfillment.ts`), and `reverseInvoiceFulfillment` guarded with `(!product.trackingMode || product.trackingMode === "NONE")`.
  - **Deterministic Client Resolution via `isPrismaClientLike`**:
    - Normalized argument handling in `confirmWarehouseTransfer`, `reverseWarehouseTransfer`, `confirmWarehouseStockAdjustment`, and `reverseWarehouseStockAdjustment` to inspect object properties (`$transaction`, `$executeRaw`, model delegates). Deterministically binds the isolated test client regardless of argument position.
- **Verification & Safety Guarantees**:
  - Regression Test Suite `test_phase8_step4_4_warehouse_discrepancy_fix.ts`: **31/31 assertions passed**.
  - All existing suites passing: `test_phase8_step4_4_product_ui_fix.ts` (22/22), `test_phase8_step4_4.ts` (27/27), `test_phase8_step4_3_invoice_lifecycle_fix.ts` (24/24), `test_phase8_step4_3_fulfillment_ui_fix.ts` (23/23), `test_phase8_step4_2_final_fixes.ts` (64/64).
  - TypeScript Compilation (`npx tsc --noEmit`): **0 errors**.
  - Next.js Production Build (`npm run build`): **All 61 routes compiled with 0 errors**.
  - Active Database Safety (`prisma/dev.db`): Baseline & Final SHA256 verified byte-for-byte identical (`e1d1b51e18a8bb43094d28e7a03f4aa851b665512776455e499d71de4a0887bf`). Zero live mutations executed.
- **Live Database Repair & Synchronization Completed**: The guarded warehouse discrepancy repair was authorized and successfully executed. The single orphan `WarehouseStock` row (`cmwway8li00418sc5btug3p8r`) for `Serial Test Laptop` in `TestWH` was removed without affecting any other records. Live database inventory was verified at 100% synchronized state (`SUM(WarehouseStock) == Product.stockQuantity`, 0 variance, 0 negative stock), and invoice A00045 was subsequently fulfilled using serials `SER-TEST-001`, `SER-TEST-002`, and `SER-TEST-003` as user-confirmed.
- **Database Schema Migration Status**: The SQL migrations documented for Step 4.3 (`StockMovement.warehouseId`, `GoodsReceivingNote.warehouseId`, `SalesReturn.warehouseId`) and Step 4.4 (`Product.trackingMode`, `InventoryBatch`, `WarehouseBatchStock`, `InventorySerial`, `InventoryTrackingEvent`) have been applied to the active database (verified via table schema inspection in `prisma/dev.db`), while application code maintains defensive fallback handlers (`P2021` / `P2022`) for maximum resiliency across testing environments.

##### Step 4.4 UI Fix: Batch & Serial Warehouse Transfer and Stock Adjustment UI Controls (Complete — Fully Verified)
- **Problem Statement**:
  - In `Dashboard → Inventory → Warehouses & Multi-Location Inventory → Warehouse Transfers → New Transfer`, creating or confirming transfers for `BATCH` or `SERIAL` tracked products failed due to missing batch/serial allocation controls.
  - Backend rejected confirmation with: `Cannot transfer BATCH-tracked product "Batch Test Product". Please specify batch allocations.`
  - Existing draft transfer `WTR-00006` could not be confirmed due to missing tracking identities.
  - The same absence of batch/serial identification controls existed in the Warehouse Stock Adjustments interface.
- **Architectural Corrections & UI Implementations**:
  1. **Transfer Creation Modal (`src/app/inventory/warehouses/page.tsx`)**:
     - Product select dropdown exposes `[BATCH]` and `[SERIAL]` badges.
     - **BATCH Allocation Panel**: Displays available batches in the selected origin warehouse with lot numbers, available stock in that warehouse, and expiry dates. Provides quantity input fields for allocating stock across multiple batches. Real-time summary validator enforces exact allocation sum == transfer quantity.
     - **SERIAL Selection Panel**: Displays available serial numbers (`status: "Available"`) in the selected origin warehouse with multi-select checkboxes. Real-time summary validator enforces selected count == transfer quantity and rejects non-integer quantities for discrete count-based units.
     - Origin warehouse change handler (`handleSourceWarehouseChange`) automatically clears stale allocations and reloads available batches/serials for all products in the form.
     - Form submission constructs structured `itemTracking` dictionary with `batchAllocations` and `serialIds`.
  2. **Transfer Detail Drawer (`src/app/inventory/warehouses/page.tsx`)**:
     - For draft transfers (including existing user drafts like `WTR-00006`), displays interactive batch and serial allocation panels for each tracked item.
     - Added "Save Allocations" button: calls POST `/api/warehouses/transfers` with `{ action: "update-tracking", id, itemTracking }` to persist allocations without confirming.
     - Added validated "Confirm Transfer" button: validates that all tracked items have complete allocations matching line quantities before dispatching confirmation.
     - For confirmed/reversed transfers, displays read-only tracking summaries (batch lots and serial numbers).
  3. **Stock Adjustment Modal & Detail Drawer (`src/app/inventory/warehouses/page.tsx`)**:
     - **BATCH Tracking**: For stock increases, provides toggle between selecting existing warehouse batch or creating a new batch with explicit lot number, expiry, and supplier reference. For stock decreases, requires selecting an existing batch in the warehouse.
     - **SERIAL Tracking**: For stock increases, requires explicit unique serial numbers (no silent generation; validated count == adjustment quantity). For stock decreases, requires selecting existing Available serials.
     - Adjustment Detail drawer displays full tracking identities (batch lot numbers, serial lists).
  4. **Backend Services & API Pipelines (`src/lib/warehouse.ts`, `src/app/api/warehouses/transfers/route.ts`, `src/app/api/warehouses/adjustments/route.ts`)**:
     - `CreateTransferInput` extended with optional `confirmImmediately`, `itemTracking`, and `items[].tracking`.
     - `createWarehouseTransfer` serializes draft tracking allocations into item `notes` as JSON `{ note, tracking }`, preserving backward compatibility without database schema migrations.
     - `confirmWarehouseTransfer` accepts `itemTracking` argument and automatically falls back to reading draft tracking allocations from `notes`.
     - `updateWarehouseTransferTracking(transferId, itemTracking)` updates draft item notes without confirming.
     - `confirmWarehouseStockAdjustment` accepts `trackingOptions` and falls back to `notes` tracking.
     - `/api/warehouses/adjustments` accepts `confirm`, `confirmImmediately`, and `update-tracking` with `trackingOptions`.
- **Verification & Safety Guarantees**:
  - Dedicated UI Fix Test Suite `test_phase8_step4_4_transfer_tracking_ui_fix.ts`: **15/15 test groups (100% assertions passed)** covering:
    - BATCH warehouse availability segregation
    - Missing allocation rejection
    - Multi-batch quantity validation
    - Draft creation with tracking persistence in notes
    - Draft reopening and tracking recovery
    - Updating draft tracking via `updateWarehouseTransferTracking`
    - Transfer confirmation using saved draft tracking
    - Atomic location stock update & global stock invariant preservation
    - Transfer reversal restoring lots and serials to original warehouse
    - SERIAL count validation and immediate confirmation (`confirmImmediately: true`)
    - Duplicate line item prevention
    - NONE-mode standard product compatibility
    - Stock adjustments with BATCH tracking (Increase new/existing, Decrease)
    - Stock adjustments with explicit SERIAL numbers (no silent generation)
    - Active database zero-mutation verification
  - All existing regression suites passing:
    - `test_phase8_step4_4.ts` (**27/27 passed**)
    - `test_phase8_step4_4_product_ui_fix.ts` (**22/22 passed**)
    - `test_phase8_step4_4_warehouse_discrepancy_fix.ts` (**31/31 passed**)
    - `test_phase8_step4_3.ts` (**All tests passed**)
    - `test_phase8_step4_2.ts` (**91/91 passed**)
  - TypeScript Compilation (`npx tsc --noEmit`): **0 errors**.
  - Next.js Production Build (`npm run build`): **All 61 routes compiled with 0 errors**.
  - Active Database Safety (`prisma/dev.db`): Baseline & Final SHA256 verified byte-for-byte identical (`b0359c14c53d9b81a9789edf61c8886f0162786bca1d4defc247ac4dbfb6e639`). Zero live mutations executed.

##### Step 4.5: Operational Closure & Verification Checklist (Complete)
- **Implementation Status**: All functional layers across Steps 8.1, 8.2, 8.3, 8.4.1, 8.4.2, 8.4.3, 8.4.4, Discrepancy Fix, and UI Fix are complete and automated regression suites pass on isolated clones.
- **Previous User-Led Manual Verifications (Recorded & Preserved)**:
  - [x] Serial warehouse transfer UI: verified interactive serial selection and confirmation.
  - [x] Batch warehouse transfer UI: verified interactive batch quantity allocation and balance display.
  - [x] Invoice A00045 fulfillment: re-fulfilled with serials `SER-TEST-001`, `SER-TEST-002`, `SER-TEST-003`.
  - [x] Test dataset serial states: verified 3 dispatched serials, 2 available serials, 2 damaged serials.
  - [x] Audit trail inspection: confirmed `RECEIVE -> DISPATCH -> REVERSAL` sequence in Traceability Drawer.
- **Operational Closure Verifications (Executed & Fully Passed)**:
  - [x] **Operational Check 1 — Sales Return with RESTOCK Disposition**: Verified on isolated clone of active dataset. Returning fulfilled unit with `RESTOCK` disposition atomically transitioned serial status from `Dispatched` to `Available` in `TestWH`, incremented location warehouse stock by +1, incremented global stock by +1, and appended audit-compliant `RETURN_RESTOCK` event in `InventoryTrackingEvent`.
  - [x] **Operational Check 2 — Sales Return with DISCARD Disposition**: Verified on isolated clone of active dataset. Returning unit with `DISCARD` disposition transitioned serial status from `Dispatched` to `Damaged`, strictly preserved saleable warehouse and global inventory (zero phantom units), and appended audit-compliant `RETURN_DISCARD` event in `InventoryTrackingEvent`.
  - [x] **Operational Check 3 — Warehouse Stock Adjustment Workflow**: Verified positive batch adjustment (+2 Box to `LOT-TEST-001`), negative batch adjustment (-1 Box), crash-safe reversal cleanly compensating stock, and serial adjustment registering new serial `SER-OPTEST-999` as `Available` and retiring it to `Damaged`. Invariant `SUM(WarehouseStock) == Product.stockQuantity` verified with 0 variance across all products.
  - [x] **Operational Check 4 — Final Backup & Restore Validation**: Created pre-test backup (`refrens_pre_test_20261126_233820`) and final backup (`refrens_final_phase8_20261126_235123`) outside project directory. Tested full restore in isolated `/tmp/` location: verified all essential project files, database integrity (`PRAGMA integrity_check: ok`), foreign keys (`PRAGMA foreign_key_check: []`), and table records. Active database `prisma/dev.db` verified 100% byte-for-byte identical (SHA256: `1d04cb4f2fdf3ecc50503dbeecd98e3164b282915eb6c8417d3dde7f2a306140`). Zero mutations executed.

---

### Phase 9 — Recurring Invoice Automation & Scheduled Email Delivery (Complete)
**Goal**: Implement an enterprise-grade recurring invoice lifecycle with automated invoice generation, scheduled recurrence processing, vector PDF attachment generation, and configurable email dispatch with retry and delivery logging.

#### 1. Architectural Foundation & Recurrence Data Models
- [x] **Step 9.1: Recurrence Data Models & Prisma Schema Extension**:
  - Implemented 4 core models in `prisma/schema.prisma` with zero disruption to existing entities:
    - `RecurringInvoice`: Comprehensive recurring profile model linking `Business` and `Client`:
      - Recurrence frequencies: `DAILY`, `WEEKLY`, `BIWEEKLY`, `MONTHLY`, `QUARTERLY`, `SEMIANNUAL`, `ANNUAL`, `CUSTOM`.
      - Interval multiplier, anchor day preservation, start/end dates, max occurrences limit, and cumulative occurrences counter.
      - Next run date (`nextRunDate`), last run date (`lastRunDate`), and multi-worker lease lock (`lockExpiresAt`).
      - Profile statuses: `Active`, `Paused`, `Completed`, `Cancelled`.
      - Auto-send email delivery configuration (`autoSendEmail`, `recipientEmail`, `emailSubject`, `emailBody`).
      - Financial defaults: currency, discount type, discount value, payment terms (`paymentDueDays`), default notes, terms, and PO number.
    - `RecurringInvoiceItem`: Relational line item snapshots with `productId`, unit validation, tax rates, rates, and amounts.
    - `RecurringInvoiceOccurrence`: Transactional execution log with compound unique constraint on `idempotencyKey` (`rec_${recurringInvoiceId}_${YYYY-MM-DD}`) preventing duplicate invoices.
    - `EmailDeliveryRecord`: Pluggable email delivery audit log with unique `idempotencyKey`, provider tracking, delivery timestamps, attempt counts, and error tracking.
  - Added back-relations to `Business`, `Client`, `Invoice`, and `Product`.

#### 2. Invoice Generation & Calculation Engine Integration
- [x] **Step 9.2: Idempotent Invoice Generation Engine (`src/lib/recurring-invoices.ts`)**:
  - Full reuse of established financial computation engine (`calculateInvoiceTotals`, `validateQuantityForUnit`, `round2`) preserving exact tax and discount hierarchies.
  - Automatic collision-free invoice number generation (`generateNextInvoiceNumber`) conforming to business prefix conventions.
  - Atomic transaction guarantees: invoice generation, line item creation, occurrence log status update, and next run date calculation wrapped in `prisma.$transaction`.
  - Strict idempotency: re-running identical occurrence date detects existing `SUCCESS` occurrence and returns existing invoice without duplicate creation.
  - Payment terms due date calculation: dynamically derives `dueDate` from occurrence date + `paymentDueDays`.
  - Profile auto-completion: automatically transitions profile to `Completed` when `maxOccurrences` or `endDate` is reached.

#### 3. Scheduling & Job Execution Architecture
- [x] **Step 9.3: Reliable Scheduling & Execution Pipeline**:
  - Implemented `calculateNextOccurrenceDate` with month-end clamping (Jan 31 -> Feb 28/29 -> Mar 31) and leap-year safety without date drift.
  - Multi-worker lease locking: `lockExpiresAt` 5-minute lease mechanism prevents concurrent workers from executing the same profile.
  - Batch processor `processDueRecurringInvoices`: queries active profiles where `nextRunDate <= now`, handles catch-up policies, acquires leases, generates invoices, and invokes email delivery.
  - API processing endpoint: `GET` / `POST` `/api/recurring-invoices/process` supporting query params (`dryRun`, `now`, `profileId`).
  - Implemented `previewUpcomingOccurrences` for live calendar projection.

#### 4. Scheduled Email Delivery & Provider Abstraction
- [x] **Step 9.4: Email Dispatch Engine & Provider Integration (`src/lib/email-service.ts`)**:
  - Pluggable `EmailProvider` interface:
    - Default `MockEmailProvider`: in-memory tracking and zero external network calls for safe local and test execution.
    - Built-in extension points for SMTP and transactional email APIs.
  - High-fidelity jsPDF invoice attachment: compiles vector PDF in memory via `generateInvoicePDF` and attaches it as `Invoice_{invoiceNumber}.pdf`.
  - Delivery safeguards:
    - Opt-in sending: emails dispatched only when `autoSendEmail === true`.
    - Audit records: creates `EmailDeliveryRecord` with `PENDING`, `MOCK_SENT`, `SENT`, or `FAILED` states.
    - Independent failure boundary: email delivery failures never roll back generated invoices.
    - Manual delivery & retry: `sendInvoiceEmail` and `retryEmailDelivery` APIs.
  - API routes: `GET` / `POST` `/api/email` for delivery log inspection and manual retry.

#### 5. Management UI & User Experience
- [x] **Step 9.5: Refrens-Inspired Recurring Invoices Management Hub (`/invoices/recurring`)**:
  - Dedicated Recurring Invoices directory accessible from sidebar navigation and direct quick-button on `/invoices`:
    - Summary KPI metric cards: Active Profiles, Total Monthly Recurring Revenue (MRR), Generated Invoices Count, Email Deliveries.
    - Profile directory table: Profile Name, Client, Frequency, Amount, Next Generation Date, Status badge, Quick Actions.
    - "Process Due Now" manual execution button with live feedback.
  - Create / Edit Recurring Profile Slide-Over Drawer:
    - Client selector with autofill of email and currency.
    - Recurrence schedule builder: Frequency selector, custom interval, start date, optional end date, max occurrences.
    - Live 5-Occurrence Calendar Preview Box displaying exact future run dates.
    - Dynamic line items editor reusing catalog autocomplete, tax rates, unit validation, and instant financial totals summary.
    - Email delivery options: "Send Invoice by Email Automatically" toggle, recipient email override, subject and body templates.
  - Profile Detail Drawer:
    - Complete profile metadata, schedule parameters, and live status toggle (Pause / Resume / Cancel / Generate Next Now).
    - Occurrence History table linking directly to generated invoices with execution status badges.
    - Linked email deliveries with status badges.
  - Email Audit Log Drawer:
    - Centralized delivery log viewer showing recipient, subject, status, provider, attempts, and instant "Retry" action.

#### 6. Quality Assurance & Regression Verification
- [x] **Step 9.6: Comprehensive Test Suite & Operational QA**:
  - Created isolated automated test suite `test_phase9_recurring_invoices.ts` (8/8 test groups passed):
    - Group 1: Calendar arithmetic, leap year safety, and month-end clamping.
    - Group 2: Profile creation & financial totals calculation reuse.
    - Group 3: Occurrence generation & transactional idempotency.
    - Group 4: Occurrence limits & auto-transition to `Completed`.
    - Group 5: Multi-worker lease locking & batch processing.
    - Group 6: Email delivery dispatch, PDF attachment, audit logs, and retry.
    - Group 7: Profile updates, status transitions, recalculations, and detail queries.
    - Group 8: Active database baseline safety verification.
  - Re-verified all existing regression suites:
    - `test_phase8_step4_4_warehouse_discrepancy_fix.ts` (31/31 assertions passed).
    - `test_phase8_step4_4_product_ui_fix.ts` (22/22 assertions passed).
    - `test_phase8_step4_3_invoice_lifecycle_fix.ts` (24/24 assertions passed).
  - TypeScript type checking: `npx tsc --noEmit` passed with 0 errors.
  - Production build: `npm run build` passed with all 65 routes compiled cleanly.
  - Active database safety: `prisma/dev.db` baseline SHA-256 (`1d04cb4f2fdf3ecc50503dbeecd98e3164b282915eb6c8417d3dde7f2a306140`) verified 100% untouched.

---

## 3. Future Enhancements & Scope Considerations

- Phase 10: Advanced multi-tax compound rules (e.g., Canadian GST + PST, cascading state taxes).
- Native webhook dispatch for third-party billing notification systems (Slack, Zapier).
- Customer portal self-service for recurring subscription management.
