/** Money is always stored and calculated as integer minor units (1/100 TZS). */

export const CURRENCY = "TZS";

export function toMinor(amount: number): number {
  if (!Number.isFinite(amount)) throw new Error("Invalid amount");
  return Math.round(amount * 100);
}

export function formatMoney(minor: number, currency: string = CURRENCY): string {
  const hasFraction = minor % 100 !== 0;
  return new Intl.NumberFormat("en-TZ", {
    style: "currency",
    currency,
    currencyDisplay: "code",
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

export function formatMoneyPlain(minor: number): string {
  const hasFraction = minor % 100 !== 0;
  return new Intl.NumberFormat("en-TZ", {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

export function percentOf(minor: number, basisPoints: number): number {
  if (basisPoints <= 0) return 0;
  return Math.round((minor * basisPoints) / 10_000);
}

export interface LineInput {
  unitPriceMinor: number;
  quantity: number;
}

export function lineTotal(line: LineInput): number {
  if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
    throw new Error("Quantity must be a positive integer");
  }
  if (!Number.isInteger(line.unitPriceMinor) || line.unitPriceMinor < 0) {
    throw new Error("Unit price must be a non-negative integer");
  }
  return line.unitPriceMinor * line.quantity;
}

export function sumLines(lines: LineInput[]): number {
  return lines.reduce((total, line) => total + lineTotal(line), 0);
}

/**
 * Server-authoritative order total. Never accepts a client total.
 * Delivery fee is charged once per seller group that ships.
 */
export function calculateTotals(input: {
  lines: LineInput[];
  deliveryFeePerSellerMinor?: number;
  sellerCount?: number;
  discountMinor?: number;
}): {
  subtotalMinor: number;
  deliveryTotalMinor: number;
  discountTotalMinor: number;
  grandTotalMinor: number;
} {
  const subtotalMinor = sumLines(input.lines);
  const deliveryTotalMinor =
    (input.deliveryFeePerSellerMinor ?? 0) * Math.max(input.sellerCount ?? 0, 0);
  const discountTotalMinor = Math.max(0, Math.min(input.discountMinor ?? 0, subtotalMinor));
  return {
    subtotalMinor,
    deliveryTotalMinor,
    discountTotalMinor,
    grandTotalMinor: subtotalMinor + deliveryTotalMinor - discountTotalMinor,
  };
}
