import { prisma } from "@/lib/prisma";

export interface CalculateItemInput {
  quantity: number;
  rate: number;
  taxRate?: number;
  discount?: number; // percentage
}

export interface CalculationResult {
  items: {
    quantity: number;
    rate: number;
    taxRate: number;
    discount: number;
    amount: number; // net before tax
    taxAmount: number;
    total: number; // amount + taxAmount
  }[];
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
}

/**
 * Set of count-based (discrete integer) units.
 * For these units, quantities must be positive whole numbers (1, 2, 3...)
 * and UI inputs increment by 1.
 */
export const COUNT_BASED_UNITS = new Set([
  "pcs",
  "pc",
  "piece",
  "pieces",
  "units",
  "unit",
  "items",
  "item",
  "nos",
  "no",
  "box",
  "boxes",
  "set",
  "sets",
  "pack",
  "packs",
]);

/**
 * Checks whether a given unit is count-based (discrete whole numbers only).
 */
export function isCountBasedUnit(unit?: string | null): boolean {
  if (!unit) return false;
  const normalized = unit.trim().toLowerCase();
  return COUNT_BASED_UNITS.has(normalized);
}

/**
 * Validates whether a quantity is valid for the given unit.
 * For count-based units, must be a positive integer.
 * For measurement/time/service units, must be a positive number.
 */
export function validateQuantityForUnit(
  quantity: number,
  unit?: string | null
): { valid: boolean; error?: string } {
  if (isNaN(quantity) || quantity <= 0) {
    return { valid: false, error: "Quantity must be greater than zero." };
  }

  if (isCountBasedUnit(unit)) {
    const isInteger = Math.abs(quantity - Math.round(quantity)) < 1e-6;
    if (!isInteger) {
      return {
        valid: false,
        error: `For count-based unit "${unit}", quantity must be a whole number (integer). Fractional values like ${quantity} are not permitted.`,
      };
    }
  }

  return { valid: true };
}

/**
 * Decimal-safe round to 2 decimal places.
 */
export function round2(num: number): number {
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Calculate decimal-safe financial totals for line items and invoice/quotation.
 */
export function calculateInvoiceTotals(
  items: CalculateItemInput[],
  discountType: "PERCENT" | "FLAT" = "PERCENT",
  discountValue: number = 0
): CalculationResult {
  const calculatedItems = items.map((item) => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const rate = Math.max(0, Number(item.rate) || 0);
    const taxRate = Math.max(0, Number(item.taxRate) || 0);
    const discount = Math.max(0, Math.min(100, Number(item.discount) || 0));

    const rawBase = round2(qty * rate);
    const itemDiscountAmt = round2(rawBase * (discount / 100));
    const netAmount = round2(Math.max(0, rawBase - itemDiscountAmt));
    const taxAmount = round2(netAmount * (taxRate / 100));
    const total = round2(netAmount + taxAmount);

    return {
      quantity: qty,
      rate,
      taxRate,
      discount,
      amount: netAmount,
      taxAmount,
      total,
    };
  });

  const subtotal = round2(
    calculatedItems.reduce((acc, curr) => acc + curr.amount, 0)
  );

  let discountTotal = 0;
  if (discountType === "PERCENT") {
    const val = Math.max(0, Math.min(100, Number(discountValue) || 0));
    discountTotal = round2(subtotal * (val / 100));
  } else {
    const val = Math.max(0, Number(discountValue) || 0);
    discountTotal = round2(Math.min(subtotal, val));
  }

  const taxTotal = round2(
    calculatedItems.reduce((acc, curr) => acc + curr.taxAmount, 0)
  );

  const grandTotal = round2(Math.max(0, subtotal - discountTotal + taxTotal));

  return {
    items: calculatedItems,
    subtotal,
    discountTotal,
    taxTotal,
    grandTotal,
  };
}

/**
 * Generate unique incremented invoice number (e.g. A00001, A00002).
 */
export async function generateNextInvoiceNumber(
  prefix: string = "A",
  prismaClient: any = prisma
): Promise<string> {
  const [latestInvoices, latestMovements] = await Promise.all([
    prismaClient.invoice.findMany({
      where: {
        invoiceNumber: {
          startsWith: prefix,
        },
      },
      select: { invoiceNumber: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prismaClient.stockMovement.findMany({
      where: {
        reference: {
          startsWith: `INV-${prefix}`,
        },
      },
      select: { reference: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  let maxNum = 0;
  for (const inv of latestInvoices) {
    const digits = inv.invoiceNumber.slice(prefix.length);
    const parsed = parseInt(digits, 10);
    if (!isNaN(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }

  for (const m of latestMovements) {
    if (m.reference) {
      const invNum = m.reference.replace(/^INV-/, "");
      if (invNum.startsWith(prefix)) {
        const digits = invNum.slice(prefix.length);
        const parsed = parseInt(digits, 10);
        if (!isNaN(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      }
    }
  }

  const nextNum = maxNum + 1;
  const padded = String(nextNum).padStart(5, "0");
  return `${prefix}${padded}`;
}

/**
 * Generate unique incremented quotation number (e.g. Q00001, Q00002).
 */
export async function generateNextQuotationNumber(
  prefix: string = "Q"
): Promise<string> {
  const latestQuotes = await prisma.quotation.findMany({
    where: {
      quotationNumber: {
        startsWith: prefix,
      },
    },
    select: { quotationNumber: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  let maxNum = 0;
  for (const q of latestQuotes) {
    const digits = q.quotationNumber.slice(prefix.length);
    const parsed = parseInt(digits, 10);
    if (!isNaN(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }

  const nextNum = maxNum + 1;
  const padded = String(nextNum).padStart(5, "0");
  return `${prefix}${padded}`;
}

/**
 * Decimal-safe expense total calculator.
 * Returns rounded base amount, calculated tax amount, and total.
 */
export function calculateExpenseTotals(
  amount: number,
  taxRate: number = 0
): {
  amount: number;
  taxAmount: number;
  totalAmount: number;
} {
  const cleanAmount = Math.max(0, Number(amount) || 0);
  const cleanTaxRate = Math.max(0, Number(taxRate) || 0);

  // Use integer cents for precision
  const amountCents = Math.round(cleanAmount * 100);
  const taxCents = Math.round((amountCents * cleanTaxRate) / 100);
  const totalCents = amountCents + taxCents;

  return {
    amount: amountCents / 100,
    taxAmount: taxCents / 100,
    totalAmount: totalCents / 100,
  };
}

/**
 * Generate unique incremented expense reference number (e.g. EXP-00001, EXP-00002).
 */
export async function generateNextExpenseNumber(
  prefix: string = "EXP-"
): Promise<string> {
  const latestExpenses = await prisma.expense.findMany({
    where: {
      expenseNumber: {
        startsWith: prefix,
      },
    },
    select: { expenseNumber: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  let maxNum = 0;
  for (const exp of latestExpenses) {
    if (!exp.expenseNumber) continue;
    const digits = exp.expenseNumber.slice(prefix.length);
    const parsed = parseInt(digits, 10);
    if (!isNaN(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }

  const nextNum = maxNum + 1;
  const padded = String(nextNum).padStart(5, "0");
  return `${prefix}${padded}`;
}

/**
 * Generate unique incremented payment receipt number (e.g. PR-00001, PR-00002).
 */
export async function generateNextPaymentReceiptNumber(
  prefix: string = "PR-"
): Promise<string> {
  const latestReceipts = await prisma.paymentReceipt.findMany({
    where: {
      receiptNumber: {
        startsWith: prefix,
      },
    },
    select: { receiptNumber: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  let maxNum = 0;
  for (const r of latestReceipts) {
    if (!r.receiptNumber) continue;
    const digits = r.receiptNumber.slice(prefix.length);
    const parsed = parseInt(digits, 10);
    if (!isNaN(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }

  const nextNum = maxNum + 1;
  const padded = String(nextNum).padStart(5, "0");
  return `${prefix}${padded}`;
}

/**
 * Generate unique incremented payout receipt number (e.g. PO-00001, PO-00002).
 */
export async function generateNextPayoutReceiptNumber(
  prefix: string = "PO-"
): Promise<string> {
  const latestPayouts = await prisma.payoutReceipt.findMany({
    where: {
      receiptNumber: {
        startsWith: prefix,
      },
    },
    select: { receiptNumber: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  let maxNum = 0;
  for (const p of latestPayouts) {
    if (!p.receiptNumber) continue;
    const digits = p.receiptNumber.slice(prefix.length);
    const parsed = parseInt(digits, 10);
    if (!isNaN(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }

  const nextNum = maxNum + 1;
  const padded = String(nextNum).padStart(5, "0");
  return `${prefix}${padded}`;
}
