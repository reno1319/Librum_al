import { beforeEach, describe, expect, it, vi } from "vitest";

// P7a (bp12 b, sp5 a): staff sale actions. requireStaff and redirect are
// mocked; a redirect is modelled as the throw Next really does.
class RedirectSignal extends Error {}
const mockRequireStaff = vi.fn();
vi.mock("@/lib/staff", () => ({ requireStaff: (permission: string) => mockRequireStaff(permission) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new RedirectSignal(url);
  },
}));
const revalidated: string[] = [];
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => revalidated.push(p) }));

let rpcResult: { data: unknown; error: { code?: string; message: string } | null };
const rpcCalls: { name: string; args: unknown }[] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: () =>
    Promise.resolve({
      rpc: (name: string, args: unknown) => (rpcCalls.push({ name, args }), Promise.resolve(rpcResult)),
    }),
}));

const { staffSaveBookSale, staffEndBookSale } = await import("./sale-actions");
const BOOK = "22222222-2222-4222-8222-222222222222";

function form(price: string, first: string, last: string) {
  const f = new FormData();
  f.set("salePrice", price);
  f.set("saleFirstDay", first);
  f.set("saleLastDay", last);
  return f;
}

async function target(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof RedirectSignal) return e.message;
    throw e;
  }
  throw new Error("no redirect");
}

describe("staff sale actions", () => {
  beforeEach(() => {
    mockRequireStaff.mockReset();
    mockRequireStaff.mockResolvedValue({ userId: "staff-1", role: "admin" });
    rpcCalls.length = 0;
    revalidated.length = 0;
    rpcResult = { data: "ok", error: null };
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("checks catalog.feature, passes the form to staff_set_book_sale and shows its answer", async () => {
    expect(await target(staffSaveBookSale(BOOK, form("299", "2026-12-01", "2026-12-05")))).toBe(
      `/admin/books/${BOOK}?oferta=ok#pricing-sale`,
    );
    expect(mockRequireStaff).toHaveBeenCalledWith("catalog.feature");
    expect(rpcCalls).toEqual([
      { name: "staff_set_book_sale", args: { p_book_id: BOOK, p_sale_price_all: 299, p_first_day: "2026-12-01", p_last_day: "2026-12-05" } },
    ]);
    expect(revalidated).toEqual([`/libra/${BOOK}`]);
  });

  it("passes a refusal through, and an unknown answer or an error as error", async () => {
    rpcResult = { data: "too_soon", error: null };
    expect(await target(staffSaveBookSale(BOOK, form("299", "2026-12-01", "2026-12-05")))).toContain("oferta=too_soon");
    rpcResult = { data: "something_else", error: null };
    expect(await target(staffSaveBookSale(BOOK, form("299", "2026-12-01", "2026-12-05")))).toContain("oferta=error");
    rpcResult = { data: null, error: { code: "42501", message: "not authorized" } };
    expect(await target(staffSaveBookSale(BOOK, form("299", "2026-12-01", "2026-12-05")))).toContain("oferta=error");
  });

  it("a malformed form calls nothing", async () => {
    expect(await target(staffSaveBookSale(BOOK, form("2,99", "2026-12-01", "2026-12-05")))).toContain("oferta=price_invalid");
    expect(await target(staffSaveBookSale(BOOK, form("299", "", "2026-12-05")))).toContain("oferta=days_missing");
    expect(rpcCalls).toEqual([]);
  });

  it("a refused staff check or a bad id calls nothing", async () => {
    mockRequireStaff.mockRejectedValue(new RedirectSignal("/admin"));
    expect(await target(staffEndBookSale(BOOK))).toBe("/admin");
    mockRequireStaff.mockResolvedValue({ userId: "staff-1", role: "admin" });
    expect(await target(staffEndBookSale("not-a-uuid"))).toBe("/admin/books");
    expect(rpcCalls).toEqual([]);
  });

  it("ends a sale", async () => {
    expect(await target(staffEndBookSale(BOOK))).toBe(`/admin/books/${BOOK}?oferta=mbyll#pricing-sale`);
    expect(rpcCalls).toEqual([{ name: "staff_end_book_sale", args: { p_book_id: BOOK } }]);
    rpcResult = { data: "no_sale", error: null };
    expect(await target(staffEndBookSale(BOOK))).toContain("oferta=no_sale");
  });
});
