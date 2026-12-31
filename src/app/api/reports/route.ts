import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { round2 } from "@/lib/invoice-utils";
import { requireApiAuth } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const type = searchParams.get("type") || "dashboard";
    const startDateParam = searchParams.get("startDate");
    const endDateParam = searchParams.get("endDate");
    const basis = searchParams.get("basis") || "accrual"; // "accrual" | "cash"
    const statusParam = searchParams.get("status")?.toUpperCase();
    const query = searchParams.get("q")?.toLowerCase();

    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan", currency: "MAD" },
      });
    }

    // Date range bounds
    const startDate = startDateParam ? new Date(startDateParam) : null;
    const endDate = endDateParam ? new Date(endDateParam) : null;
    if (endDate) {
      endDate.setHours(23, 59, 59, 999);
    }

    // 1. Fetch raw datasets
    const [invoices, paymentReceipts, expenses, payoutReceipts, clients, vendors, creditNotes, customerRefunds] =
      await Promise.all([
        prisma.invoice.findMany({
          where: {
            businessId: business.id,
            status: { not: "Cancelled" },
            ...(startDate || endDate
              ? {
                  invoiceDate: {
                    ...(startDate ? { gte: startDate } : {}),
                    ...(endDate ? { lte: endDate } : {}),
                  },
                }
              : {}),
          },
          include: { client: true },
          orderBy: { invoiceDate: "desc" },
        }),
        prisma.paymentReceipt.findMany({
          where: {
            businessId: business.id,
            ...(startDate || endDate
              ? {
                  paymentDate: {
                    ...(startDate ? { gte: startDate } : {}),
                    ...(endDate ? { lte: endDate } : {}),
                  },
                }
              : {}),
          },
          include: { client: true, invoice: true },
          orderBy: { paymentDate: "desc" },
        }),
        prisma.expense.findMany({
          where: {
            businessId: business.id,
            ...(startDate || endDate
              ? {
                  expenseDate: {
                    ...(startDate ? { gte: startDate } : {}),
                    ...(endDate ? { lte: endDate } : {}),
                  },
                }
              : {}),
          },
          include: { vendor: true },
          orderBy: { expenseDate: "desc" },
        }),
        prisma.payoutReceipt.findMany({
          where: {
            businessId: business.id,
            ...(startDate || endDate
              ? {
                  paymentDate: {
                    ...(startDate ? { gte: startDate } : {}),
                    ...(endDate ? { lte: endDate } : {}),
                  },
                }
              : {}),
          },
          include: { vendor: true, expense: true },
          orderBy: { paymentDate: "desc" },
        }),
        prisma.client.findMany({ where: { businessId: business.id } }),
        prisma.vendor.findMany({ where: { businessId: business.id } }),
        prisma.creditNote.findMany({
          where: {
            businessId: business.id,
            status: "Issued",
            ...(startDate || endDate
              ? {
                  creditNoteDate: {
                    ...(startDate ? { gte: startDate } : {}),
                    ...(endDate ? { lte: endDate } : {}),
                  },
                }
              : {}),
          },
          include: { client: true, invoice: true },
          orderBy: { creditNoteDate: "desc" },
        }),
        prisma.customerRefund.findMany({
          where: {
            businessId: business.id,
            ...(startDate || endDate
              ? {
                  refundDate: {
                    ...(startDate ? { gte: startDate } : {}),
                    ...(endDate ? { lte: endDate } : {}),
                  },
                }
              : {}),
          },
          include: { client: true, creditNote: true },
          orderBy: { refundDate: "desc" },
        }),
      ]);

    // 2. Discover available currencies across all workspace records
    const rawCurrencies = [
      business.currency || "MAD",
      ...invoices.map((i) => i.currency),
      ...paymentReceipts.map((r) => r.currency),
      ...creditNotes.map((c) => c.currency),
      ...customerRefunds.map((rf) => rf.currency),
      ...expenses.map((e) => e.currency),
      ...payoutReceipts.map((p) => p.currency),
    ].filter(Boolean);
    const availableCurrencies: string[] = Array.from(new Set(rawCurrencies)).sort();

    // Determine active currency for single-currency report calculations
    const currencyParam = searchParams.get("currency")?.toUpperCase()?.trim();
    const activeCurrency =
      currencyParam && availableCurrencies.includes(currencyParam)
        ? currencyParam
        : business.currency || availableCurrencies[0] || "MAD";

    // Format business info for PDFs with active report currency
    const businessInfo = {
      name: business.name,
      email: business.email,
      phone: business.phone,
      address: business.address,
      city: business.city,
      country: business.country,
      taxId: business.taxId,
      currency: activeCurrency,
      logoBase64: business.logoUrl,
    };

    // Strict multi-currency isolation: filter transaction datasets by active currency
    const curInvoices = invoices.filter((i) => (i.currency || "MAD") === activeCurrency);
    const curPaymentReceipts = paymentReceipts.filter((r) => (r.currency || "MAD") === activeCurrency);
    const curCreditNotes = creditNotes.filter((c) => (c.currency || "MAD") === activeCurrency);
    const curCustomerRefunds = customerRefunds.filter((rf) => (rf.currency || "MAD") === activeCurrency);
    const curExpenses = expenses.filter((e) => (e.currency || "MAD") === activeCurrency);
    const curPayoutReceipts = payoutReceipts.filter((p) => (p.currency || "MAD") === activeCurrency);

    // Multi-currency summary across each distinct currency (no blending/mixing)
    const multiCurrencySummary: Record<string, {
      currency: string;
      invoicedRevenue: number;
      cashCollected: number;
      recordedExpenses: number;
      cashDisbursed: number;
      customerRefunds?: number;
      accountsReceivable: number;
      accountsPayable: number;
      netProfitAccrual: number;
      netCashFlow: number;
      invoiceCount: number;
      expenseCount: number;
    }> = {};

    for (const c of availableCurrencies) {
      const cInvs = invoices.filter((i) => (i.currency || "MAD") === c);
      const cPRs = paymentReceipts.filter((r) => (r.currency || "MAD") === c);
      const cCNs = creditNotes.filter((cn) => (cn.currency || "MAD") === c);
      const cRFs = customerRefunds.filter((rf) => (rf.currency || "MAD") === c);
      const cExps = expenses.filter((e) => (e.currency || "MAD") === c);
      const cPOs = payoutReceipts.filter((p) => (p.currency || "MAD") === c);

      const grossRev = round2(cInvs.reduce((s, i) => s + i.total, 0));
      const totalCreds = round2(cCNs.reduce((s, cn) => s + cn.total, 0));
      const invRev = round2(Math.max(0, grossRev - totalCreds));
      const grossCashCol = round2(cPRs.reduce((s, r) => s + r.amount, 0));
      const totalRefunds = round2(cRFs.reduce((s, rf) => s + rf.amount, 0));
      const cashCol = round2(grossCashCol - totalRefunds);
      const recExp = round2(cExps.reduce((s, e) => s + (e.totalAmount || e.amount), 0));
      const cashDis = round2(cPOs.reduce((s, p) => s + p.amount, 0));
      const totalOutflowsCur = round2(cashDis + totalRefunds);

      const ar = round2(
        cInvs.reduce((s, i) => {
          const invCreds = round2(cCNs.filter((cn) => cn.invoiceId === i.id).reduce((sum, cn) => sum + cn.total, 0));
          const netTotal = Math.max(0, i.total - invCreds);
          return s + Math.max(0, netTotal - (i.paidAmount || 0));
        }, 0)
      );
      const ap = round2(cExps.reduce((s, e) => s + Math.max(0, (e.totalAmount || e.amount) - (e.paidAmount || 0)), 0));
      const np = round2(invRev - recExp);
      const cf = round2(grossCashCol - totalOutflowsCur);

      multiCurrencySummary[c] = {
        currency: c,
        invoicedRevenue: invRev,
        cashCollected: grossCashCol,
        recordedExpenses: recExp,
        cashDisbursed: totalOutflowsCur,
        customerRefunds: totalRefunds,
        accountsReceivable: ar,
        accountsPayable: ap,
        netProfitAccrual: np,
        netCashFlow: cf,
        invoiceCount: cInvs.length,
        expenseCount: cExps.length,
      };
    }

    const now = new Date();

    // ----------------------------------------------------
    // METRICS CALCULATIONS (Decimal-safe via round2)
    // ----------------------------------------------------

    // Accrual Invoicing Metrics
    const totalInvoicedGross = round2(curInvoices.reduce((sum, inv) => sum + inv.subtotal, 0));
    const totalDiscountsAllowed = round2(curInvoices.reduce((sum, inv) => sum + inv.discountTotal, 0));
    const totalInvoicedTax = round2(curInvoices.reduce((sum, inv) => sum + inv.taxTotal, 0));
    const totalInvoicedNet = round2(totalInvoicedGross - totalDiscountsAllowed);
    const totalInvoicedGrossRev = round2(curInvoices.reduce((sum, inv) => sum + inv.total, 0));
    const totalIssuedCredits = round2(curCreditNotes.reduce((sum, cn) => sum + cn.total, 0));
    const totalCustomerRefunds = round2(curCustomerRefunds.reduce((sum, rf) => sum + rf.amount, 0));
    const totalInvoicedRevenue = round2(Math.max(0, totalInvoicedGrossRev - totalIssuedCredits));

    // Cash Received Metrics (Net of customer refunds)
    const totalGrossCashCollected = round2(curPaymentReceipts.reduce((sum, pr) => sum + pr.amount, 0));
    const totalCashCollected = round2(totalGrossCashCollected - totalCustomerRefunds);

    // Accrual Expenses Metrics
    const totalRecordedExpenses = round2(
      curExpenses.reduce((sum, exp) => sum + (exp.totalAmount || exp.amount), 0)
    );
    const totalExpenseTax = round2(curExpenses.reduce((sum, exp) => sum + (exp.taxAmount || 0), 0));
    const totalExpenseNet = round2(curExpenses.reduce((sum, exp) => sum + exp.amount, 0));

    // Cash Payouts & Outflows Metrics
    const totalCashDisbursed = round2(curPayoutReceipts.reduce((sum, po) => sum + po.amount, 0));
    const totalCashOutflows = round2(totalCashDisbursed + totalCustomerRefunds);

    // Accounts Receivable (AR) Breakdown & Aging (Net of issued credits)
    const arItems = curInvoices.map((inv) => {
      const total = round2(inv.total);
      const invoiceCredits = round2(
        curCreditNotes
          .filter((cn) => cn.invoiceId === inv.id)
          .reduce((sum, cn) => sum + cn.total, 0)
      );
      const netTotal = round2(Math.max(0, total - invoiceCredits));
      const paid = round2(inv.paidAmount || 0);
      const balanceDue = round2(Math.max(0, netTotal - paid));
      const dueDate = new Date(inv.dueDate);
      const diffMs = now.getTime() - dueDate.getTime();
      const daysOverdue = balanceDue > 0 ? Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24))) : 0;

      let agingBucket: "current" | "days1to30" | "days31to60" | "days61to90" | "days90Plus" =
        "current";
      if (balanceDue > 0) {
        if (daysOverdue === 0) agingBucket = "current";
        else if (daysOverdue <= 30) agingBucket = "days1to30";
        else if (daysOverdue <= 60) agingBucket = "days31to60";
        else if (daysOverdue <= 90) agingBucket = "days61to90";
        else agingBucket = "days90Plus";
      }

      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        clientName: inv.client?.name || "Client",
        clientId: inv.clientId,
        invoiceDate: inv.invoiceDate.toISOString(),
        dueDate: inv.dueDate.toISOString(),
        total: netTotal,
        originalTotal: total,
        creditedAmount: invoiceCredits,
        paidAmount: paid,
        balanceDue,
        daysOverdue,
        agingBucket,
        status: inv.status,
      };
    });

    const totalAccountsReceivable = round2(arItems.reduce((sum, inv) => sum + inv.balanceDue, 0));
    const agingSummary = {
      current: round2(
        arItems.filter((i) => i.agingBucket === "current").reduce((s, i) => s + i.balanceDue, 0)
      ),
      days1to30: round2(
        arItems.filter((i) => i.agingBucket === "days1to30").reduce((s, i) => s + i.balanceDue, 0)
      ),
      days31to60: round2(
        arItems.filter((i) => i.agingBucket === "days31to60").reduce((s, i) => s + i.balanceDue, 0)
      ),
      days61to90: round2(
        arItems.filter((i) => i.agingBucket === "days61to90").reduce((s, i) => s + i.balanceDue, 0)
      ),
      days90Plus: round2(
        arItems.filter((i) => i.agingBucket === "days90Plus").reduce((s, i) => s + i.balanceDue, 0)
      ),
      totalReceivables: totalAccountsReceivable,
    };

    // Accounts Payable (AP) Breakdown
    const apItems = curExpenses.map((exp) => {
      const totalAmount = round2(exp.totalAmount || exp.amount);
      const paidAmount = round2(exp.paidAmount || 0);
      const balanceDue = round2(Math.max(0, totalAmount - paidAmount));
      return {
        id: exp.id,
        expenseNumber: exp.expenseNumber || "EXP",
        vendorName: exp.vendor?.name || exp.vendorName || "Vendor",
        vendorId: exp.vendorId,
        category: exp.category,
        expenseDate: exp.expenseDate.toISOString(),
        totalAmount,
        paidAmount,
        balanceDue,
        status: exp.status,
      };
    });

    const totalAccountsPayable = round2(apItems.reduce((sum, exp) => sum + exp.balanceDue, 0));
    const totalExpensesPaid = round2(apItems.reduce((sum, exp) => sum + exp.paidAmount, 0));

    // Expenses by Category
    const categoryMap: Record<string, number> = {};
    curExpenses.forEach((e) => {
      const cat = e.category || "General";
      const val = e.totalAmount || e.amount;
      categoryMap[cat] = (categoryMap[cat] || 0) + val;
    });

    const expensesByCategory = Object.entries(categoryMap)
      .map(([category, amount]) => {
        const roundedAmount = round2(amount);
        const percentage = totalRecordedExpenses > 0 ? (roundedAmount / totalRecordedExpenses) * 100 : 0;
        return { category, amount: roundedAmount, percentage };
      })
      .sort((a, b) => b.amount - a.amount);

    // Cash Flow Breakdown by Payment Method
    const inflowsByMethodMap: Record<string, number> = {};
    curPaymentReceipts.forEach((pr) => {
      const m = pr.paymentMethod || "Bank Transfer";
      inflowsByMethodMap[m] = (inflowsByMethodMap[m] || 0) + pr.amount;
    });
    const inflowsByMethod = Object.entries(inflowsByMethodMap).map(([method, amount]) => ({
      method,
      amount: round2(amount),
    }));

    const outflowsByMethodMap: Record<string, number> = {};
    curPayoutReceipts.forEach((po) => {
      const m = po.paymentMethod || "Bank Transfer";
      outflowsByMethodMap[m] = (outflowsByMethodMap[m] || 0) + po.amount;
    });
    curCustomerRefunds.forEach((rf) => {
      const m = rf.paymentMethod || "Refund";
      outflowsByMethodMap[m] = (outflowsByMethodMap[m] || 0) + rf.amount;
    });
    const outflowsByMethod = Object.entries(outflowsByMethodMap).map(([method, amount]) => ({
      method,
      amount: round2(amount),
    }));

    const netCashFlow = round2(totalGrossCashCollected - totalCashOutflows);

    // Net Operating Profit
    // Accrual Profit = Invoiced Revenue - Recorded Expenses
    const netProfitAccrual = round2(totalInvoicedRevenue - totalRecordedExpenses);
    const profitMarginAccrual =
      totalInvoicedRevenue > 0 ? (netProfitAccrual / totalInvoicedRevenue) * 100 : 0;

    // Cash Profit = Cash Collected - Cash Disbursed
    const netProfitCash = netCashFlow;
    const profitMarginCash =
      totalCashCollected > 0 ? (netProfitCash / totalCashCollected) * 100 : 0;

    // ----------------------------------------------------
    // UNIFIED TRANSACTION LEDGER
    // ----------------------------------------------------
    interface LedgerEntry {
      id: string;
      date: string;
      docType: "INVOICE" | "PAYMENT_RECEIPT" | "EXPENSE" | "PAYOUT_RECEIPT";
      reference: string;
      contact: string;
      description: string;
      category?: string;
      amount: number;
      direction: "DEBIT" | "CREDIT"; // DEBIT: increase asset/receivable/cash, CREDIT: increase liability/expense/payout
      status: string;
      sourceHref: string;
    }

    const ledgerEntries: LedgerEntry[] = [
      ...curInvoices.map((inv) => ({
        id: `inv-${inv.id}`,
        date: inv.invoiceDate.toISOString(),
        docType: "INVOICE" as const,
        reference: inv.invoiceNumber,
        contact: inv.client?.name || "Client",
        description: `Invoice issued: ${inv.invoiceNumber}`,
        amount: round2(inv.total),
        direction: "DEBIT" as const,
        status: inv.status,
        sourceHref: `/invoices`,
      })),
      ...curPaymentReceipts.map((pr) => ({
        id: `pr-${pr.id}`,
        date: pr.paymentDate.toISOString(),
        docType: "PAYMENT_RECEIPT" as const,
        reference: pr.receiptNumber,
        contact: pr.client?.name || "Client",
        description: `Payment received via ${pr.paymentMethod}${pr.reference ? ` (${pr.reference})` : ""}`,
        amount: round2(pr.amount),
        direction: "DEBIT" as const, // Cash inflow
        status: "Completed",
        sourceHref: `/payment-receipts`,
      })),
      ...curExpenses.map((exp) => ({
        id: `exp-${exp.id}`,
        date: exp.expenseDate.toISOString(),
        docType: "EXPENSE" as const,
        reference: exp.expenseNumber || "EXP",
        contact: exp.vendor?.name || exp.vendorName || "Vendor",
        description: `Expense: ${exp.category}`,
        category: exp.category,
        amount: round2(exp.totalAmount || exp.amount),
        direction: "CREDIT" as const,
        status: exp.status,
        sourceHref: `/expenditures`,
      })),
      ...curPayoutReceipts.map((po) => ({
        id: `po-${po.id}`,
        date: po.paymentDate.toISOString(),
        docType: "PAYOUT_RECEIPT" as const,
        reference: po.receiptNumber,
        contact: po.vendor?.name || po.vendorName || "Vendor",
        description: `Payout disbursed via ${po.paymentMethod}${po.reference ? ` (${po.reference})` : ""}`,
        amount: round2(po.amount),
        direction: "CREDIT" as const, // Cash outflow
        status: "Completed",
        sourceHref: `/payout-receipts`,
      })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    // Cash chronology for Cash Flow report
    const cashMovements = [
      ...curPaymentReceipts.map((pr) => ({
        id: pr.id,
        date: pr.paymentDate.toISOString(),
        type: "INFLOW" as const,
        reference: pr.receiptNumber,
        contact: pr.client?.name || "Client",
        method: pr.paymentMethod,
        amount: round2(pr.amount),
        category: "Payment Receipt",
      })),
      ...curPayoutReceipts.map((po) => ({
        id: po.id,
        date: po.paymentDate.toISOString(),
        type: "OUTFLOW" as const,
        reference: po.receiptNumber,
        contact: po.vendor?.name || po.vendorName || "Vendor",
        method: po.paymentMethod,
        amount: round2(po.amount),
        category: "Payout Receipt",
      })),
      ...curCustomerRefunds.map((rf) => ({
        id: rf.id,
        date: rf.refundDate.toISOString(),
        type: "OUTFLOW" as const,
        reference: rf.refundNumber,
        contact: rf.client?.name || "Client",
        method: rf.paymentMethod || "Refund",
        amount: round2(rf.amount),
        category: "Customer Refund",
      })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const periodLabel =
      startDateParam && endDateParam
        ? `${new Date(startDateParam).toLocaleDateString()} – ${new Date(endDateParam).toLocaleDateString()}`
        : startDateParam
        ? `Since ${new Date(startDateParam).toLocaleDateString()}`
        : endDateParam
        ? `Until ${new Date(endDateParam).toLocaleDateString()}`
        : "All Time";

    // ----------------------------------------------------
    // RESPONSE DISPATCH
    // ----------------------------------------------------
    if (type === "pl") {
      const isCash = basis === "cash";
      return NextResponse.json({
        success: true,
        business: businessInfo,
        currency: activeCurrency,
        availableCurrencies,
        multiCurrencySummary,
        periodLabel,
        basis: isCash ? ("Cash Basis" as const) : ("Accrual Basis" as const),
        generatedAt: now.toLocaleString(),
        income: isCash
          ? {
              grossRevenue: totalCashCollected,
              discounts: 0,
              taxesCollected: 0,
              netRevenue: totalCashCollected,
            }
          : {
              grossRevenue: totalInvoicedGross,
              discounts: totalDiscountsAllowed,
              taxesCollected: totalInvoicedTax,
              netRevenue: totalInvoicedNet,
              totalInvoicedRevenue,
            },
        expensesByCategory,
        totalExpenses: isCash ? totalCashDisbursed : totalRecordedExpenses,
        netProfit: isCash ? netProfitCash : netProfitAccrual,
        profitMarginPercent: isCash ? profitMarginCash : profitMarginAccrual,
      });
    }

    if (type === "receivables") {
      let filteredAr = arItems;
      if (statusParam && statusParam !== "ALL") {
        if (statusParam === "OVERDUE") filteredAr = filteredAr.filter((i) => i.daysOverdue > 0);
        else if (statusParam === "CURRENT") filteredAr = filteredAr.filter((i) => i.daysOverdue === 0 && i.balanceDue > 0);
        else filteredAr = filteredAr.filter((i) => i.status.toUpperCase() === statusParam);
      }
      if (query) {
        filteredAr = filteredAr.filter(
          (i) =>
            i.invoiceNumber.toLowerCase().includes(query) ||
            i.clientName.toLowerCase().includes(query)
        );
      }
      return NextResponse.json({
        success: true,
        business: businessInfo,
        currency: activeCurrency,
        availableCurrencies,
        multiCurrencySummary,
        periodLabel,
        generatedAt: now.toLocaleString(),
        agingSummary,
        invoices: filteredAr,
      });
    }

    if (type === "payables") {
      let filteredAp = apItems;
      if (statusParam && statusParam !== "ALL") {
        filteredAp = filteredAp.filter((i) => i.status.toUpperCase() === statusParam);
      }
      if (query) {
        filteredAp = filteredAp.filter(
          (i) =>
            i.expenseNumber.toLowerCase().includes(query) ||
            i.vendorName.toLowerCase().includes(query) ||
            i.category.toLowerCase().includes(query)
        );
      }
      return NextResponse.json({
        success: true,
        business: businessInfo,
        currency: activeCurrency,
        availableCurrencies,
        multiCurrencySummary,
        periodLabel,
        generatedAt: now.toLocaleString(),
        totalPayable: totalAccountsPayable,
        totalPaid: totalExpensesPaid,
        expenses: filteredAp,
      });
    }

    if (type === "cashflow") {
      return NextResponse.json({
        success: true,
        business: businessInfo,
        currency: activeCurrency,
        availableCurrencies,
        multiCurrencySummary,
        periodLabel,
        generatedAt: now.toLocaleString(),
        totalInflows: totalGrossCashCollected,
        totalOutflows: totalCashOutflows,
        netCashFlow,
        inflowsByMethod,
        outflowsByMethod,
        transactions: cashMovements,
      });
    }

    if (type === "ledger") {
      let filteredLedger = ledgerEntries;
      const docTypeFilter = searchParams.get("docType")?.toUpperCase();
      if (docTypeFilter && docTypeFilter !== "ALL") {
        filteredLedger = filteredLedger.filter((e) => e.docType === docTypeFilter);
      }
      if (query) {
        filteredLedger = filteredLedger.filter(
          (e) =>
            e.reference.toLowerCase().includes(query) ||
            e.contact.toLowerCase().includes(query) ||
            e.description.toLowerCase().includes(query)
        );
      }
      const totalDebits = round2(
        filteredLedger.filter((e) => e.direction === "DEBIT").reduce((s, e) => s + e.amount, 0)
      );
      const totalCredits = round2(
        filteredLedger.filter((e) => e.direction === "CREDIT").reduce((s, e) => s + e.amount, 0)
      );
      return NextResponse.json({
        success: true,
        business: businessInfo,
        currency: activeCurrency,
        availableCurrencies,
        multiCurrencySummary,
        periodLabel,
        generatedAt: now.toLocaleString(),
        totalDebits,
        totalCredits,
        entries: filteredLedger,
      });
    }

    // Default: Overall Accounting Dashboard
    return NextResponse.json({
      success: true,
      business: businessInfo,
      currency: activeCurrency,
      availableCurrencies,
      multiCurrencySummary,
      periodLabel,
      generatedAt: now.toLocaleString(),
      kpis: {
        totalInvoicedRevenue,
        totalCashCollected: totalGrossCashCollected,
        totalRecordedExpenses,
        totalCashDisbursed: totalCashOutflows,
        totalCustomerRefunds,
        totalAccountsReceivable,
        totalAccountsPayable,
        netProfitAccrual,
        netCashFlow,
        profitMarginAccrual,
      },
      agingSummary,
      expensesByCategory,
      cashMovements: cashMovements.slice(0, 5),
      recentLedger: ledgerEntries.slice(0, 8),
    });
  } catch (error: any) {
    console.error("GET /api/reports error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to retrieve financial reports." },
      { status: 500 }
    );
  }
}
