import { describe, expect, it, vi } from "vitest";
import {
  currentLibrumAuthorShare,
  librumAuthorLinkWorks,
  formatSharePercent,
  LIBRUM_AUTHOR_LINK_CODE,
  normalizeLibrumAuthorEmail,
  normalizeLibrumAuthorName,
  parseSharePercent,
  readLibrumAuthorLink,
  readLibrumAuthorSales,
  summarizeLibrumAuthorSales,
  waitUntilElapsed,
} from "./librum-authors";

// PUB build 2: the share in percent (b2q1 a), the author's form fields,
// and how the database's sales rows become the page's numbers.
describe("parseSharePercent / formatSharePercent", () => {
  it.each([
    ["40", 4000],
    ["40%", 4000],
    [" 37,5 ", 3750],
    ["37.25", 3725],
    ["0", 0],
    ["100", 10000],
  ])("%s -> %d basis points", (raw, bps) => {
    expect(parseSharePercent(raw)).toBe(bps);
  });

  it.each(["", "abc", "-1", "100.01", "101", "40,123", "4 0", "1e2"])("refuses %s", (raw) => {
    expect(parseSharePercent(raw)).toBeNull();
  });

  it("refuses a non-string", () => {
    expect(parseSharePercent(null)).toBeNull();
    expect(parseSharePercent(new File([], "x"))).toBeNull();
  });

  it.each([
    [4000, "40%"],
    [3750, "37,5%"],
    [3725, "37,25%"],
    [5, "0,05%"],
    [0, "0%"],
    [10000, "100%"],
  ])("%d -> %s", (bps, text) => {
    expect(formatSharePercent(bps)).toBe(text);
  });
});

describe("currentLibrumAuthorShare", () => {
  const at = new Date("2026-12-05T10:00:00Z");
  it("takes the newest share that has started, never a later one", () => {
    const shares = [
      { id: "later", effective_from: "2026-12-06T00:00:00Z" },
      { id: "now", effective_from: "2026-12-05T10:00:00Z" },
      { id: "old", effective_from: "2026-11-01T00:00:00Z" },
    ];
    expect(currentLibrumAuthorShare(shares, at)?.id).toBe("now");
  });
  it("is null before any share started", () => {
    expect(currentLibrumAuthorShare([], at)).toBeNull();
    expect(currentLibrumAuthorShare([{ effective_from: "2026-12-06T00:00:00Z" }], at)).toBeNull();
  });
});

describe("librumAuthorLinkWorks", () => {
  const at = new Date("2026-12-05T10:00:00Z");
  it("works until it expires or a newer link stops it", () => {
    expect(librumAuthorLinkWorks({ revoked_at: null, expires_at: "2026-12-05T10:00:01Z" }, at)).toBe(true);
    expect(librumAuthorLinkWorks({ revoked_at: null, expires_at: "2026-12-05T10:00:00Z" }, at)).toBe(false);
    expect(librumAuthorLinkWorks({ revoked_at: "2026-12-05T09:00:00Z", expires_at: "2027-01-01T00:00:00Z" }, at)).toBe(false);
  });
});

describe("name and email", () => {
  it("trims and folds spaces in a name, caps at 120", () => {
    expect(normalizeLibrumAuthorName("  Elira   Shehu ")).toBe("Elira Shehu");
    expect(normalizeLibrumAuthorName("   ")).toBeNull();
    expect(normalizeLibrumAuthorName("x".repeat(121))).toBeNull();
  });

  it("lowercases an email, refuses a bad one", () => {
    expect(normalizeLibrumAuthorEmail(" Elira@Example.TEST ")).toBe("elira@example.test");
    expect(normalizeLibrumAuthorEmail("elira@")).toBeNull();
    expect(normalizeLibrumAuthorEmail("a b@example.test")).toBeNull();
    expect(normalizeLibrumAuthorEmail(`${"a".repeat(250)}@x.al`)).toBeNull();
  });
});

describe("summarizeLibrumAuthorSales", () => {
  it("one line per book, per-currency money, totals; free and unknown-currency rows add no money", () => {
    const totals = summarizeLibrumAuthorSales([
      { book_id: "b1", title: "One", currency: null, copies_sold: 1, free_copies: 0, sales_minor: 0, share_minor: 0 },
      { book_id: "b1", title: "One", currency: "ALL", copies_sold: 4, free_copies: 0, sales_minor: 199600, share_minor: 57385 },
      { book_id: "b2", title: "Two", currency: null, copies_sold: 0, free_copies: 2, sales_minor: 0, share_minor: 0 },
      { book_id: "b3", title: "Three", currency: "ALL", copies_sold: 1, free_copies: 0, sales_minor: 49900, share_minor: 19960 },
    ]);
    expect(totals.copiesSold).toBe(6);
    expect(totals.freeCopies).toBe(2);
    expect(totals.sales).toEqual([{ currency: "ALL", amountMinor: 249500 }]);
    expect(totals.share).toEqual([{ currency: "ALL", amountMinor: 77345 }]);
    expect(totals.books.map((b) => [b.title, b.copiesSold, b.freeCopies, b.share])).toEqual([
      ["One", 5, 0, [{ currency: "ALL", amountMinor: 57385 }]],
      ["Two", 0, 2, []],
      ["Three", 1, 0, [{ currency: "ALL", amountMinor: 19960 }]],
    ]);
  });

  it("never adds two currencies together", () => {
    const totals = summarizeLibrumAuthorSales([
      { book_id: "b1", title: "One", currency: "ALL", copies_sold: 1, free_copies: 0, sales_minor: 100, share_minor: 40 },
      { book_id: "b1", title: "One", currency: "USD", copies_sold: 1, free_copies: 0, sales_minor: 500, share_minor: 200 },
    ]);
    expect(totals.sales).toEqual([
      { currency: "ALL", amountMinor: 100 },
      { currency: "USD", amountMinor: 500 },
    ]);
  });

  it("an unsupported currency counts copies only", () => {
    const totals = summarizeLibrumAuthorSales([
      { book_id: "b1", title: "One", currency: "EUR", copies_sold: 2, free_copies: 0, sales_minor: 100, share_minor: 40 },
    ]);
    expect(totals.copiesSold).toBe(2);
    expect(totals.sales).toEqual([]);
  });
});

describe("reads", () => {
  it("a code that isn't 64 hex never reaches the database", async () => {
    const rpc = vi.fn();
    const admin = { rpc } as never;
    expect(await readLibrumAuthorLink(admin, "A".repeat(64))).toBeNull();
    expect(await readLibrumAuthorLink(admin, "a".repeat(63))).toBeNull();
    expect(await readLibrumAuthorLink(admin, "../x")).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    expect(LIBRUM_AUTHOR_LINK_CODE.test("a".repeat(64))).toBe(true);
  });

  it("opens a link; no row is null; a failed read is 'failed'", async () => {
    const row = { librum_author_id: "c1", name: "Elira", share_bps: 4000, share_from: "2026-12-05T08:00:00Z", expires_at: "2027-01-04T08:10:00Z" };
    const make = (result: unknown) => ({ rpc: () => ({ maybeSingle: () => Promise.resolve(result) }) }) as never;
    expect(await readLibrumAuthorLink(make({ data: row, error: null }), "a".repeat(64))).toEqual({
      author: { id: "c1", name: "Elira" },
      share: { share_bps: 4000, effective_from: "2026-12-05T08:00:00Z", set_by_name: null },
      expiresAt: "2027-01-04T08:10:00Z",
    });
    expect(await readLibrumAuthorLink(make({ data: null, error: null }), "a".repeat(64))).toBeNull();
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await readLibrumAuthorLink(make({ data: null, error: { code: "x" } }), "a".repeat(64))).toBe("failed");
    expect(
      await readLibrumAuthorLink(make({ data: { ...row, share_bps: null, share_from: null }, error: null }), "a".repeat(64)),
    ).toMatchObject({ share: null });
  });

  it("a failed sales read is never 'no sales'", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const admin = { rpc: () => Promise.resolve({ data: null, error: { code: "x" } }) } as never;
    expect(await readLibrumAuthorSales(admin, "c1")).toEqual({ ok: false });
  });
});

// Audit L3: the request page's minimum answer time.
describe("waitUntilElapsed", () => {
  it("waits only for what is left of the minimum", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(10_000);
      let done = false;
      const wait = waitUntilElapsed(9_700, 1_200).then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(899);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await wait;
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not wait when the minimum has already passed", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(10_000);
      const spy = vi.spyOn(globalThis, "setTimeout");
      await waitUntilElapsed(5_000, 1_200);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
