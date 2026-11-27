import { prisma } from "@/lib/prisma";
import { round2, isCountBasedUnit, validateQuantityForUnit } from "@/lib/invoice-utils";

export interface CreditNoteItemInput {
  invoiceItemId?: string;
  productId?: string | null;
  description: string;
  quantity: number;
  unit: string;
  rate: number;
  taxRate?: number;
  discount?: number;
}

export interface CreditNoteItemEligibility {
  invoiceItemId: string;
  productId: string | null;
  description: string;
  originalQuantity: number;
  previouslyCreditedQuantity: number;
  remainingCreditableQuantity: number;
  unit: string;
  rate: number;
  taxRate: number;
  discount: number;
}

export interface InvoiceCreditEligibility {
  invoiceId: string;
  invoiceNumber: string;
  clientId: string;
  clientName: string;
  currency: string;
  invoiceStatus: string;
  invoiceTotal: number;
  invoicePaidAmount: number;
  previouslyCreditedTotal: number;
  remainingCreditableAmount: number;
  canCredit: boolean;
  reasonNotCreditable?: string;
  items: CreditNoteItemEligibility[];
  existingCreditNotes: Array<{
    id: string;
    creditNoteNumber: string;
    creditNoteDate: string;
    status: string;
    total: number;
    refundedAmount: number;
    currency: string;
    itemsCount: number;
  }>;
}

export function calculateCreditNoteTotals(
  items: Array<{ rate: number; quantity: number; taxRate?: number; discount?: number }>
): {
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  calculatedItems: Array<{ amount: number; taxRate: number; discount: number }>;
} {
  let subtotal = 0;
  let taxTotal = 0;
  let discountTotal = 0;

  const calculatedItems = items.map((it) => {
    const rate = Number(it.rate) || 0;
    const qty = Number(it.quantity) || 0;
    const taxRate = Number(it.taxRate) || 0;
    const discPercent = Number(it.discount) || 0;

    const grossAmount = round2(rate * qty);
    const itemDiscount = round2(grossAmount * (discPercent / 100));
    const netAmount = round2(grossAmount - itemDiscount);
    const itemTax = round2(netAmount * (taxRate / 100));

    subtotal = round2(subtotal + netAmount);
    discountTotal = round2(discountTotal + itemDiscount);
    taxTotal = round2(taxTotal + itemTax);

    return {
      amount: netAmount,
      taxRate,
      discount: discPercent,
    };
  });

  const total = round2(subtotal + taxTotal);

  return {
    subtotal,
    discountTotal,
    taxTotal,
    total,
    calculatedItems,
  };
}

/**
 * Derives credit eligibility for an invoice and its line items.
 */
export async function getInvoiceCreditEligibility(
  invoiceId: string,
  prismaClient: any = prisma
): Promise<InvoiceCreditEligibility | null> {
  const invoice = await prismaClient.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      client: true,
      items: true,
      creditNotes: {
        include: {
          items: true,
        },
        orderBy: {
          createdAt: "desc",
        },
      },
    },
  });

  if (!invoice) return null;

  // Calculate previously credited totals from Issued credit notes
  const issuedCreditNotes = invoice.creditNotes.filter((cn: any) => cn.status === "Issued");
  const previouslyCreditedTotal = round2(
    issuedCreditNotes.reduce((sum: number, cn: any) => sum + cn.total, 0)
  );

  const remainingCreditableAmount = round2(
    Math.max(0, invoice.total - previouslyCreditedTotal)
  );

  // Calculate previously credited quantities per invoiceItemId
  const creditedQtyByItem = new Map<string, number>();
  for (const cn of issuedCreditNotes) {
    for (const it of cn.items) {
      if (it.invoiceItemId) {
        const cur = creditedQtyByItem.get(it.invoiceItemId) || 0;
        creditedQtyByItem.set(it.invoiceItemId, round2(cur + it.quantity));
      }
    }
  }

  const items: CreditNoteItemEligibility[] = invoice.items.map((it: any) => {
    const prevCredited = creditedQtyByItem.get(it.id) || 0;
    const remainingQty = Math.max(0, round2(it.quantity - prevCredited));
    return {
      invoiceItemId: it.id,
      productId: it.productId,
      description: it.description,
      originalQuantity: it.quantity,
      previouslyCreditedQuantity: prevCredited,
      remainingCreditableQuantity: remainingQty,
      unit: it.unit,
      rate: it.rate,
      taxRate: it.taxRate,
      discount: it.discount,
    };
  });

  const canCredit = remainingCreditableAmount > 0 && invoice.status !== "Cancelled";

  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    clientId: invoice.clientId,
    clientName: invoice.client.name,
    currency: invoice.currency,
    invoiceStatus: invoice.status,
    invoiceTotal: invoice.total,
    invoicePaidAmount: invoice.paidAmount || 0,
    previouslyCreditedTotal,
    remainingCreditableAmount,
    canCredit,
    reasonNotCreditable:
      !canCredit
        ? remainingCreditableAmount <= 0
          ? `Invoice ${invoice.invoiceNumber} has already been fully credited (Issued Credits: ${previouslyCreditedTotal} ${invoice.currency}).`
          : `Cannot issue credit note for invoice with status "${invoice.status}".`
        : undefined,
    items,
    existingCreditNotes: invoice.creditNotes.map((cn: any) => ({
      id: cn.id,
      creditNoteNumber: cn.creditNoteNumber,
      creditNoteDate: cn.creditNoteDate.toISOString(),
      status: cn.status,
      total: cn.total,
      refundedAmount: cn.refundedAmount || 0,
      currency: cn.currency,
      itemsCount: cn.items.length,
    })),
  };
}

/**
 * Creates an Issued or Draft Credit Note against an invoice.
 */
export async function createCreditNote(
  data: {
    invoiceId: string;
    salesReturnId?: string;
    creditNoteDate?: string | Date;
    status?: "Draft" | "Issued";
    reason?: string;
    notes?: string;
    items: CreditNoteItemInput[];
  },
  prismaClient: any = prisma
) {
  return await prismaClient.$transaction(async (tx: any) => {
    const eligibility = await getInvoiceCreditEligibility(data.invoiceId, tx);
    if (!eligibility) {
      throw new Error("Invoice not found.");
    }

    if (!data.items || data.items.length === 0) {
      throw new Error("At least one credit item must be provided.");
    }

    // Validate quantities and calculate totals
    const calculation = calculateCreditNoteTotals(data.items);

    if (calculation.total <= 0) {
      throw new Error("Credit note total must be greater than zero.");
    }

    // Strict cumulative credit validation
    if (calculation.total > round2(eligibility.remainingCreditableAmount + 0.01)) {
      throw new Error(
        `Requested credit amount (${calculation.total} ${eligibility.currency}) exceeds remaining eligible invoice balance (${eligibility.remainingCreditableAmount} ${eligibility.currency}).`
      );
    }

    // Validate item quantities according to unit rules
    const itemCreationData: any[] = [];
    for (let i = 0; i < data.items.length; i++) {
      const it = data.items[i];
      const calc = calculation.calculatedItems[i];

      if (it.quantity <= 0) {
        throw new Error(`Quantity must be greater than zero for "${it.description}".`);
      }

      const qtyCheck = validateQuantityForUnit(it.quantity, it.unit);
      if (!qtyCheck.valid) {
        throw new Error(`Invalid quantity for "${it.description}" (${it.unit}): ${qtyCheck.error}`);
      }

      itemCreationData.push({
        invoiceItemId: it.invoiceItemId || null,
        productId: it.productId || null,
        description: it.description.trim(),
        quantity: it.quantity,
        unit: it.unit || "Pcs",
        rate: it.rate || 0,
        taxRate: calc.taxRate,
        discount: calc.discount,
        amount: calc.amount,
      });
    }

    // Generate sequential Credit Note Number: CN-00001
    const business = await tx.business.findFirst();
    const count = await tx.creditNote.count({ where: { businessId: business.id } });
    const creditNoteNumber = `CN-${String(count + 1).padStart(5, "0")}`;

    const status = data.status || "Issued";

    const creditNote = await tx.creditNote.create({
      data: {
        businessId: business.id,
        clientId: eligibility.clientId,
        invoiceId: eligibility.invoiceId,
        salesReturnId: data.salesReturnId || null,
        creditNoteNumber,
        creditNoteDate: data.creditNoteDate ? new Date(data.creditNoteDate) : new Date(),
        status,
        subtotal: calculation.subtotal,
        discountTotal: calculation.discountTotal,
        taxTotal: calculation.taxTotal,
        total: calculation.total,
        refundedAmount: 0,
        currency: eligibility.currency,
        reason: data.reason || null,
        notes: data.notes || null,
        items: {
          create: itemCreationData,
        },
      },
      include: {
        items: true,
        invoice: true,
        client: true,
      },
    });

    return creditNote;
  });
}

/**
 * Voids an issued credit note if no refunds have been disbursed against it.
 */
export async function voidCreditNote(
  creditNoteId: string,
  reason?: string,
  prismaClient: any = prisma
) {
  return await prismaClient.$transaction(async (tx: any) => {
    const cn = await tx.creditNote.findUnique({
      where: { id: creditNoteId },
      include: { refunds: true },
    });

    if (!cn) {
      throw new Error("Credit Note not found.");
    }

    if (cn.status === "Void") {
      throw new Error(`Credit Note ${cn.creditNoteNumber} is already void.`);
    }

    if (cn.refundedAmount > 0 || cn.refunds.length > 0) {
      throw new Error(
        `Cannot void Credit Note ${cn.creditNoteNumber} because ${cn.refundedAmount} ${cn.currency} has already been refunded. Reverse or cancel associated refunds first.`
      );
    }

    const updated = await tx.creditNote.update({
      where: { id: creditNoteId },
      data: {
        status: "Void",
        notes: reason ? `${cn.notes ? cn.notes + "\n" : ""}Void Reason: ${reason}` : cn.notes,
      },
      include: {
        items: true,
        invoice: true,
        client: true,
      },
    });

    return updated;
  });
}
