import { jsPDF } from "jspdf";

export interface InvoicePDFData {
  invoiceNumber: string;
  poNumber?: string | null;
  invoiceDate: string | Date;
  dueDate: string | Date;
  status: string;
  currency: string;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  notes?: string | null;
  terms?: string | null;
  business: {
    name: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
    logoUrl?: string | null;
    logoBase64?: string | null;
    bankDetails?: string | null;
    taxLabel?: string | null;
  };
  client: {
    name: string;
    contactPerson?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
  };
  items: {
    description: string;
    quantity: number;
    unit: string;
    rate: number;
    taxRate: number;
    discount?: number;
    amount: number;
  }[];
}

export interface QuotationPDFData {
  quotationNumber: string;
  quotationDate: string | Date;
  validUntil: string | Date;
  status: string;
  currency: string;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  notes?: string | null;
  terms?: string | null;
  business: {
    name: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
    logoUrl?: string | null;
    logoBase64?: string | null;
    bankDetails?: string | null;
    taxLabel?: string | null;
  };
  client: {
    name: string;
    contactPerson?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
  };
  items: {
    description: string;
    quantity: number;
    unit: string;
    rate: number;
    taxRate: number;
    discount?: number;
    amount: number;
  }[];
}

export interface CreditNotePDFData {
  creditNoteNumber: string;
  invoiceNumber: string;
  creditNoteDate: string | Date;
  status: string;
  currency: string;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  reason?: string | null;
  notes?: string | null;
  business: {
    name: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
    logoUrl?: string | null;
    logoBase64?: string | null;
    bankDetails?: string | null;
    taxLabel?: string | null;
  };
  client: {
    name: string;
    contactPerson?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
  };
  items: {
    description: string;
    quantity: number;
    unit: string;
    rate: number;
    taxRate: number;
    discount?: number;
    amount: number;
  }[];
}

export interface PurchaseOrderPDFData {
  orderNumber: string;
  orderDate: string | Date;
  expectedDeliveryDate?: string | Date | null;
  supplierReference?: string | null;
  status: string;
  currency: string;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  notes?: string | null;
  terms?: string | null;
  business: {
    name: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
    logoUrl?: string | null;
    logoBase64?: string | null;
    bankDetails?: string | null;
    taxLabel?: string | null;
  };
  vendor: {
    name: string;
    contactPerson?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
  };
  deliveryAddress?: string | null;
  items: {
    description: string;
    quantity: number;
    unit?: string;
    rate: number;
    taxRate: number;
    discount?: number;
    amount: number;
  }[];
}

interface CommonDocumentPDFConfig {
  docTitle: string;
  docNumberLabel: string;
  docNumber: string;
  poNumber?: string | null;
  referenceLabel?: string | null;
  referenceValue?: string | null;
  dateLabel: string;
  dateValue: string | Date;
  secondDateLabel?: string | null;
  secondDateValue?: string | Date | null;
  status: string;
  currency: string;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  totalLabel: string;
  notes?: string | null;
  terms?: string | null;
  showPaymentInstructions?: boolean;
  business: {
    name: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
    logoUrl?: string | null;
    logoBase64?: string | null;
    bankDetails?: string | null;
    taxLabel?: string | null;
  };
  client: {
    name: string;
    contactPerson?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
  };
  clientBoxTitle: string;
  items: {
    description: string;
    quantity: number;
    unit?: string;
    rate: number;
    taxRate: number;
    discount?: number;
    amount: number;
  }[];
  footerPrefix: string;
}

function renderDocumentPDF(config: CommonDocumentPDFConfig): jsPDF {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;

  // Refrens Branding Palette
  const purple = [125, 59, 223];
  const dark = [29, 29, 29];
  const gray = [100, 100, 100];
  const lightBg = [248, 249, 251];
  const borderCol = [224, 224, 226];

  let y = margin;

  // 1. Top Decorative Brand Accent Bar
  doc.setFillColor(purple[0], purple[1], purple[2]);
  doc.rect(margin, y, contentWidth, 3, "F");

  // 2. Header Section: Independent Left and Right Columns
  const headerTopY = margin + 12;
  let leftY = headerTopY;

  // 2.1 Logo on Left (if available)
  const logoData =
    config.business.logoBase64 ||
    (config.business.logoUrl?.startsWith("data:") ? config.business.logoUrl : null);

  if (logoData) {
    try {
      const isJpeg = logoData.includes("image/jpeg") || logoData.includes("image/jpg");
      doc.addImage(logoData, isJpeg ? "JPEG" : "PNG", margin, leftY, 32, 14);
      leftY += 17;
    } catch (e) {
      console.warn("Could not embed business logo into PDF:", e);
    }
  }

  // 2.2 Business Details on Left
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(dark[0], dark[1], dark[2]);
  doc.text(config.business.name || "Amnay all", margin, leftY);
  leftY += 5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(gray[0], gray[1], gray[2]);

  if (config.business.address) {
    doc.text(config.business.address, margin, leftY);
    leftY += 4;
  }
  const cityCountry = [config.business.city, config.business.country].filter(Boolean).join(", ");
  if (cityCountry) {
    doc.text(cityCountry, margin, leftY);
    leftY += 4;
  }
  if (config.business.taxId) {
    doc.text(`Tax ID: ${config.business.taxId}`, margin, leftY);
    leftY += 4;
  }
  if (config.business.email) {
    doc.text(`Email: ${config.business.email}`, margin, leftY);
    leftY += 4;
  }
  if (config.business.phone) {
    doc.text(`Phone: ${config.business.phone}`, margin, leftY);
    leftY += 4;
  }

  // Helper for resilient date formatting
  function formatSafeDate(val?: string | Date | null): string | null {
    if (!val) return null;
    const d = val instanceof Date ? val : new Date(val);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleDateString();
  }

  // 2.3 Document Metadata on Right Side
  let rightY = headerTopY;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(purple[0], purple[1], purple[2]);
  doc.text(config.docTitle, pageWidth - margin, rightY, { align: "right" });
  rightY += 7.5;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(dark[0], dark[1], dark[2]);
  doc.text(`${config.docNumberLabel}: ${config.docNumber}`, pageWidth - margin, rightY, {
    align: "right",
  });
  rightY += 4.5;

  const refValue = config.referenceValue ?? config.poNumber;
  if (refValue) {
    const refLabel = config.referenceLabel || "PO Number";
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(dark[0], dark[1], dark[2]);
    doc.text(`${refLabel}: ${refValue}`, pageWidth - margin, rightY, { align: "right" });
    rightY += 4.5;
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(dark[0], dark[1], dark[2]);

  const dateStr = formatSafeDate(config.dateValue) || new Date().toLocaleDateString();
  doc.text(`${config.dateLabel}: ${dateStr}`, pageWidth - margin, rightY, { align: "right" });
  rightY += 4.5;

  if (config.secondDateLabel && config.secondDateValue) {
    const secondDateStr = formatSafeDate(config.secondDateValue);
    if (secondDateStr) {
      doc.text(`${config.secondDateLabel}: ${secondDateStr}`, pageWidth - margin, rightY, {
        align: "right",
      });
      rightY += 4.5;
    }
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(purple[0], purple[1], purple[2]);
  doc.text(`Status: ${config.status.toUpperCase()}`, pageWidth - margin, rightY, {
    align: "right",
  });
  rightY += 5;

  // Header bottom boundary
  y = Math.max(leftY, rightY) + 6;

  // 3. Client Section ("Billed To" / "Estimate Prepared For" / "Credited To")
  const clientLines: string[] = [];

  const contactLine = [
    config.client.contactPerson ? `Attn: ${config.client.contactPerson}` : null,
    config.client.email ? `Email: ${config.client.email}` : null,
    config.client.phone ? `Phone: ${config.client.phone}` : null,
  ].filter(Boolean).join("   •   ");
  if (contactLine) clientLines.push(contactLine);

  const addressLine = [
    config.client.address,
    [config.client.city, config.client.country].filter(Boolean).join(", "),
  ].filter(Boolean).join(" — ");
  if (addressLine) clientLines.push(addressLine);

  if (config.client.taxId) {
    clientLines.push(`Tax ID: ${config.client.taxId}`);
  }

  const renderedClientLines: string[] = [];
  for (const line of clientLines) {
    const wrapped = doc.splitTextToSize(line, contentWidth - 8);
    renderedClientLines.push(...wrapped);
  }

  const clientBoxHeight = Math.max(22, 12 + Math.max(1, renderedClientLines.length) * 4.2);

  doc.setFillColor(lightBg[0], lightBg[1], lightBg[2]);
  doc.setDrawColor(borderCol[0], borderCol[1], borderCol[2]);
  doc.roundedRect(margin, y, contentWidth, clientBoxHeight, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(purple[0], purple[1], purple[2]);
  doc.text(config.clientBoxTitle, margin + 4, y + 5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(dark[0], dark[1], dark[2]);
  doc.text(config.client.name, margin + 4, y + 10.5);

  if (renderedClientLines.length > 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(gray[0], gray[1], gray[2]);
    doc.text(renderedClientLines, margin + 4, y + 15);
  }

  y += clientBoxHeight + 6;

  // 4. Line Items Table Header & Column Coordinates
  // contentWidth = 180mm. Columns:
  // Desc: 15 to 95 (width: 80mm)
  // Qty: 95 to 118 (width: 23mm, center: 106.5mm)
  // Rate: 118 to 148 (width: 30mm, right: 146mm)
  // Tax: 148 to 165 (width: 17mm, center: 156.5mm)
  // Amount: 165 to 195 (width: 30mm, right: 192mm)
  const colX = {
    desc: margin + 3,
    qty: 106.5,
    rate: 146,
    tax: 156.5,
    amount: pageWidth - margin - 3,
  };

  const drawTableHeader = (atY: number) => {
    doc.setFillColor(purple[0], purple[1], purple[2]);
    doc.rect(margin, atY, contentWidth, 7, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text("DESCRIPTION", colX.desc, atY + 4.8);
    doc.text("QTY", colX.qty, atY + 4.8, { align: "center" });
    doc.text("RATE", colX.rate, atY + 4.8, { align: "right" });
    doc.text(config.business.taxLabel?.toUpperCase() || "TAX", colX.tax, atY + 4.8, { align: "center" });
    doc.text("AMOUNT", colX.amount, atY + 4.8, { align: "right" });
  };

  drawTableHeader(y);
  y += 7;

  // 5. Line Items Rows with Page Overflow & Multi-line Wrapping
  config.items.forEach((item, idx) => {
    const splitDesc = doc.splitTextToSize(item.description || "-", 74);
    const rowHeight = Math.max(7, splitDesc.length * 4 + 3);

    // If row overflows the page:
    if (y + rowHeight > pageHeight - 25) {
      doc.addPage();
      doc.setFillColor(purple[0], purple[1], purple[2]);
      doc.rect(margin, margin, contentWidth, 2, "F");
      y = margin + 6;
      drawTableHeader(y);
      y += 7;
    }

    if (idx % 2 === 0) {
      doc.setFillColor(255, 255, 255);
    } else {
      doc.setFillColor(lightBg[0], lightBg[1], lightBg[2]);
    }
    doc.rect(margin, y, contentWidth, rowHeight, "F");

    doc.setDrawColor(borderCol[0], borderCol[1], borderCol[2]);
    doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(dark[0], dark[1], dark[2]);

    doc.text(splitDesc, colX.desc, y + 4.5);
    const qtyStr = `${item.quantity} ${item.unit || ""}`.trim();
    doc.text(qtyStr, colX.qty, y + 4.5, { align: "center" });
    doc.text(
      `${config.currency} ${item.rate.toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
      colX.rate,
      y + 4.5,
      { align: "right" }
    );
    doc.text(`${item.taxRate}%`, colX.tax, y + 4.5, { align: "center" });
    doc.text(
      `${config.currency} ${item.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
      colX.amount,
      y + 4.5,
      { align: "right" }
    );

    y += rowHeight;
  });

  y += 4;

  // 6. Summary & Totals
  const totalsWidth = 75;
  const totalsX = pageWidth - margin - totalsWidth;
  const totalsBlockHeight = (config.discountTotal > 0 ? 4 : 3) * 6 + 10;

  if (y + totalsBlockHeight > pageHeight - 25) {
    doc.addPage();
    doc.setFillColor(purple[0], purple[1], purple[2]);
    doc.rect(margin, margin, contentWidth, 2, "F");
    y = margin + 8;
  }

  const renderTotalLine = (
    label: string,
    value: string,
    isBold = false,
    isHighlight = false
  ) => {
    if (isHighlight) {
      doc.setFillColor(lightBg[0], lightBg[1], lightBg[2]);
      doc.rect(totalsX, y, totalsWidth, 7, "F");
      doc.setDrawColor(purple[0], purple[1], purple[2]);
      doc.rect(totalsX, y, totalsWidth, 7, "S");
    }

    doc.setFont("helvetica", isBold ? "bold" : "normal");
    doc.setFontSize(isHighlight ? 10 : 8.5);
    doc.setTextColor(
      isHighlight ? purple[0] : dark[0],
      isHighlight ? purple[1] : dark[1],
      isHighlight ? purple[2] : dark[2]
    );

    doc.text(label, totalsX + 3, y + (isHighlight ? 5 : 4.5));
    doc.text(value, pageWidth - margin - 3, y + (isHighlight ? 5 : 4.5), {
      align: "right",
    });

    y += isHighlight ? 8 : 5.5;
  };

  renderTotalLine(
    "Subtotal:",
    `${config.currency} ${config.subtotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
  );

  if (config.discountTotal > 0) {
    renderTotalLine(
      "Discount:",
      `- ${config.currency} ${config.discountTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
    );
  }

  const taxTitle = config.business.taxLabel ? `${config.business.taxLabel} Total:` : "Tax Total:";
  renderTotalLine(
    taxTitle,
    `${config.currency} ${config.taxTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
  );

  renderTotalLine(
    config.totalLabel,
    `${config.currency} ${config.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
    true,
    true
  );

  y += 6;

  // 7. Terms & Notes
  if (config.notes || config.terms) {
    const notesText = [config.notes, config.terms].filter(Boolean).join("\n");
    const splitNotes = doc.splitTextToSize(notesText, contentWidth);
    const notesBlockHeight = 10 + splitNotes.length * 3.8;

    if (y + notesBlockHeight > pageHeight - 20) {
      doc.addPage();
      doc.setFillColor(purple[0], purple[1], purple[2]);
      doc.rect(margin, margin, contentWidth, 2, "F");
      y = margin + 8;
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(purple[0], purple[1], purple[2]);
    doc.text("TERMS & CONDITIONS / NOTES", margin, y);
    y += 4.5;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(gray[0], gray[1], gray[2]);
    doc.text(splitNotes, margin, y);
    y += splitNotes.length * 3.8;
  }

  // 8. Bank / Payment Details
  if (config.showPaymentInstructions !== false && config.business.bankDetails) {
    y += 6;
    const splitBank = doc.splitTextToSize(config.business.bankDetails, contentWidth);
    const bankBlockHeight = 10 + splitBank.length * 3.8;

    if (y + bankBlockHeight > pageHeight - 20) {
      doc.addPage();
      doc.setFillColor(purple[0], purple[1], purple[2]);
      doc.rect(margin, margin, contentWidth, 2, "F");
      y = margin + 8;
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(purple[0], purple[1], purple[2]);
    doc.text("BANK / PAYMENT INSTRUCTIONS", margin, y);
    y += 4.5;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(gray[0], gray[1], gray[2]);
    doc.text(splitBank, margin, y);
  }

  // 8. Numbered Footer Watermark on all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(150, 150, 150);
    const footerText = `${config.footerPrefix} ${config.business.name || "Amnay all"} — Powered by Refrens Reconstruction`;
    doc.text(footerText, pageWidth / 2, pageHeight - 8, { align: "center" });
    if (totalPages > 1) {
      doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 8, { align: "right" });
    }
  }

  return doc;
}

export function generateInvoicePDF(data: InvoicePDFData): jsPDF {
  return renderDocumentPDF({
    docTitle: "INVOICE",
    docNumberLabel: "Invoice No",
    docNumber: data.invoiceNumber,
    poNumber: data.poNumber,
    dateLabel: "Invoice Date",
    dateValue: data.invoiceDate,
    secondDateLabel: "Due Date",
    secondDateValue: data.dueDate,
    status: data.status,
    currency: data.currency,
    subtotal: data.subtotal,
    discountTotal: data.discountTotal,
    taxTotal: data.taxTotal,
    total: data.total,
    totalLabel: "Grand Total:",
    notes: data.notes,
    terms: data.terms,
    business: data.business,
    client: data.client,
    clientBoxTitle: "BILLED TO",
    items: data.items,
    footerPrefix: "Invoice generated by",
  });
}

export function generateQuotationPDF(data: QuotationPDFData): jsPDF {
  return renderDocumentPDF({
    docTitle: "QUOTATION",
    docNumberLabel: "Quote No",
    docNumber: data.quotationNumber,
    dateLabel: "Quotation Date",
    dateValue: data.quotationDate,
    secondDateLabel: "Valid Until",
    secondDateValue: data.validUntil,
    status: data.status,
    currency: data.currency,
    subtotal: data.subtotal,
    discountTotal: data.discountTotal,
    taxTotal: data.taxTotal,
    total: data.total,
    totalLabel: "Estimate Total:",
    notes: data.notes,
    terms: data.terms,
    business: data.business,
    client: data.client,
    clientBoxTitle: "ESTIMATE PREPARED FOR",
    items: data.items,
    footerPrefix: "Estimate generated by",
  });
}

export function generateCreditNotePDF(data: CreditNotePDFData): jsPDF {
  return renderDocumentPDF({
    docTitle: "CREDIT NOTE",
    docNumberLabel: "Credit Note No",
    docNumber: data.creditNoteNumber,
    referenceLabel: "Original Invoice",
    referenceValue: data.invoiceNumber,
    dateLabel: "Credit Date",
    dateValue: data.creditNoteDate,
    secondDateLabel: null,
    secondDateValue: null,
    status: data.status,
    currency: data.currency,
    subtotal: data.subtotal,
    discountTotal: data.discountTotal,
    taxTotal: data.taxTotal,
    total: data.total,
    totalLabel: "Total Credited:",
    notes: data.reason
      ? `Reason for Credit: ${data.reason}${data.notes ? "\n" + data.notes : ""}`
      : data.notes,
    terms: null,
    showPaymentInstructions: false,
    business: data.business,
    client: data.client,
    clientBoxTitle: "CREDITED TO",
    items: data.items,
    footerPrefix: "Credit Note generated by",
  });
}

export function generatePurchaseOrderPDF(data: PurchaseOrderPDFData): jsPDF {
  return renderDocumentPDF({
    docTitle: "PURCHASE ORDER",
    docNumberLabel: "PO Number",
    docNumber: data.orderNumber,
    referenceLabel: data.supplierReference ? "Supplier Ref" : undefined,
    referenceValue: data.supplierReference || undefined,
    dateLabel: "Order Date",
    dateValue: data.orderDate,
    secondDateLabel: data.expectedDeliveryDate ? "Expected Delivery" : null,
    secondDateValue: data.expectedDeliveryDate,
    status: data.status,
    currency: data.currency,
    subtotal: data.subtotal,
    discountTotal: data.discountTotal,
    taxTotal: data.taxTotal,
    total: data.total,
    totalLabel: "Total Order Amount:",
    notes: [
      data.deliveryAddress ? `Delivery Address: ${data.deliveryAddress}` : null,
      data.notes,
    ].filter(Boolean).join("\n\n") || null,
    terms: data.terms,
    showPaymentInstructions: false,
    business: data.business,
    client: data.vendor,
    clientBoxTitle: "VENDOR / SUPPLIER",
    items: data.items,
    footerPrefix: "Purchase Order generated by",
  });
}

export interface PaymentReceiptPDFData {
  receiptNumber: string;
  paymentDate: string | Date;
  amount: number;
  currency: string;
  paymentMethod: string;
  reference?: string | null;
  notes?: string | null;
  business: {
    name: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
    logoBase64?: string | null;
  };
  client: {
    name: string;
    contactPerson?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
  };
  invoice?: {
    invoiceNumber: string;
    invoiceDate: string | Date;
    total: number;
    paidAmount: number;
    remainingBalance: number;
  } | null;
}

export function generatePaymentReceiptPDF(data: PaymentReceiptPDFData): jsPDF {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;

  // Refrens Branding Colors
  const purple = [125, 59, 223];
  const dark = [29, 29, 29];
  const gray = [100, 100, 100];
  const lightBg = [248, 249, 251];
  const borderCol = [224, 224, 226];

  let y = margin;

  // 1. Brand Accent Bar
  doc.setFillColor(purple[0], purple[1], purple[2]);
  doc.rect(margin, y, contentWidth, 3, "F");

  // 2. Header Section: Independent Left and Right Columns
  const headerTopY = margin + 12;
  let leftY = headerTopY;

  // Logo
  if (data.business.logoBase64) {
    try {
      const isJpeg = data.business.logoBase64.includes("image/jpeg") || data.business.logoBase64.includes("image/jpg");
      doc.addImage(data.business.logoBase64, isJpeg ? "JPEG" : "PNG", margin, leftY, 32, 14);
      leftY += 17;
    } catch (e) {
      console.warn("Could not embed logo in payment receipt:", e);
    }
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(dark[0], dark[1], dark[2]);
  doc.text(data.business.name || "Amnay all", margin, leftY);
  leftY += 5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(gray[0], gray[1], gray[2]);

  if (data.business.address) {
    doc.text(data.business.address, margin, leftY);
    leftY += 4;
  }
  const cityCountry = [data.business.city, data.business.country].filter(Boolean).join(", ");
  if (cityCountry) {
    doc.text(cityCountry, margin, leftY);
    leftY += 4;
  }
  if (data.business.taxId) {
    doc.text(`Tax ID: ${data.business.taxId}`, margin, leftY);
    leftY += 4;
  }

  // Receipt Meta on Right
  let rightY = headerTopY;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(purple[0], purple[1], purple[2]);
  doc.text("PAYMENT RECEIPT", pageWidth - margin, rightY, { align: "right" });
  rightY += 7.5;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(dark[0], dark[1], dark[2]);
  doc.text(`Receipt No: ${data.receiptNumber}`, pageWidth - margin, rightY, { align: "right" });
  rightY += 4.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(gray[0], gray[1], gray[2]);
  const pDate = new Date(data.paymentDate).toLocaleDateString();
  doc.text(`Payment Date: ${pDate}`, pageWidth - margin, rightY, { align: "right" });
  rightY += 4.5;
  doc.text(`Payment Method: ${data.paymentMethod}`, pageWidth - margin, rightY, { align: "right" });
  rightY += 4.5;
  if (data.reference) {
    doc.text(`Reference: ${data.reference}`, pageWidth - margin, rightY, { align: "right" });
    rightY += 4.5;
  }

  y = Math.max(leftY, rightY) + 6;

  // 3. Client / Received From Card
  doc.setFillColor(lightBg[0], lightBg[1], lightBg[2]);
  doc.setDrawColor(borderCol[0], borderCol[1], borderCol[2]);
  doc.roundedRect(margin, y, contentWidth, 24, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(purple[0], purple[1], purple[2]);
  doc.text("RECEIVED FROM (CLIENT):", margin + 4, y + 6);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(dark[0], dark[1], dark[2]);
  doc.text(data.client.name, margin + 4, y + 11);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(gray[0], gray[1], gray[2]);
  const clientDetails = [data.client.email, data.client.phone, data.client.taxId ? `Tax ID: ${data.client.taxId}` : null]
    .filter(Boolean)
    .join(" • ");
  if (clientDetails) {
    doc.text(clientDetails, margin + 4, y + 16);
  }
  if (data.client.address) {
    doc.text(data.client.address, margin + 4, y + 20);
  }

  y += 32;

  // 4. Amount Received Highlight Banner
  doc.setFillColor(purple[0], purple[1], purple[2]);
  doc.roundedRect(margin, y, contentWidth, 16, 2, 2, "F");

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  doc.text("AMOUNT RECEIVED IN FULL SETTLEMENT / ADVANCE", margin + 6, y + 6);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(
    `${data.currency} ${data.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
    margin + 6,
    y + 12
  );

  y += 24;

  // 5. Payment Breakdown / Invoice Link
  if (data.invoice) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(dark[0], dark[1], dark[2]);
    doc.text("INVOICE ALLOCATION BREAKDOWN", margin, y);
    y += 4;

    // Table Header
    doc.setFillColor(lightBg[0], lightBg[1], lightBg[2]);
    doc.rect(margin, y, contentWidth, 7, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(gray[0], gray[1], gray[2]);
    doc.text("Invoice Number", margin + 3, y + 4.5);
    doc.text("Invoice Total", margin + 50, y + 4.5);
    doc.text("Amount Received", margin + 95, y + 4.5);
    doc.text("Remaining Balance", pageWidth - margin - 3, y + 4.5, { align: "right" });

    y += 7;

    // Table Row
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(dark[0], dark[1], dark[2]);
    doc.rect(margin, y, contentWidth, 8, "S");
    doc.text(data.invoice.invoiceNumber, margin + 3, y + 5);
    doc.text(`${data.currency} ${data.invoice.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, margin + 50, y + 5);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(purple[0], purple[1], purple[2]);
    doc.text(`${data.currency} ${data.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, margin + 95, y + 5);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(dark[0], dark[1], dark[2]);
    doc.text(`${data.currency} ${data.invoice.remainingBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, pageWidth - margin - 3, y + 5, { align: "right" });

    y += 14;
  }

  // 6. Notes / Acknowledgement
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(purple[0], purple[1], purple[2]);
  doc.text("PAYMENT ACKNOWLEDGEMENT", margin, y);
  y += 4.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(gray[0], gray[1], gray[2]);
  const ackText = data.notes || "We hereby confirm receipt of the above payment. Thank you for your business!";
  const splitAck = doc.splitTextToSize(ackText, contentWidth);
  doc.text(splitAck, margin, y);

  // 7. Footer Watermark
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(150, 150, 150);
  doc.text(
    `Official Payment Receipt — Generated by ${data.business.name || "Amnay all"} — Refrens Reconstruction`,
    pageWidth / 2,
    pageHeight - 8,
    { align: "center" }
  );

  return doc;
}

export interface PayoutReceiptPDFData {
  receiptNumber: string;
  paymentDate: string | Date;
  amount: number;
  currency: string;
  paymentMethod: string;
  reference?: string | null;
  notes?: string | null;
  business: {
    name: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    taxId?: string | null;
    logoBase64?: string | null;
  };
  vendor?: {
    name: string;
    email?: string | null;
    phone?: string | null;
    taxId?: string | null;
  } | null;
  vendorName?: string | null;
  expense?: {
    expenseNumber: string | null;
    category: string;
    totalAmount: number;
    paidAmount: number;
    remainingBalance: number;
  } | null;
}

export function generatePayoutReceiptPDF(data: PayoutReceiptPDFData): jsPDF {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;

  // Refrens Branding Colors
  const purple = [125, 59, 223];
  const dark = [29, 29, 29];
  const gray = [100, 100, 100];
  const lightBg = [248, 249, 251];
  const borderCol = [224, 224, 226];

  let y = margin;

  // 1. Brand Accent Bar
  doc.setFillColor(purple[0], purple[1], purple[2]);
  doc.rect(margin, y, contentWidth, 3, "F");

  // 2. Header Section: Independent Left and Right Columns
  const headerTopY = margin + 12;
  let leftY = headerTopY;

  // Logo
  if (data.business.logoBase64) {
    try {
      const isJpeg = data.business.logoBase64.includes("image/jpeg") || data.business.logoBase64.includes("image/jpg");
      doc.addImage(data.business.logoBase64, isJpeg ? "JPEG" : "PNG", margin, leftY, 32, 14);
      leftY += 17;
    } catch (e) {
      console.warn("Could not embed logo in payout receipt:", e);
    }
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(dark[0], dark[1], dark[2]);
  doc.text(data.business.name || "Amnay all", margin, leftY);
  leftY += 5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(gray[0], gray[1], gray[2]);

  if (data.business.address) {
    doc.text(data.business.address, margin, leftY);
    leftY += 4;
  }
  const cityCountry = [data.business.city, data.business.country].filter(Boolean).join(", ");
  if (cityCountry) {
    doc.text(cityCountry, margin, leftY);
    leftY += 4;
  }
  if (data.business.taxId) {
    doc.text(`Tax ID: ${data.business.taxId}`, margin, leftY);
    leftY += 4;
  }

  // Meta on Right
  let rightY = headerTopY;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(purple[0], purple[1], purple[2]);
  doc.text("PAYOUT VOUCHER", pageWidth - margin, rightY, { align: "right" });
  rightY += 7.5;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(dark[0], dark[1], dark[2]);
  doc.text(`Voucher No: ${data.receiptNumber}`, pageWidth - margin, rightY, { align: "right" });
  rightY += 4.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(gray[0], gray[1], gray[2]);
  const pDate = new Date(data.paymentDate).toLocaleDateString();
  doc.text(`Disbursement Date: ${pDate}`, pageWidth - margin, rightY, { align: "right" });
  rightY += 4.5;
  doc.text(`Payment Method: ${data.paymentMethod}`, pageWidth - margin, rightY, { align: "right" });
  rightY += 4.5;
  if (data.reference) {
    doc.text(`Reference: ${data.reference}`, pageWidth - margin, rightY, { align: "right" });
    rightY += 4.5;
  }

  y = Math.max(leftY, rightY) + 6;

  // 3. Paid To Card
  doc.setFillColor(lightBg[0], lightBg[1], lightBg[2]);
  doc.setDrawColor(borderCol[0], borderCol[1], borderCol[2]);
  doc.roundedRect(margin, y, contentWidth, 22, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(purple[0], purple[1], purple[2]);
  doc.text("PAID TO (SUPPLIER / VENDOR):", margin + 4, y + 6);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(dark[0], dark[1], dark[2]);
  const payeeName = data.vendor?.name || data.vendorName || "Vendor";
  doc.text(payeeName, margin + 4, y + 11);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(gray[0], gray[1], gray[2]);
  const vDetails = [data.vendor?.email, data.vendor?.phone, data.vendor?.taxId ? `Tax ID: ${data.vendor.taxId}` : null]
    .filter(Boolean)
    .join(" • ");
  if (vDetails) {
    doc.text(vDetails, margin + 4, y + 16);
  }

  y += 30;

  // 4. Amount Disbursed Banner
  doc.setFillColor(purple[0], purple[1], purple[2]);
  doc.roundedRect(margin, y, contentWidth, 16, 2, 2, "F");

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  doc.text("TOTAL AMOUNT DISBURSED", margin + 6, y + 6);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(
    `${data.currency} ${data.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
    margin + 6,
    y + 12
  );

  y += 24;

  // 5. Expense Bill Settlement Breakdown
  if (data.expense) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(dark[0], dark[1], dark[2]);
    doc.text("EXPENSE SETTLEMENT ALLOCATION", margin, y);
    y += 4;

    doc.setFillColor(lightBg[0], lightBg[1], lightBg[2]);
    doc.rect(margin, y, contentWidth, 7, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(gray[0], gray[1], gray[2]);
    doc.text("Expense Ref", margin + 3, y + 4.5);
    doc.text("Category", margin + 40, y + 4.5);
    doc.text("Bill Total", margin + 85, y + 4.5);
    doc.text("Disbursed", margin + 120, y + 4.5);
    doc.text("Balance", pageWidth - margin - 3, y + 4.5, { align: "right" });

    y += 7;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(dark[0], dark[1], dark[2]);
    doc.rect(margin, y, contentWidth, 8, "S");
    doc.text(data.expense.expenseNumber || "EXP", margin + 3, y + 5);
    doc.text(data.expense.category, margin + 40, y + 5);
    doc.text(`${data.currency} ${data.expense.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, margin + 85, y + 5);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(purple[0], purple[1], purple[2]);
    doc.text(`${data.currency} ${data.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, margin + 120, y + 5);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(dark[0], dark[1], dark[2]);
    doc.text(`${data.currency} ${data.expense.remainingBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, pageWidth - margin - 3, y + 5, { align: "right" });

    y += 14;
  }

  // 6. Notes
  if (data.notes) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(purple[0], purple[1], purple[2]);
    doc.text("REMARKS & AUTHORIZATION", margin, y);
    y += 4.5;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(gray[0], gray[1], gray[2]);
    const splitNotes = doc.splitTextToSize(data.notes, contentWidth);
    doc.text(splitNotes, margin, y);
  }

  // 7. Footer
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(150, 150, 150);
  doc.text(
    `Official Payout Voucher — Generated by ${data.business.name || "Amnay all"} — Refrens Reconstruction`,
    pageWidth / 2,
    pageHeight - 8,
    { align: "center" }
  );

  return doc;
}
