import { prisma } from "@/lib/prisma";
import { round2 } from "@/lib/invoice-utils";

export interface RefundEligibility {
  creditNoteId: string;
  creditNoteNumber: string;
  creditNoteTotal: number;
  creditNoteRefundedAmount: number;
  remainingCreditBalance: number;
  invoiceId: string;
  invoiceNumber: string;
  invoiceTotal: number;
  invoicePaidAmount: number;
  totalCreditsIssued: number;
  netInvoiceObligation: number;
  customerOverpayment: number;
  maxRefundableAmount: number;
  currency: string;
  clientId: string;
  clientName: string;
  canRefund: boolean;
  reasonNotRefundable?: string;
  existingRefunds: Array<{
    id: string;
    refundNumber: string;
    refundDate: string;
    amount: number;
    paymentMethod: string;
    reference: string | null;
  }>;
}

/**
 * Derives refund eligibility for a credit note.
 * Enforces that cash refunds must be supported by actual customer overpayments on the invoice,
 * not merely by unpaid invoice reductions.
 */
export async function getCreditNoteRefundEligibility(
  creditNoteId: string,
  prismaClient: any = prisma
): Promise<RefundEligibility | null> {
  const creditNote = await prismaClient.creditNote.findUnique({
    where: { id: creditNoteId },
    include: {
      client: true,
      invoice: {
        include: {
          creditNotes: true,
          paymentReceipts: true,
        },
      },
      refunds: {
        orderBy: {
          createdAt: "desc",
        },
      },
    },
  });

  if (!creditNote) return null;

  const invoice = creditNote.invoice;
  const currency = creditNote.currency;

  const creditNoteTotal = round2(creditNote.total);
  const alreadyRefundedAmount = round2(creditNote.refundedAmount || 0);
  const remainingCreditBalance = round2(
    Math.max(0, creditNoteTotal - alreadyRefundedAmount)
  );

  // Calculate total issued credits on this invoice
  const issuedCredits = invoice.creditNotes.filter((cn: any) => cn.status === "Issued");
  const totalCreditsIssued = round2(
    issuedCredits.reduce((sum: number, cn: any) => sum + cn.total, 0)
  );

  // Net invoice amount after all credits
  const netInvoiceObligation = round2(
    Math.max(0, invoice.total - totalCreditsIssued)
  );

  // Total cash actually paid by customer on this invoice
  const invoicePaidAmount = round2(invoice.paidAmount || 0);

  // Customer overpayment: actual cash collected minus net obligation
  // For an unpaid invoice (paidAmount = 0), customerOverpayment is 0
  // For a fully paid invoice (paidAmount = 1000, credit = 400), overpayment is 400
  const customerOverpayment = round2(
    Math.max(0, invoicePaidAmount - netInvoiceObligation)
  );

  // Total refunds already recorded across all credit notes of this invoice
  const allInvoiceRefunds = await prismaClient.customerRefund.findMany({
    where: { invoiceId: invoice.id },
  });
  const totalRefundedOnInvoice = round2(
    allInvoiceRefunds.reduce((sum: number, rf: any) => sum + rf.amount, 0)
  );

  // Available cash overpayment remaining to be refunded
  const availableOverpaymentToRefund = round2(
    Math.max(0, customerOverpayment - (totalRefundedOnInvoice - alreadyRefundedAmount))
  );

  const maxRefundableAmount = round2(
    Math.min(remainingCreditBalance, availableOverpaymentToRefund)
  );

  let canRefund = false;
  let reasonNotRefundable: string | undefined;

  if (creditNote.status !== "Issued") {
    reasonNotRefundable = `Credit Note ${creditNote.creditNoteNumber} is "${creditNote.status}". Only "Issued" credit notes can be refunded.`;
  } else if (remainingCreditBalance <= 0) {
    reasonNotRefundable = `Credit Note ${creditNote.creditNoteNumber} has already been fully refunded.`;
  } else if (invoicePaidAmount <= 0) {
    reasonNotRefundable = `Original Invoice ${invoice.invoiceNumber} is unpaid (0 ${currency} paid). The credit note reduces the balance due; no customer cash was received to refund.`;
  } else if (maxRefundableAmount <= 0) {
    reasonNotRefundable = `No refundable cash overpayment exists on Invoice ${invoice.invoiceNumber}. Total paid (${invoicePaidAmount} ${currency}) covers the net obligation (${netInvoiceObligation} ${currency}) or has already been refunded.`;
  } else {
    canRefund = true;
  }

  return {
    creditNoteId: creditNote.id,
    creditNoteNumber: creditNote.creditNoteNumber,
    creditNoteTotal,
    creditNoteRefundedAmount: alreadyRefundedAmount,
    remainingCreditBalance,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    invoiceTotal: invoice.total,
    invoicePaidAmount,
    totalCreditsIssued,
    netInvoiceObligation,
    customerOverpayment,
    maxRefundableAmount,
    currency,
    clientId: creditNote.clientId,
    clientName: creditNote.client.name,
    canRefund,
    reasonNotRefundable,
    existingRefunds: creditNote.refunds.map((rf: any) => ({
      id: rf.id,
      refundNumber: rf.refundNumber,
      refundDate: rf.refundDate.toISOString(),
      amount: rf.amount,
      paymentMethod: rf.paymentMethod,
      reference: rf.reference,
    })),
  };
}

/**
 * Creates a Customer Refund linked to an issued Credit Note.
 * Atomic and decimal-safe.
 */
export async function createCustomerRefund(
  data: {
    creditNoteId: string;
    amount: number;
    refundDate?: string | Date;
    paymentMethod?: string;
    reference?: string;
    notes?: string;
  },
  prismaClient: any = prisma
) {
  return await prismaClient.$transaction(async (tx: any) => {
    const eligibility = await getCreditNoteRefundEligibility(data.creditNoteId, tx);
    if (!eligibility) {
      throw new Error("Credit Note not found.");
    }

    if (!eligibility.canRefund) {
      throw new Error(eligibility.reasonNotRefundable || "This credit note cannot be refunded.");
    }

    const requestedAmount = round2(Number(data.amount) || 0);

    if (requestedAmount <= 0) {
      throw new Error("Refund amount must be greater than zero.");
    }

    if (requestedAmount > round2(eligibility.maxRefundableAmount + 0.01)) {
      throw new Error(
        `Refund amount (${requestedAmount} ${eligibility.currency}) exceeds maximum refundable balance (${eligibility.maxRefundableAmount} ${eligibility.currency}).`
      );
    }

    // Generate sequential Refund Number: RF-00001
    const business = await tx.business.findFirst();
    const count = await tx.customerRefund.count({ where: { businessId: business.id } });
    const refundNumber = `RF-${String(count + 1).padStart(5, "0")}`;

    const refund = await tx.customerRefund.create({
      data: {
        businessId: business.id,
        clientId: eligibility.clientId,
        creditNoteId: eligibility.creditNoteId,
        invoiceId: eligibility.invoiceId,
        refundNumber,
        refundDate: data.refundDate ? new Date(data.refundDate) : new Date(),
        amount: requestedAmount,
        currency: eligibility.currency,
        paymentMethod: data.paymentMethod || "Bank Transfer",
        reference: data.reference || null,
        notes: data.notes || null,
      },
    });

    // Update refundedAmount on CreditNote atomically
    const newRefunded = round2(eligibility.creditNoteRefundedAmount + requestedAmount);
    await tx.creditNote.update({
      where: { id: eligibility.creditNoteId },
      data: { refundedAmount: newRefunded },
    });

    return await tx.customerRefund.findUnique({
      where: { id: refund.id },
      include: {
        creditNote: true,
        client: true,
        invoice: true,
      },
    });
  });
}
