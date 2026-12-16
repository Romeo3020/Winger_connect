import { describe, expect, it } from "vitest";
import {
  calculateTotals,
  formatMoney,
  lineTotal,
  percentOf,
  sumLines,
  toMinor,
} from "@/lib/money";

describe("money", () => {
  it("converts major units to integer minor units without float drift", () => {
    expect(toMinor(45_000)).toBe(4_500_000);
    expect(toMinor(0.1 + 0.2)).toBe(30);
  });

  it("rejects non-finite amounts", () => {
    expect(() => toMinor(Number.NaN)).toThrow();
    expect(() => toMinor(Number.POSITIVE_INFINITY)).toThrow();
  });

  it("computes line totals and rejects invalid quantities", () => {
    expect(lineTotal({ unitPriceMinor: 12_500, quantity: 3 })).toBe(37_500);
    expect(() => lineTotal({ unitPriceMinor: 100, quantity: 0 })).toThrow();
    expect(() => lineTotal({ unitPriceMinor: 100, quantity: 1.5 })).toThrow();
    expect(() => lineTotal({ unitPriceMinor: -1, quantity: 1 })).toThrow();
  });

  it("charges delivery once per seller group", () => {
    const totals = calculateTotals({
      lines: [
        { unitPriceMinor: 10_000, quantity: 2 },
        { unitPriceMinor: 5_000, quantity: 1 },
      ],
      deliveryFeePerSellerMinor: 5_000,
      sellerCount: 2,
    });
    expect(totals.subtotalMinor).toBe(25_000);
    expect(totals.deliveryTotalMinor).toBe(10_000);
    expect(totals.grandTotalMinor).toBe(35_000);
  });

  it("never lets a discount exceed the subtotal", () => {
    const totals = calculateTotals({
      lines: [{ unitPriceMinor: 1_000, quantity: 1 }],
      discountMinor: 50_000,
    });
    expect(totals.discountTotalMinor).toBe(1_000);
    expect(totals.grandTotalMinor).toBe(0);
  });

  it("calculates basis-point commission with rounding", () => {
    expect(percentOf(10_000, 0)).toBe(0);
    expect(percentOf(10_000, 250)).toBe(250);
    expect(percentOf(999, 333)).toBe(33);
  });

  it("formats TZS amounts in major units without unnecessary decimals", () => {
    const formatted = formatMoney(4_500_000);
    expect(formatted).toContain("45,000");
    expect(formatted).not.toContain(".00");
    expect(formatMoney(1_234)).toContain("12.34");
  });

  it("sums lines exactly", () => {
    expect(sumLines([{ unitPriceMinor: 1, quantity: 1 }, { unitPriceMinor: 2, quantity: 3 }])).toBe(7);
  });
});
