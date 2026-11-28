import { beforeEach, describe, expect, it, vi } from "vitest";

// P7a (bp12 b): the author's sale actions. The database checks who and
// every rule; these only pass the form on and show the answer.
class RedirectSignal extends Error {}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new RedirectSignal(url);
  },
}));
const revalidated: string[] = [];
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => revalidated.push(p) }));

let user: { id: string } | null;
let rpcResult: { data: unknown; error: { code?: string; message: string } | null };
const rpcCalls: { name: string; args: unknown }[] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: () =>
    Promise.resolve({
      auth: { getUser: () => Promise.resolve({ data: { user } }) },
      rpc: (name: string, args: unknown) => (rpcCalls.push({ name, args }), Promise.resolve(rpcResult)),
    }),
}));

const { saveBookSale, endBookSale } = await import("./sale-actions");
const BOOK = "33333333-3333-4333-8333-333333333333";
const BACK = `/dashboard/books/${BOOK}/editor?tab=pricing&oferta=`;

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

describe("author sale actions", () => {
  beforeEach(() => {
    user = { id: "author-1" };
    rpcCalls.length = 0;
    revalidated.length = 0;
    rpcResult = { data: "ok", error: null };
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("saves through set_book_sale and returns to the sale box", async () => {
    expect(await target(saveBookSale(BOOK, form(" 299 ", "2026-12-01", "2026-12-05")))).toBe(`${BACK}ok#pricing-sale`);
    expect(rpcCalls).toEqual([
      { name: "set_book_sale", args: { p_book_id: BOOK, p_sale_price_all: 299, p_first_day: "2026-12-01", p_last_day: "2026-12-05" } },
    ]);
    expect(revalidated).toEqual([`/libra/${BOOK}`]);
  });

  it("shows the database's refusal, or error", async () => {
    rpcResult = { data: "staff_sale", error: null };
    expect(await target(saveBookSale(BOOK, form("299", "2026-12-01", "2026-12-05")))).toBe(`${BACK}staff_sale#pricing-sale`);
    rpcResult = { data: null, error: { code: "P0001", message: "x" } };
    expect(await target(saveBookSale(BOOK, form("299", "2026-12-01", "2026-12-05")))).toBe(`${BACK}error#pricing-sale`);
  });

  it("a signed-out reader, a bad id or a malformed form calls nothing", async () => {
    user = null;
    expect(await target(endBookSale(BOOK))).toBe(`/login?next=/dashboard/books/${BOOK}/editor`);
    user = { id: "author-1" };
    expect(await target(saveBookSale("nope", form("299", "2026-12-01", "2026-12-05")))).toBe("/dashboard");
    expect(await target(saveBookSale(BOOK, form("", "2026-12-01", "2026-12-05")))).toBe(`${BACK}price_invalid#pricing-sale`);
    expect(await target(saveBookSale(BOOK, form("299", "2026-12-01", "5.12.2026")))).toBe(`${BACK}days_missing#pricing-sale`);
    expect(rpcCalls).toEqual([]);
  });

  it("ends or cancels the sale", async () => {
    expect(await target(endBookSale(BOOK))).toBe(`${BACK}mbyll#pricing-sale`);
    expect(rpcCalls).toEqual([{ name: "end_book_sale", args: { p_book_id: BOOK } }]);
  });
});
