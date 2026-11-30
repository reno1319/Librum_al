import { describe, expect, it } from "vitest";
import {
  addDays,
  cartSaleEndedNote,
  daysBetween,
  formatSaleDay,
  formatSaleDays,
  formatSaleDaysEn,
  liveSale,
  priceTodayAll,
  priceTodayLabel,
  saleEndsLine,
  saleResultMessage,
  saleResultMessageEn,
  salePercentOff,
  tiranaDateOnly,
  type SaleResult,
} from "./book-sale";

// P7a: the pure sale rules shared by the book page, the editor and Admin.

describe("liveSale", () => {
  it("returns the sale shown today", () => {
    expect(liveSale({ price_all: 399, sale_price_all: 299, sale_ends_on: "2026-12-05" })).toEqual({
      salePriceAll: 299,
      normalPriceAll: 399,
      endsOn: "2026-12-05",
      percentOff: 25,
    });
  });

  it("treats anything the database never stores as no sale", () => {
    expect(liveSale({ price_all: 399 })).toBeNull();
    expect(liveSale({ price_all: 399, sale_price_all: null, sale_ends_on: null })).toBeNull();
    expect(liveSale({ price_all: 399, sale_price_all: 299, sale_ends_on: null })).toBeNull();
    expect(liveSale({ price_all: 399, sale_price_all: 399, sale_ends_on: "2026-12-05" })).toBeNull();
    expect(liveSale({ price_all: 399, sale_price_all: 450, sale_ends_on: "2026-12-05" })).toBeNull();
    expect(liveSale({ price_all: 399, sale_price_all: 98, sale_ends_on: "2026-12-05" })).toBeNull();
    expect(liveSale({ price_all: 399, sale_price_all: 299.5, sale_ends_on: "2026-12-05" })).toBeNull();
    expect(liveSale({ price_all: null, sale_price_all: 299, sale_ends_on: "2026-12-05" })).toBeNull();
  });
});

describe("priceToday", () => {
  it("is the sale price during a sale, else the normal price", () => {
    expect(priceTodayAll({ price_all: 399, sale_price_all: 299, sale_ends_on: "2026-12-05" })).toBe(299);
    expect(priceTodayAll({ price_all: 399, sale_price_all: null })).toBe(399);
    expect(priceTodayAll({ price_all: 0 })).toBe(0);
    expect(priceTodayLabel({ price_all: 1299, sale_price_all: 999, sale_ends_on: "2026-12-05" })).toBe("999 lekë");
  });
});

describe("salePercentOff", () => {
  it("rounds down, so it never claims more than it is", () => {
    expect(salePercentOff(399, 299)).toBe(25);
    expect(salePercentOff(300, 199)).toBe(33);
    expect(salePercentOff(1000, 999)).toBe(0);
    expect(salePercentOff(200, 99)).toBe(50);
  });
});

describe("days", () => {
  it("formats Albanian and English days", () => {
    expect(formatSaleDay("2026-12-05")).toBe("5 dhjetor");
    expect(formatSaleDay("2027-01-01")).toBe("1 janar");
    expect(saleEndsLine("2026-12-05")).toBe("Oferta mbaron më 5 dhjetor");
    expect(formatSaleDays("2026-12-01", "2026-12-05")).toBe("1–5 dhjetor");
    expect(formatSaleDays("2026-11-28", "2026-12-05")).toBe("28 nëntor – 5 dhjetor");
    expect(formatSaleDays("2026-12-05", "2026-12-05")).toBe("5 dhjetor");
    expect(formatSaleDaysEn("2026-12-01", "2026-12-05")).toBe("1–5 Dec");
    expect(formatSaleDaysEn("2026-11-28", "2026-12-05")).toBe("28 Nov – 5 Dec");
  });

  it("counts and adds whole days across months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-11-28", 29)).toBe("2026-12-27");
    expect(daysBetween("2026-11-28", "2026-12-27")).toBe(29);
  });

  it("reads the day in Tirana, not UTC", () => {
    // 23:30 UTC on 28 Nov is 00:30 on 29 Nov in Tirana (UTC+1).
    expect(tiranaDateOnly(Date.parse("2026-11-28T23:30:00Z"))).toBe("2026-11-29");
    // 22:30 UTC on 30 Jun is 00:30 on 1 Jul in Tirana (UTC+2, summer).
    expect(tiranaDateOnly(Date.parse("2026-06-30T22:30:00Z"))).toBe("2026-07-01");
  });
});

describe("cartSaleEndedNote", () => {
  const ended = { price_all: 399, sale_price_all: null, sale_ends_on: null, sale_last_ended_at: "2026-12-05T23:00:00Z" };

  it("notes a sale that ended after the line was added (its last day, Tirana)", () => {
    expect(cartSaleEndedNote(ended, "2026-12-01T10:00:00Z")).toBe("Oferta mbaroi më 5 dhjetor");
  });

  it("says nothing for a line added after the sale ended, or while one is on", () => {
    expect(cartSaleEndedNote(ended, "2026-12-06T10:00:00Z")).toBeNull();
    expect(cartSaleEndedNote({ ...ended, sale_price_all: 299, sale_ends_on: "2026-12-20" }, "2026-12-01T10:00:00Z")).toBeNull();
    expect(cartSaleEndedNote({ price_all: 399 }, "2026-12-01T10:00:00Z")).toBeNull();
    expect(cartSaleEndedNote(ended, "not a date")).toBeNull();
  });
});

describe("saleResultMessage", () => {
  const ALL: SaleResult[] = [
    "ok", "not_found", "not_published", "not_paid", "price_invalid", "price_not_below", "first_day_past",
    "last_day_past", "last_before_first", "too_long", "too_soon", "staff_sale", "author_sale", "no_sale", "days_missing",
  ];

  it("has one sentence for every answer, in Albanian and English", () => {
    for (const r of ALL) {
      expect(saleResultMessage(r, "2026-12-28").length).toBeGreaterThan(5);
      expect(saleResultMessageEn(r, "2026-12-28").length).toBeGreaterThan(5);
    }
    expect(saleResultMessage("too_soon", "2026-12-28")).toBe("Oferta mund të nisë më së shpejti më 28 dhjetor.");
    expect(saleResultMessageEn("too_soon", "2026-12-28")).toBe("The earliest first day is 28 Dec.");
    expect(saleResultMessage("ok", null)).toBe("Oferta u ruajt.");
  });
});
