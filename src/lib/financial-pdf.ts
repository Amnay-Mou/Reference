import { jsPDF } from "jspdf";

export interface BusinessInfo {
  name: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  taxId?: string | null;
  currency?: string;
  logoBase64?: string | null;
}

export interface FinancialReportMeta {
  reportTitle: string;
  periodLabel: string;
  basis: "Accrual Basis" | "Cash Basis" | "Activity Ledger";
  generatedAt: string;
  currency: string;
}

/**
 * Common layout helper for financial reports
 */
function createBaseDocument(business: BusinessInfo, meta: FinancialReportMeta): {
  doc: jsPDF;
  startY: number;
  pageWidth: number;
  pageHeight: number;
  margin: number;
  contentWidth: number;
} {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;

  const purple = [125, 59, 223];
  const dark = [29, 29, 29];
  const gray = [100, 100, 100];

  // Top purple accent
  doc.setFillColor(purple[0], purple[1], purple[2]);
  doc.rect(margin, margin, contentWidth, 3, "F");

  let leftY = margin + 10;
  // Embed logo if available
  if (business.logoBase64) {
    try {
      const isJpeg = business.logoBase64.includes("image/jpeg") || business.logoBase64.includes("image/jpg");
      doc.addImage(business.logoBase64, isJpeg ? "JPEG" : "PNG", margin, leftY, 28, 12);
      leftY += 15;
    } catch {
      // ignore logo errors
    }
  }

  // Business Name
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(dark[0], dark[1], dark[2]);
  doc.text(business.name || "Amnay all", margin, leftY);
  leftY += 4.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(gray[0], gray[1], gray[2]);
  const addressLine = [business.address, business.city, business.country].filter(Boolean).join(", ");
  if (addressLine) {
    doc.text(addressLine, margin, leftY);
    leftY += 3.5;
  }
  if (business.taxId) {
    doc.text(`Tax ID / ICE: ${business.taxId}`, margin, leftY);
    leftY += 3.5;
  }

  // Right Side: Report Title & Period
  let rightY = margin + 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(purple[0], purple[1], purple[2]);
  doc.text(meta.reportTitle.toUpperCase(), pageWidth - margin, rightY, { align: "right" });
  rightY += 6;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(dark[0], dark[1], dark[2]);
  doc.text(`Period: ${meta.periodLabel}`, pageWidth - margin, rightY, { align: "right" });
  rightY += 4.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(gray[0], gray[1], gray[2]);
  doc.text(`Accounting Method: ${meta.basis}`, pageWidth - margin, rightY, { align: "right" });
  rightY += 4;
  doc.text(`Generated: ${meta.generatedAt}`, pageWidth - margin, rightY, { align: "right" });
  rightY += 4;
  doc.text(`Currency: ${meta.currency}`, pageWidth - margin, rightY, { align: "right" });
  rightY += 4;

  const startY = Math.max(leftY, rightY) + 6;

  // Thin separator
  doc.setDrawColor(220, 220, 225);
  doc.setLineWidth(0.3);
  doc.line(margin, startY - 2, pageWidth - margin, startY - 2);

  return { doc, startY, pageWidth, pageHeight, margin, contentWidth };
}

/**
 * Add footer to all pages with page numbers
 */
function addDocumentFooters(doc: jsPDF, meta: FinancialReportMeta) {
  const pageCount = doc.internal.pages.length - 1;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(140, 140, 145);

    doc.setDrawColor(230, 230, 235);
    doc.setLineWidth(0.2);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);

    doc.text(
      `Refrens Financial Reports — ${meta.reportTitle} (${meta.basis})`,
      margin,
      pageHeight - 8
    );
    doc.text(
      `Page ${i} of ${pageCount}`,
      pageWidth - margin,
      pageHeight - 8,
      { align: "right" }
    );
  }
}

// ----------------------------------------------------
// 1. PROFIT & LOSS PDF GENERATOR
// ----------------------------------------------------
export interface ProfitAndLossPDFData {
  business: BusinessInfo;
  periodLabel: string;
  basis: "Accrual Basis" | "Cash Basis";
  generatedAt: string;
  currency: string;
  income: {
    grossRevenue: number;
    discounts: number;
    taxesCollected: number;
    netRevenue: number;
  };
  expensesByCategory: { category: string; amount: number; percentage: number }[];
  totalExpenses: number;
  netProfit: number;
  profitMarginPercent: number;
}

export function generateProfitAndLossPDF(data: ProfitAndLossPDFData): jsPDF {
  const { doc, startY, margin, contentWidth, pageHeight } = createBaseDocument(
    data.business,
    {
      reportTitle: "Profit & Loss Statement",
      periodLabel: data.periodLabel,
      basis: data.basis,
      generatedAt: data.generatedAt,
      currency: data.currency,
    }
  );

  let y = startY;

  // Header Note
  doc.setFillColor(248, 249, 252);
  doc.rect(margin, y, contentWidth, 7, "F");
  doc.setFont("helvetica", "italic");
  doc.setFontSize(7.5);
  doc.setTextColor(100, 100, 110);
  doc.text(
    data.basis === "Accrual Basis"
      ? "Note: Accrual Basis recognizes revenue upon invoice creation and expenses when vendor bills are recorded."
      : "Note: Cash Basis recognizes income upon receipt of payment and expenses when payout settlements are disbursed.",
    margin + 3,
    y + 4.5
  );
  y += 11;

  // --- SECTION 1: REVENUE / INCOME ---
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(125, 59, 223);
  doc.text("1. OPERATING REVENUE (INCOME)", margin, y);
  y += 5;

  // Table Header
  doc.setFillColor(242, 240, 252);
  doc.rect(margin, y, contentWidth, 6, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(40, 40, 45);
  doc.text("Description", margin + 3, y + 4.2);
  doc.text(`Amount (${data.currency})`, margin + contentWidth - 3, y + 4.2, { align: "right" });
  y += 6;

  const incomeRows = [
    { label: "Gross Invoiced / Sales Value", amount: data.income.grossRevenue },
    { label: "Less: Customer Discounts Allowed", amount: -Math.abs(data.income.discounts) },
    { label: "Tax / VAT Included", amount: data.income.taxesCollected },
    { label: "Net Operating Revenue", amount: data.income.netRevenue, isTotal: true },
  ];

  incomeRows.forEach((row) => {
    if (row.isTotal) {
      doc.setFillColor(248, 248, 250);
      doc.rect(margin, y, contentWidth, 5.5, "F");
      doc.setFont("helvetica", "bold");
      doc.setTextColor(20, 20, 20);
    } else {
      doc.setFont("helvetica", "normal");
      doc.setTextColor(60, 60, 65);
    }
    doc.setFontSize(8);
    doc.text(row.label, margin + 3, y + 3.8);
    doc.text(
      row.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      margin + contentWidth - 3,
      y + 3.8,
      { align: "right" }
    );
    y += 5.5;
  });

  y += 6;

  // --- SECTION 2: OPERATING EXPENSES ---
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(125, 59, 223);
  doc.text("2. OPERATING EXPENSES", margin, y);
  y += 5;

  doc.setFillColor(242, 240, 252);
  doc.rect(margin, y, contentWidth, 6, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(40, 40, 45);
  doc.text("Expense Category", margin + 3, y + 4.2);
  doc.text("% of Total", margin + contentWidth - 45, y + 4.2, { align: "right" });
  doc.text(`Amount (${data.currency})`, margin + contentWidth - 3, y + 4.2, { align: "right" });
  y += 6;

  if (data.expensesByCategory.length === 0) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8);
    doc.setTextColor(100, 100, 100);
    doc.text("No expenses recorded for this period.", margin + 3, y + 4);
    y += 6;
  } else {
    data.expensesByCategory.forEach((exp, idx) => {
      if (idx % 2 === 1) {
        doc.setFillColor(252, 252, 253);
        doc.rect(margin, y, contentWidth, 5.5, "F");
      }
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(50, 50, 55);
      doc.text(exp.category || "General", margin + 3, y + 3.8);
      doc.text(`${exp.percentage.toFixed(1)}%`, margin + contentWidth - 45, y + 3.8, { align: "right" });
      doc.text(
        exp.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        margin + contentWidth - 3,
        y + 3.8,
        { align: "right" }
      );
      y += 5.5;
    });
  }

  // Total Expenses Row
  doc.setFillColor(248, 248, 250);
  doc.rect(margin, y, contentWidth, 6, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(20, 20, 20);
  doc.text("Total Operating Expenses", margin + 3, y + 4.2);
  doc.text("100.0%", margin + contentWidth - 45, y + 4.2, { align: "right" });
  doc.text(
    data.totalExpenses.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    margin + contentWidth - 3,
    y + 4.2,
    { align: "right" }
  );
  y += 9;

  // --- SECTION 3: NET PROFIT / LOSS SUMMARY CARD ---
  const isProfit = data.netProfit >= 0;
  doc.setFillColor(isProfit ? 245 : 254, isProfit ? 250 : 242, isProfit ? 247 : 242);
  doc.setDrawColor(isProfit ? 190 : 252, isProfit ? 230 : 165, isProfit ? 200 : 165);
  doc.setLineWidth(0.4);
  doc.roundedRect(margin, y, contentWidth, 16, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(isProfit ? 21 : 185, isProfit ? 128 : 28, isProfit ? 61 : 28);
  doc.text(isProfit ? "NET OPERATING PROFIT" : "NET OPERATING LOSS", margin + 5, y + 6);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(80, 80, 85);
  doc.text(`Operating Margin: ${data.profitMarginPercent.toFixed(1)}%`, margin + 5, y + 11.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(isProfit ? 21 : 185, isProfit ? 128 : 28, isProfit ? 61 : 28);
  doc.text(
    `${data.currency} ${data.netProfit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    margin + contentWidth - 5,
    y + 9.5,
    { align: "right" }
  );

  addDocumentFooters(doc, {
    reportTitle: "Profit & Loss Statement",
    periodLabel: data.periodLabel,
    basis: data.basis,
    generatedAt: data.generatedAt,
    currency: data.currency,
  });

  return doc;
}

// ----------------------------------------------------
// 2. ACCOUNTS RECEIVABLE PDF GENERATOR
// ----------------------------------------------------
export interface AccountsReceivablePDFData {
  business: BusinessInfo;
  periodLabel: string;
  generatedAt: string;
  currency: string;
  agingSummary: {
    current: number;
    days1to30: number;
    days31to60: number;
    days61to90: number;
    days90Plus: number;
    totalReceivables: number;
  };
  invoices: {
    invoiceNumber: string;
    clientName: string;
    invoiceDate: string;
    dueDate: string;
    total: number;
    paidAmount: number;
    balanceDue: number;
    daysOverdue: number;
    status: string;
  }[];
}

export function generateAccountsReceivablePDF(data: AccountsReceivablePDFData): jsPDF {
  const meta: FinancialReportMeta = {
    reportTitle: "Accounts Receivable Aging Report",
    periodLabel: data.periodLabel,
    basis: "Accrual Basis",
    generatedAt: data.generatedAt,
    currency: data.currency,
  };

  const { doc, startY, margin, contentWidth, pageHeight, pageWidth } = createBaseDocument(
    data.business,
    meta
  );

  let y = startY;

  // Summary Aging Bar
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(125, 59, 223);
  doc.text("AGING SUMMARY BREAKDOWN", margin, y);
  y += 4;

  const colW = contentWidth / 5;
  const agingCols = [
    { label: "Current (Not Due)", val: data.agingSummary.current },
    { label: "1 - 30 Days Overdue", val: data.agingSummary.days1to30 },
    { label: "31 - 60 Days Overdue", val: data.agingSummary.days31to60 },
    { label: "61 - 90 Days Overdue", val: data.agingSummary.days61to90 },
    { label: "90+ Days Overdue", val: data.agingSummary.days90Plus },
  ];

  agingCols.forEach((col, idx) => {
    const x = margin + idx * colW;
    doc.setFillColor(247, 248, 252);
    doc.setDrawColor(225, 226, 235);
    doc.setLineWidth(0.2);
    doc.rect(x, y, colW - 1.5, 12, "FD");

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 100, 110);
    doc.text(col.label, x + (colW - 1.5) / 2, y + 4, { align: "center" });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(25, 25, 30);
    doc.text(
      `${data.currency} ${col.val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      x + (colW - 1.5) / 2,
      y + 9,
      { align: "center" }
    );
  });

  y += 16;

  // Table of Invoices
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(125, 59, 223);
  doc.text(`OUTSTANDING INVOICE LEDGER (TOTAL: ${data.currency} ${data.agingSummary.totalReceivables.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`, margin, y);
  y += 4.5;

  const renderTableHeader = (currY: number) => {
    doc.setFillColor(242, 240, 252);
    doc.rect(margin, currY, contentWidth, 6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(40, 40, 45);
    doc.text("Invoice #", margin + 2, currY + 4.2);
    doc.text("Client Name", margin + 24, currY + 4.2);
    doc.text("Due Date", margin + 74, currY + 4.2);
    doc.text("Total", margin + 104, currY + 4.2, { align: "right" });
    doc.text("Paid", margin + 128, currY + 4.2, { align: "right" });
    doc.text("Balance Due", margin + 158, currY + 4.2, { align: "right" });
    doc.text("Overdue", margin + contentWidth - 2, currY + 4.2, { align: "right" });
    return currY + 6;
  };

  y = renderTableHeader(y);

  data.invoices.forEach((inv, idx) => {
    if (y > pageHeight - 20) {
      doc.addPage();
      y = margin + 10;
      y = renderTableHeader(y);
    }

    if (idx % 2 === 1) {
      doc.setFillColor(252, 252, 253);
      doc.rect(margin, y, contentWidth, 5.5, "F");
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(50, 50, 55);

    doc.text(inv.invoiceNumber, margin + 2, y + 3.8);
    doc.text(inv.clientName.length > 25 ? inv.clientName.slice(0, 24) + "…" : inv.clientName, margin + 24, y + 3.8);
    doc.text(new Date(inv.dueDate).toLocaleDateString(), margin + 74, y + 3.8);
    doc.text(inv.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), margin + 104, y + 3.8, { align: "right" });
    doc.text(inv.paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), margin + 128, y + 3.8, { align: "right" });

    doc.setFont("helvetica", "bold");
    doc.text(inv.balanceDue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), margin + 158, y + 3.8, { align: "right" });
    doc.setFont("helvetica", "normal");

    const overdueLabel = inv.daysOverdue > 0 ? `${inv.daysOverdue}d` : "Current";
    doc.text(overdueLabel, margin + contentWidth - 2, y + 3.8, { align: "right" });

    y += 5.5;
  });

  addDocumentFooters(doc, meta);
  return doc;
}

// ----------------------------------------------------
// 3. ACCOUNTS PAYABLE PDF GENERATOR
// ----------------------------------------------------
export interface AccountsPayablePDFData {
  business: BusinessInfo;
  periodLabel: string;
  generatedAt: string;
  currency: string;
  totalPayable: number;
  totalPaid: number;
  expenses: {
    expenseNumber: string;
    vendorName: string;
    category: string;
    expenseDate: string;
    totalAmount: number;
    paidAmount: number;
    balanceDue: number;
    status: string;
  }[];
}

export function generateAccountsPayablePDF(data: AccountsPayablePDFData): jsPDF {
  const meta: FinancialReportMeta = {
    reportTitle: "Accounts Payable Report",
    periodLabel: data.periodLabel,
    basis: "Accrual Basis",
    generatedAt: data.generatedAt,
    currency: data.currency,
  };

  const { doc, startY, margin, contentWidth, pageHeight } = createBaseDocument(
    data.business,
    meta
  );

  let y = startY;

  // Header Summary Cards
  const colW = contentWidth / 2 - 2;
  // Box 1: Total Outstanding
  doc.setFillColor(254, 243, 242);
  doc.setDrawColor(254, 205, 202);
  doc.roundedRect(margin, y, colW, 14, 2, 2, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(155, 28, 28);
  doc.text("TOTAL OUTSTANDING PAYABLES", margin + 4, y + 5);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text(`${data.currency} ${data.totalPayable.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, margin + 4, y + 10.5);

  // Box 2: Total Settled to Date
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(187, 247, 208);
  doc.roundedRect(margin + colW + 4, y, colW, 14, 2, 2, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(22, 101, 52);
  doc.text("TOTAL SETTLED VENDOR DISBURSEMENTS", margin + colW + 8, y + 5);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text(`${data.currency} ${data.totalPaid.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, margin + colW + 8, y + 10.5);

  y += 18;

  const renderTableHeader = (currY: number) => {
    doc.setFillColor(242, 240, 252);
    doc.rect(margin, currY, contentWidth, 6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(40, 40, 45);
    doc.text("Bill Ref #", margin + 2, currY + 4.2);
    doc.text("Vendor / Payee", margin + 26, currY + 4.2);
    doc.text("Category", margin + 70, currY + 4.2);
    doc.text("Bill Date", margin + 106, currY + 4.2);
    doc.text("Total", margin + 130, currY + 4.2, { align: "right" });
    doc.text("Paid", margin + 152, currY + 4.2, { align: "right" });
    doc.text("Balance Due", margin + contentWidth - 2, currY + 4.2, { align: "right" });
    return currY + 6;
  };

  y = renderTableHeader(y);

  data.expenses.forEach((exp, idx) => {
    if (y > pageHeight - 20) {
      doc.addPage();
      y = margin + 10;
      y = renderTableHeader(y);
    }

    if (idx % 2 === 1) {
      doc.setFillColor(252, 252, 253);
      doc.rect(margin, y, contentWidth, 5.5, "F");
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(50, 50, 55);

    doc.text(exp.expenseNumber || "EXP", margin + 2, y + 3.8);
    doc.text((exp.vendorName || "Vendor").slice(0, 22), margin + 26, y + 3.8);
    doc.text((exp.category || "General").slice(0, 18), margin + 70, y + 3.8);
    doc.text(new Date(exp.expenseDate).toLocaleDateString(), margin + 106, y + 3.8);
    doc.text(exp.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), margin + 130, y + 3.8, { align: "right" });
    doc.text(exp.paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), margin + 152, y + 3.8, { align: "right" });

    doc.setFont("helvetica", "bold");
    doc.text(exp.balanceDue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), margin + contentWidth - 2, y + 3.8, { align: "right" });

    y += 5.5;
  });

  addDocumentFooters(doc, meta);
  return doc;
}

// ----------------------------------------------------
// 4. CASH FLOW PDF GENERATOR
// ----------------------------------------------------
export interface CashFlowPDFData {
  business: BusinessInfo;
  periodLabel: string;
  generatedAt: string;
  currency: string;
  totalInflows: number;
  totalOutflows: number;
  netCashFlow: number;
  inflowsByMethod: { method: string; amount: number }[];
  outflowsByMethod: { method: string; amount: number }[];
  transactions: {
    date: string;
    type: "INFLOW" | "OUTFLOW";
    reference: string;
    contact: string;
    method: string;
    amount: number;
  }[];
}

export function generateCashFlowPDF(data: CashFlowPDFData): jsPDF {
  const meta: FinancialReportMeta = {
    reportTitle: "Cash Flow Statement",
    periodLabel: data.periodLabel,
    basis: "Cash Basis",
    generatedAt: data.generatedAt,
    currency: data.currency,
  };

  const { doc, startY, margin, contentWidth, pageHeight } = createBaseDocument(
    data.business,
    meta
  );

  let y = startY;

  // 3 Summary Cards: Inflow, Outflow, Net
  const cardW = contentWidth / 3 - 2;

  // Inflow Card
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(187, 247, 208);
  doc.roundedRect(margin, y, cardW, 14, 2, 2, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(22, 101, 52);
  doc.text("TOTAL CASH INFLOWS", margin + 3, y + 4.5);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text(`+${data.currency} ${data.totalInflows.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, margin + 3, y + 10);

  // Outflow Card
  doc.setFillColor(254, 242, 242);
  doc.setDrawColor(254, 202, 202);
  doc.roundedRect(margin + cardW + 3, y, cardW, 14, 2, 2, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(185, 28, 28);
  doc.text("TOTAL CASH OUTFLOWS", margin + cardW + 6, y + 4.5);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text(`-${data.currency} ${data.totalOutflows.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, margin + cardW + 6, y + 10);

  // Net Cashflow Card
  const isNetPositive = data.netCashFlow >= 0;
  doc.setFillColor(isNetPositive ? 245 : 255, isNetPositive ? 243 : 241, isNetPositive ? 255 : 242);
  doc.setDrawColor(125, 59, 223);
  doc.roundedRect(margin + (cardW + 3) * 2, y, cardW, 14, 2, 2, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(109, 40, 217);
  doc.text("NET CASH MOVEMENT", margin + (cardW + 3) * 2 + 3, y + 4.5);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text(`${data.currency} ${data.netCashFlow.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, margin + (cardW + 3) * 2 + 3, y + 10);

  y += 18;

  // Recent Cash Transactions Table
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(125, 59, 223);
  doc.text("CASH MOVEMENTS CHRONOLOGY", margin, y);
  y += 4;

  const renderTableHeader = (currY: number) => {
    doc.setFillColor(242, 240, 252);
    doc.rect(margin, currY, contentWidth, 6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(40, 40, 45);
    doc.text("Date", margin + 2, currY + 4.2);
    doc.text("Flow", margin + 22, currY + 4.2);
    doc.text("Receipt / Ref", margin + 44, currY + 4.2);
    doc.text("Client / Vendor", margin + 76, currY + 4.2);
    doc.text("Payment Method", margin + 120, currY + 4.2);
    doc.text("Amount", margin + contentWidth - 2, currY + 4.2, { align: "right" });
    return currY + 6;
  };

  y = renderTableHeader(y);

  data.transactions.forEach((tx, idx) => {
    if (y > pageHeight - 20) {
      doc.addPage();
      y = margin + 10;
      y = renderTableHeader(y);
    }

    if (idx % 2 === 1) {
      doc.setFillColor(252, 252, 253);
      doc.rect(margin, y, contentWidth, 5.5, "F");
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(50, 50, 55);

    doc.text(new Date(tx.date).toLocaleDateString(), margin + 2, y + 3.8);

    // Flow badge
    if (tx.type === "INFLOW") {
      doc.setTextColor(22, 101, 52);
      doc.text("Inflow", margin + 22, y + 3.8);
    } else {
      doc.setTextColor(185, 28, 28);
      doc.text("Outflow", margin + 22, y + 3.8);
    }

    doc.setTextColor(50, 50, 55);
    doc.text(tx.reference, margin + 44, y + 3.8);
    doc.text((tx.contact || "N/A").slice(0, 22), margin + 76, y + 3.8);
    doc.text(tx.method || "Bank Transfer", margin + 120, y + 3.8);

    doc.setFont("helvetica", "bold");
    if (tx.type === "INFLOW") {
      doc.setTextColor(22, 101, 52);
      doc.text(`+${tx.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, margin + contentWidth - 2, y + 3.8, { align: "right" });
    } else {
      doc.setTextColor(185, 28, 28);
      doc.text(`-${tx.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, margin + contentWidth - 2, y + 3.8, { align: "right" });
    }

    y += 5.5;
  });

  addDocumentFooters(doc, meta);
  return doc;
}

// ----------------------------------------------------
// 5. TRANSACTION LEDGER PDF GENERATOR
// ----------------------------------------------------
export interface TransactionLedgerPDFData {
  business: BusinessInfo;
  periodLabel: string;
  generatedAt: string;
  currency: string;
  totalDebits: number;
  totalCredits: number;
  entries: {
    date: string;
    docType: string;
    reference: string;
    contact: string;
    description: string;
    amount: number;
    direction: "DEBIT" | "CREDIT";
    status: string;
  }[];
}

export function generateTransactionLedgerPDF(data: TransactionLedgerPDFData): jsPDF {
  const meta: FinancialReportMeta = {
    reportTitle: "General Transaction Ledger",
    periodLabel: data.periodLabel,
    basis: "Activity Ledger",
    generatedAt: data.generatedAt,
    currency: data.currency,
  };

  const { doc, startY, margin, contentWidth, pageHeight } = createBaseDocument(
    data.business,
    meta
  );

  let y = startY;

  const renderTableHeader = (currY: number) => {
    doc.setFillColor(242, 240, 252);
    doc.rect(margin, currY, contentWidth, 6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(40, 40, 45);
    doc.text("Date", margin + 2, currY + 4.2);
    doc.text("Document", margin + 22, currY + 4.2);
    doc.text("Reference", margin + 50, currY + 4.2);
    doc.text("Entity / Contact", margin + 76, currY + 4.2);
    doc.text("Description", margin + 114, currY + 4.2);
    doc.text("Debit (+)", margin + 152, currY + 4.2, { align: "right" });
    doc.text("Credit (-)", margin + contentWidth - 2, currY + 4.2, { align: "right" });
    return currY + 6;
  };

  y = renderTableHeader(y);

  data.entries.forEach((entry, idx) => {
    if (y > pageHeight - 20) {
      doc.addPage();
      y = margin + 10;
      y = renderTableHeader(y);
    }

    if (idx % 2 === 1) {
      doc.setFillColor(252, 252, 253);
      doc.rect(margin, y, contentWidth, 5.5, "F");
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(50, 50, 55);

    doc.text(new Date(entry.date).toLocaleDateString(), margin + 2, y + 3.8);
    doc.text(entry.docType, margin + 22, y + 3.8);
    doc.text(entry.reference, margin + 50, y + 3.8);
    doc.text(entry.contact.slice(0, 18), margin + 76, y + 3.8);
    doc.text(entry.description.slice(0, 20), margin + 114, y + 3.8);

    if (entry.direction === "DEBIT") {
      doc.setTextColor(22, 101, 52);
      doc.text(
        entry.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        margin + 152,
        y + 3.8,
        { align: "right" }
      );
      doc.setTextColor(150, 150, 150);
      doc.text("-", margin + contentWidth - 2, y + 3.8, { align: "right" });
    } else {
      doc.setTextColor(150, 150, 150);
      doc.text("-", margin + 152, y + 3.8, { align: "right" });
      doc.setTextColor(185, 28, 28);
      doc.text(
        entry.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        margin + contentWidth - 2,
        y + 3.8,
        { align: "right" }
      );
    }

    y += 5.5;
  });

  addDocumentFooters(doc, meta);
  return doc;
}
