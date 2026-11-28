import { describe, expect, it, vi } from "vitest";
import { readSaleForm, readSaleState, saleMessageFromAddress } from "./book-sale-server";

// P7a: reading a book's sale for the editor and Admin. A read error or
// a half row shows no box at all (fail closed).

function db(result: { data: unknown; error: { code?: string } | null }) {
  return { rpc: vi.fn(() => Promise.resolve(result)) } as unknown as Parameters<typeof readSaleState>[0];
}

const ROW = {
  normal_price_all: 399,
  earliest_first_day: "2026-11-28",
  sale_price_all: 299,
  first_day: "2026-12-01",
  last_day: "2026-12-05",
  set_by: "staff",
  status: "planned",
};

describe("readSaleState", () => {
  it("reads a sale", async () => {
    const d = db({ data: [ROW], error: null });
    expect(await readSaleState(d, "staff_book_sale_state", "b1")).toEqual({
      normalPriceAll: 399,
      earliestFirstDay: "2026-11-28",
      sale: { salePriceAll: 299, firstDay: "2026-12-01", lastDay: "2026-12-05", setBy: "staff", status: "planned" },
    });
    expect((d as unknown as { rpc: ReturnType<typeof vi.fn> }).rpc).toHaveBeenCalledWith("staff_book_sale_state", { p_book_id: "b1" });
  });

  it("reads no sale", async () => {
    const row = { ...ROW, sale_price_all: null, first_day: null, last_day: null, set_by: null, status: null };
    expect((await readSaleState(db({ data: [row], error: null }), "book_sale_state", "b1"))?.sale).toBeNull();
  });

  it("shows no box on an error, no row or a broken row", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await readSaleState(db({ data: null, error: { code: "42501" } }), "book_sale_state", "b1")).toBeNull();
    expect(await readSaleState(db({ data: [], error: null }), "book_sale_state", "b1")).toBeNull();
    expect(await readSaleState(db({ data: [{ ...ROW, normal_price_all: "399" }], error: null }), "book_sale_state", "b1")).toBeNull();
    // A sale with an unknown status is not shown as a sale.
    expect((await readSaleState(db({ data: [{ ...ROW, status: "ended" }], error: null }), "book_sale_state", "b1"))?.sale).toBeNull();
  });
});

describe("readSaleForm", () => {
  function form(price: string | null, first: string | null, last: string | null) {
    const f = new FormData();
    if (price !== null) f.set("salePrice", price);
    if (first !== null) f.set("saleFirstDay", first);
    if (last !== null) f.set("saleLastDay", last);
    return f;
  }
  it("reads whole lek and two days", () => {
    expect(readSaleForm(form("299", "2026-12-01", "2026-12-05"))).toEqual({ priceAll: 299, firstDay: "2026-12-01", lastDay: "2026-12-05" });
  });
  it("names the field that is not even shaped right", () => {
    expect(readSaleForm(form("299.5", "2026-12-01", "2026-12-05"))).toBe("price_invalid");
    expect(readSaleForm(form(null, "2026-12-01", "2026-12-05"))).toBe("price_invalid");
    expect(readSaleForm(form("1234567", "2026-12-01", "2026-12-05"))).toBe("price_invalid");
    expect(readSaleForm(form("299", null, "2026-12-05"))).toBe("days_missing");
    expect(readSaleForm(form("299", "2026-12-01", "05/12/2026"))).toBe("days_missing");
  });
});

describe("saleMessageFromAddress", () => {
  it("turns the address answer into the box's message", () => {
    expect(saleMessageFromAddress("ok", null)).toEqual({ kind: "ok", text: "Oferta u ruajt." });
    expect(saleMessageFromAddress("mbyll", null, "en")).toEqual({ kind: "ok", text: "Sale ended." });
    expect(saleMessageFromAddress("too_soon", { normalPriceAll: 399, earliestFirstDay: "2026-12-28", sale: null })).toEqual({
      kind: "error",
      text: "Oferta mund të nisë më së shpejti më 28 dhjetor.",
    });
    expect(saleMessageFromAddress("error", null)?.kind).toBe("error");
    expect(saleMessageFromAddress("<script>", null)).toBeNull();
    expect(saleMessageFromAddress(undefined, null)).toBeNull();
    expect(saleMessageFromAddress(["ok"], null)).toBeNull();
  });
});
