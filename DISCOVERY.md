# Refrens Web Application Reconstruction — Discovery & Inspection Report

**Reference Application**: `https://www.refrens.com/app/amnay-all`  
**Workspace**: `/home/amnay/refrens-reconstruction`  
**Inspection Date**: October 21, 2026  
**Inspection Mode**: Read-only browser inspection via Playwright & REA MCP (CDP on loopback port 9222).

---

## 1. Executive Summary

This document captures the reverse-engineered visual layout, navigation hierarchy, component patterns, field models, validation rules, and workflows of the Refrens web application for the workspace `amnay-all`.

### Key Discovery Highlights
- **Primary Domain**: Business operations, sales invoicing, quotation lifecycle, client/vendor management, expense tracking, and financial bookkeeping.
- **Observed User Tier**: **Basic Plan** (active).
  - Fully accessible: Dashboard, Invoices, Quotations, Proforma Invoices, Clients & Prospects, Vendors & Suppliers, Purchases & Expenses, Payment Receipts, Payout Receipts, Delivery Challans, Credit Notes, Debit Notes, and Business Settings.
  - Gated / Paywalled: Advanced Accounting (Chart of Accounts, General Ledger, Balance Sheet, P&L, Trial Balance), Advanced Inventory (Warehouses, Stock Valuation), and Advanced CRM Automations (Pipelines require a Premium trial upgrade).
- **Safety Compliance**: Inspection was strictly passive/read-only. No transactions were submitted, no data was mutated, and no passwords, session tokens, or confidential records were extracted.

---

## 2. Tooling & Automation Environment

- **Browser Automation**: Playwright connected to Chrome instance via loopback Chrome DevTools Protocol (`http://127.0.0.1:9222`).
- **REA Tools Evaluated**:
  - `list_browser_targets`: Successfully cataloged active browser page targets and origin mappings (`https://www.refrens.com`).
  - `inspect_web_page`: Passively collected DOM trees, accessibility trees, and resource inventories.
  - Supplemental Playwright scripts executed targeted, non-destructive queries on DOM structures, computed styles, form models, and action handlers.
- **Safety Guardrails**: Isolated browser data directory (`.browser-data`) used; existing system Firefox installations and user profiles remained completely untouched.

---

## 3. Design Tokens & UI Architecture

### 3.1 Color Palette
| Token | Computed Value | Hex Equivalent | Usage |
| :--- | :--- | :--- | :--- |
| **Brand Primary** | `rgb(125, 59, 223)` | `#7D3BDF` | Primary action buttons, active navigation indicators, key highlights |
| **Brand Dark / Topbar** | `rgb(105, 50, 187)` | `#6932BB` | Top global search bar background, premium accents |
| **Accent / CTA** | `rgb(230, 0, 123)` | `#E6007B` | "Book A Demo", promotional banners |
| **Text Primary** | `rgb(29, 29, 29)` | `#1D1D1D` | Headings, primary body typography |
| **Text Secondary** | `rgb(100, 100, 100)` | `#646464` | Subtitles, helper text, table column headers |
| **Text Muted** | `rgb(140, 140, 140)` | `#8C8C8C` | Placeholders, inactive icons |
| **Border Neutral** | `rgb(224, 224, 226)` | `#E0E0E2` | Card borders, input field borders, table row dividers |
| **Border Light** | `rgb(241, 241, 242)` | `#F1F1F2` | Subtle separators, pill borders |
| **Surface White** | `rgb(255, 255, 255)` | `#FFFFFF` | Main card background, sidebar background, modals |
| **Surface Alt / Canvas**| `rgb(248, 249, 251)` | `#F8F9FB` | App background, inactive input background |

### 3.2 Typography
- **Font Stack**: `Inter, saudi_riyal, "Helvetica Neue", Helvetica, Roboto, Arial, sans-serif`
- **Sizes**:
  - `12px`: Badges, helper text, table cell metadata
  - `14px`: Standard body, input fields, navigation links, table rows, button labels
  - `16px`: Section headers, subheadings, modal titles
  - `20px` - `24px`: Page titles, metric card values
- **Weights**:
  - `400` (Regular): Body copy, inputs
  - `500` (Medium): Navigation items, buttons, table headers
  - `600` (Semi-bold): Metric numbers, card titles, section headings

### 3.3 Component Layout Patterns
- **Sidebar**:
  - Fixed left-hand vertical navigation (`240px` - `260px` width)
  - Business profile switcher & plan badge at the top
  - Multi-level collapsible accordion menus for groups (Sales, Purchases, Accounting, Inventory)
  - Footer actions: "Invite Team Members", Quick support links
- **Top Bar**:
  - Global Search with shortcut indicator (`Search… Ctrl K`)
  - Account Manager badge ("Meet Vivek")
  - Notifications / announcement counter
  - "Start Premium Trial" pill button
  - Setup progress indicator (`0/5 Set up your business`)
- **Main Viewport**:
  - Breadcrumbs & Page Header with primary action button aligned right (e.g., "Create New Invoice")
  - Filter and search toolbar above data tables
  - Dynamic sliding drawer panels for contextual creation (e.g., "Add New Client", "Add Contact")

---

## 4. Discovered Navigation & Module Hierarchy

```mermaid
graph TD
    App[Refrens App Shell] --> Dash[Dashboard]
    App --> Contacts[Contacts Directory]
    App --> Sales[Sales & Invoices]
    App --> Purchases[Purchases & Expenses]
    App --> Accounting[Accounting - Gated]
    App --> CRM[Sales CRM & Leads - Gated]
    App --> Inventory[Products & Inventory - Gated]
    App --> Settings[Business Settings]

    Sales --> Clients[Clients & Prospects]
    Sales --> Quotes[Quotation & Estimates]
    Sales --> Proforma[Proforma Invoices]
    Sales --> Invoices[Invoices]
    Sales --> Receipts[Payment Receipts]
    Sales --> SalesOrders[Sales Orders]
    Sales --> Delivery[Delivery Challans]
    Sales --> CreditNotes[Credit Notes]

    Purchases --> Vendors[Vendors & Suppliers]
    Purchases --> Expenses[Purchases & Expenses]
    Purchases --> Payouts[Payout Receipts]
    Purchases --> PO[Purchase Orders]
    Purchases --> DebitNotes[Debit Notes]
```

---

## 5. Detailed Module Specifications

### 5.1 Dashboard (`/app/amnay-all`)
- **Key Metrics & KPI Cards**:
  - Receivables / Total Sales (Amount, Currency MAD/USD/INR)
  - Total Outstanding / Overdue
  - Spends / Payables
  - Quick Activity Cards ("New Invoices - Bill your clients in a few clicks", "Record a spend", "Add a lead")
- **Setup Onboarding Tracker**:
  - Step counter (0/5 completed)
  - Business Profile Setup, Bank Account Setup, First Invoice Creation

### 5.2 Invoices Module (`/app/amnay-all/invoices`)
#### List View
- **Table Headers**:
  - Checkbox (Bulk selection)
  - Expand Line Items
  - Relation
  - Document Type
  - Document No. (e.g. `A00001`)
  - Date
  - Client / Vendor
  - Amount
  - Currency
  - Status (`Draft`, `Sent`, `Partially Paid`, `Paid`, `Overdue`, `Cancelled`)
- **Action Toolbar**:
  - "Create your first invoice" (Primary CTA)
  - "Upload Invoices"
  - "Download CSV"
  - Search and Date Range filter

#### Invoice Editor (`/app/amnay-all/invoices/new`)
1. **Document Metadata**:
   - `invoiceNumber`: Auto-incrementing string (e.g. `A00001`), user-editable
   - `purchaseOrderNumber`: PO reference (optional string)
   - `invoiceDate`: Date picker (defaults to today's date)
   - `dueDate`: Date picker (defaults to +15 days)
   - `Add Subtitle`: Optional document subtitle
   - `Add Custom Fields`: Key-value custom metadata
2. **Business Details ("Billed By")**:
   - Company Logo: File upload (PNG/JPEG up to 1080x1080px)
   - Business Name, Address, Tax Number (GSTIN/VAT/EIN), Contact Phone & Email
3. **Client Details ("Billed To")**:
   - Client Selector dropdown with instant "Add New Client" drawer
   - Shipping Address toggle (`showShippedTo`)
   - Contact Person linking ("Link Contact", "Create New Contact")
4. **Line Items Grid**:
   - Columns:
     - `items[i].name`: Description / Item title
     - `items[i].hsnSac`: Code (optional)
     - `items[i].quantity`: Numeric (default `1`)
     - `items[i].unit`: Dropdown or text (e.g. `Hours`, `Nos`, `Pcs`, `Kg`, `Days`)
     - `items[i].rate`: Unit price (default `0`)
     - `items[i].gstRate`: Tax percentage (e.g. `0%`, `5%`, `12%`, `18%`, `28%` or custom VAT)
     - `items[i].editamount`: Calculated pre-tax amount (`quantity * rate`)
     - `items[i].edittotal`: Calculated line total (`editamount + tax`)
     - `items[i].images`: Optional line-item attachment
   - Controls:
     - "Add New Line" button
     - "Add New Group" button (grouping related line items under section headers)
     - Drag-and-drop row reordering
5. **Totals & Calculations Section**:
   - Subtotal
   - "Add Discounts": Percentage or flat deduction
   - "Add Additional Charges": Shipping, packaging, handling fees
   - Tax Breakdown (CGST/SGST/IGST or unified VAT)
   - Rounding Off adjustment
   - Grand Total in selected currency (auto-derived)
6. **Payment & Footer Settings**:
   - Bank Account Selector ("Add Bank Account" with Account Name, Number, IFSC/IBAN/Swift, UPI)
   - Terms & Conditions: Rich text editor / preset templates
   - Customer Notes: Notes visible on invoice
   - Digital Signature / Authorized Signatory: Image upload or typed name
   - File Attachments
7. **Actions**:
   - "Save As Draft"
   - "Save & Continue"
   - "Save & Create New"
   - PDF Preview & Print Layout

### 5.3 Quotations & Estimates (`/app/amnay-all/quotations`)
- Mirrors the Invoice creation workflow with quotation-specific statuses:
  - Status pipeline: `Draft` $\rightarrow$ `Sent` $\rightarrow$ `Viewed` $\rightarrow$ `Accepted` $\rightarrow$ `Rejected` $\rightarrow$ `Converted`.
- One-click action to convert an accepted quotation directly into an Invoice.

### 5.4 Clients & Prospects (`/app/amnay-all/clients`)
- **Table Headers**:
  - `Logo`, `Name`, `Industry`, `Phone`, `Email`, `Country`, `Client Currency`, `Status`, `Last Communication Date`
- **"Add Client" Drawer Fields**:
  - **Basic Info**: Contact Name (First Name, Last Name, Salutation), Company Name, Display Name
  - **Contact Information**: Email, Secondary Email, Phone, Secondary Phone
  - **Billing & Shipping Address**: Country, State/Province, District, City/Town, Building, Street, Postal Code/Zip Code
  - **Tax & Legal Identities**: PAN Number, Aadhaar Number, Tax/VAT Number, Passport Number
  - **Social Profiles**: LinkedIn, X (Twitter), Facebook, Instagram, GitHub
  - **Currency & Terms**: Preferred currency (e.g. `MAD`, `USD`, `EUR`, `INR`), Default payment terms

### 5.5 Purchases & Expenses (`/app/amnay-all/expenditures`)
- **Table Headers**: Checkbox, Expand Line Items, Relation, Document Type, Document No., Date, Vendor, Amount, Currency, Status.
- **Record Expense Drawer / Form**:
  - Expense Category (e.g., Office Supplies, Software Subscriptions, Rent, Travel, Utilities)
  - Vendor selector (links to Vendors directory)
  - Amount & Currency
  - Date & Payment Mode (Cash, Bank Transfer, Credit Card)
  - Receipt upload (PDF, PNG, JPG)
  - Tax deductibility / Input Tax Credit tag

### 5.6 Vendors & Suppliers (`/app/amnay-all/vendors`)
- Equivalent structure to Clients directory, tailored for vendor payable accounts, supply items, and payout records.

---

## 6. Access Limitations & Scope Boundaries

During passive exploration of `/app/amnay-all`, the following plan restrictions were identified:
1. **Accounting Sub-modules** (`/app/amnay-all/accounts/*`):
   - Chart of Accounts, Ledgers, Voucher Books, Balance Sheet, Trial Balance, P&L Statement require an active **Premium Plan** or trial.
2. **Advanced Inventory** (`/app/amnay-all/inventory/*`):
   - Warehouses, Batch Expiry Tracking, and Stock Valuation reports prompt for "Start my free trial!".
3. **Advanced Workflows & Automation** (`/app/amnay-all/workflows/*`):
   - Advanced multi-step approval workflows prompt for trial activation.

### Scope for Reconstruction
The reconstructed application will focus on creating a **complete, independent, production-grade business management system** encompassing all core accessible features (Dashboard, Invoices, Quotations, Clients, Vendors, Expenses, Receipts, Settings) and building a clean, extensible foundation for inventory and ledger accounting.

---

## 7. Next Recommended Development Step

Proceed with **Phase 2: Project Scaffolding & Design System Implementation**, setting up a modern Next.js / TypeScript / Tailwind CSS architecture matching Refrens's layout, color tokens, and navigation drawer shell.
