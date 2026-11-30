import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// APP A EXHAUSTIVE AUDIT: this page renders discount_codes.
// amount_off_cents (found by the exhaustive schema-sensitive route
// audit, not listed in V3 §3's own inventory) -- this file exists
// solely to prove the maintenance gate at runtime.
const SENTINEL = new Error("CREATE_CLIENT_CALLED");
const mockCreateClient = vi.fn(() => {
  throw SENTINEL;
});
vi.mock("@/lib/supabase/server", () => ({ createClient: () => mockCreateClient() }));
vi.mock("./actions", () => ({
  createDiscountCode: vi.fn(), toggleDiscountCode: vi.fn(), deleteDiscountCode: vi.fn(),
}));

const { default: DiscountsPage } = await import("./page");

function pageArgs() {
  return { searchParams: Promise.resolve({}) };
}

describe("DiscountsPage: maintenance-mode gate", () => {
  beforeEach(() => {
    mockCreateClient.mockClear();
    vi.stubEnv("ALL_CUTOVER_MAINTENANCE_MODE", "active");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("renders the maintenance notice and performs zero Supabase calls", async () => {
    const element = await DiscountsPage(pageArgs());
    const html = renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);
    expect(html).toContain("Mirëmbajtje e planifikuar");
    expect(html).toContain("përkohësisht i padisponueshëm për mirëmbajtje të planifikuar");
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("the notice contains no discount amount or other configuration/identifier value", async () => {
    const element = await DiscountsPage(pageArgs());
    const html = renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);
    expect(html).not.toMatch(/\$\d/);
    expect(html.length).toBeLessThan(600);
  });

  it("maintenance mode off (unset) preserves existing behavior -- the page still reaches Supabase", async () => {
    vi.unstubAllEnvs();
    await expect(DiscountsPage(pageArgs())).rejects.toBe(SENTINEL);
    expect(mockCreateClient).toHaveBeenCalledOnce();
  });
});

// ALL-DISCOUNT-3: rendered coverage of the creation control and of
// every stored discount shape, with a stubbed Supabase client and
// renderToStaticMarkup -- the same approach as the book page's tests,
// no DOM dependency.
function queryStub(result: unknown) {
  const chain: Record<string, unknown> = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "then") return (resolve: (v: unknown) => unknown) => resolve(result);
        return () => chain;
      },
    },
  );
  return chain;
}

type DiscountValues = { percent_off: number | null; amount_off_cents: number | null; amount_off_all: number | null };
const NONE: DiscountValues = { percent_off: null, amount_off_cents: null, amount_off_all: null };
function codeRow(id: string, code: string, values: Partial<DiscountValues>) {
  return {
    id, author_id: "author-1", book_id: "book-1", code, ...NONE, ...values,
    active: true, expires_at: null, created_at: "2026-09-23T10:00:00Z", max_uses: null, books: { title: "Test Book" },
  };
}

async function renderWith(
  codes: unknown[],
  books: unknown[] = [{ id: "book-1", title: "Test Book" }],
  useCounts: { data: unknown; error: unknown } = { data: [], error: null },
) {
  mockCreateClient.mockImplementation((() => ({
    auth: { getUser: async () => ({ data: { user: { id: "author-1" } } }) },
    from: (table: string) => queryStub({ data: table === "books" ? books : codes }),
    rpc: (name: string) => queryStub(name === "discount_code_use_counts" ? useCounts : { data: null, error: null }),
  })) as never);
  const element = await DiscountsPage(pageArgs());
  return renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);
}

// One code's rendered list item, so assertions cannot leak across rows.
function rowFor(html: string, code: string) {
  const match = html.match(new RegExp(`<li[^>]*>(?:(?!</li>).)*?${code}(?:(?!</li>).)*</li>`, "s"));
  expect(match, `row for ${code}`).not.toBeNull();
  return match![0];
}

describe("DiscountsPage: ALL discount creation and display", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    mockCreateClient.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("the creation control offers percentage and ALL fixed discounts, with no USD label", async () => {
    const html = await renderWith([]);
    const form = html.match(/<form[\s\S]*?<\/form>/)![0];
    expect(form).toContain('<option value="percent" selected="">Zbritje në përqindje</option>');
    expect(form).toContain('<option value="amount_all">Zbritje me shumë fikse (lekë)</option>');
    expect(form).not.toMatch(/USD|\$/);
    expect(form).not.toContain('value="amount"');
    // A text value field, so "250,00" is enterable; no float step.
    expect(form).toMatch(/<input type="text" inputMode="decimal"[^>]*name="value"\/>/);
    expect(form).not.toContain('step="0.01"');
    expect(form).toContain("nga 1 deri në 100.000 lekë");
    // fx4 a: the expiry is dita / muaji / viti in Albanian, no date box.
    expect(form).not.toContain('type="date"');
    expect(form).toContain("<legend");
    expect(form).toMatch(/Dita<select name="expiresDay"/);
    expect(form).toMatch(/Muaji<select name="expiresMonth"[\s\S]*<option value="1">janar<\/option>[\s\S]*<option value="12">dhjetor<\/option>/);
    expect(form).toMatch(/Viti<select name="expiresYear"/);
    // The page description names lek, not dollars.
    expect(html).toContain("një shumë fikse në lekë");
    expect(html).not.toMatch(/\$\d/);
  });

  it("renders a new amount_off_all code accurately, without the catalog minimum", async () => {
    const html = await renderWith([
      codeRow("c1", "SMALL1", { amount_off_all: 1 }),
      codeRow("c2", "BIG2500", { amount_off_all: 2500 }),
    ]);
    const small = rowFor(html, "SMALL1");
    expect(small).toContain("1 lek zbritje");
    expect(small).not.toContain("99,00");
    expect(small).not.toMatch(/legacy|e vjetër/i);
    expect(rowFor(html, "BIG2500")).toContain("2.500 lekë zbritje");
    // The bug this replaces: an amount_off_all row used to render "$0.00 off".
    expect(html).not.toContain("$0.00");
  });

  it("renders a percentage code accurately", async () => {
    const html = await renderWith([codeRow("c1", "PCT20", { percent_off: 20 })]);
    const row = rowFor(html, "PCT20");
    expect(row).toContain("20% zbritje");
    expect(row).not.toMatch(/ALL zbritje|USD|legacy|e vjetër/i);
  });

  it("marks a legacy amount_off_cents code as legacy USD and inapplicable, never as ALL", async () => {
    const html = await renderWith([codeRow("c1", "OLDUSD", { amount_off_cents: 500 })]);
    const row = rowFor(html, "OLDUSD");
    expect(row).toContain("USD 5.00 zbritje");
    expect(row).toContain("Zbritje e vjetër në USD: nuk vlen për pagesat në lekë");
    expect(row).not.toMatch(/\d[\d.,]*\s*ALL zbritje/);
    expect(row).not.toContain("5 lekë");
    expect(row).not.toContain("500 lekë");
    // Existing enable/disable and delete controls are unchanged for it.
    expect(row).toContain("Çaktivizoni");
    expect(row).toContain("Fshini");
  });

  it("renders all three shapes side by side, each with its own label", async () => {
    const html = await renderWith([
      codeRow("c1", "PCTTEN", { percent_off: 10 }),
      codeRow("c2", "ALLTWO", { amount_off_all: 200 }),
      codeRow("c3", "USDTHREE", { amount_off_cents: 300 }),
    ]);
    expect(rowFor(html, "PCTTEN")).toContain("10% zbritje");
    expect(rowFor(html, "ALLTWO")).toContain("200 lekë zbritje");
    expect(rowFor(html, "USDTHREE")).toContain("USD 3.00 zbritje");
    expect(html.match(/nuk vlen për pagesat në lekë/g)).toHaveLength(1);
  });
});

// DISCOUNT-LIMIT-1: the "Max uses" field and the per-code use counts.
describe("DiscountsPage: max uses and use counts", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    mockCreateClient.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("the creation form has an optional Max uses field", async () => {
    const html = await renderWith([]);
    const form = html.match(/<form[\s\S]*?<\/form>/)![0];
    expect(form).toContain("Numri maksimal i përdorimeve (opsional)");
    expect(form).toMatch(/<input(?=[^>]*name="maxUses")(?=[^>]*placeholder="Pa kufi")[^>]*>/);
    expect(form).not.toMatch(/<input(?=[^>]*name="maxUses")[^>]*required/);
  });

  it("shows Used X of Y for a limited code and Used X for an unlimited one", async () => {
    const html = await renderWith(
      [
        { ...codeRow("c1", "LIMITED", { percent_off: 10 }), max_uses: 10 },
        { ...codeRow("c2", "UNLIMITED", { percent_off: 10 }) },
        { ...codeRow("c3", "UNUSED", { percent_off: 10 }), max_uses: 5 },
      ],
      undefined,
      { data: [{ discount_code_id: "c1", uses: 3 }, { discount_code_id: "c2", uses: 7 }], error: null },
    );
    expect(rowFor(html, "LIMITED")).toContain("Përdorur: 3 nga 10");
    expect(rowFor(html, "UNLIMITED")).toContain("Përdorur: 7");
    expect(rowFor(html, "UNLIMITED")).not.toContain(" nga ");
    expect(rowFor(html, "UNUSED")).toContain("Përdorur: 0 nga 5");
  });

  it("shows no counts at all when the count function fails", async () => {
    const html = await renderWith(
      [{ ...codeRow("c1", "LIMITED", { percent_off: 10 }), max_uses: 10 }],
      undefined,
      { data: null, error: { code: "PGRST202", message: "not found" } },
    );
    expect(rowFor(html, "LIMITED")).not.toContain("Përdorur");
  });

  it("shows the picked day as the expiry date, in Albania", async () => {
    const html = await renderWith([
      { ...codeRow("c1", "SUMMER", { percent_off: 10 }), expires_at: "2027-07-10T22:00:00.000Z" },
    ]);
    expect(rowFor(html, "SUMMER")).toContain("Vlen deri më 10 korrik 2027");
  });
});

// X4 (x4s3 a): "Kopjo lidhjen" + "WhatsApp" only for a code that works
// now -- on, not expired, uses left, on a live book.
describe("DiscountsPage: code links", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://librum.al");
    mockCreateClient.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  const live = { title: "Test Book", status: "published" };

  it("a working code on a live book gets the link and the WhatsApp share", async () => {
    const html = await renderWith([{ ...codeRow("c1", "VERA20", { percent_off: 20 }), books: live }]);
    const row = rowFor(html, "VERA20");
    expect(row).toContain('href="https://librum.al/libra/book-1?kodi=VERA20"');
    expect(row).toContain("Kopjo lidhjen");
    expect(row).toContain(
      `href="https://wa.me/?text=${encodeURIComponent("Test Book në Librum, me kodin e zbritjes VERA20: https://librum.al/libra/book-1?kodi=VERA20").replace(/&/g, "&amp;")}"`,
    );
    expect(row).toContain('target="_blank" rel="noopener noreferrer"');
  });

  it("no link for a switched-off, expired, used-up code or a book that isn't live", async () => {
    const html = await renderWith(
      [
        { ...codeRow("c1", "OFFCODE", { percent_off: 10 }), books: live, active: false },
        { ...codeRow("c2", "OLDCODE", { percent_off: 10 }), books: live, expires_at: "2020-01-01T00:00:00Z" },
        { ...codeRow("c3", "FULLCODE", { percent_off: 10 }), books: live, max_uses: 2 },
        { ...codeRow("c4", "DRAFTCODE", { percent_off: 10 }), books: { title: "Test Book", status: "draft" } },
        { ...codeRow("c5", "PRECODE", { percent_off: 10 }), books: { title: "Test Book", status: "preorder" } },
      ],
      undefined,
      { data: [{ discount_code_id: "c3", uses: 2 }], error: null },
    );
    for (const code of ["OFFCODE", "OLDCODE", "FULLCODE", "DRAFTCODE", "PRECODE"]) {
      expect(rowFor(html, code), code).not.toContain("Kopjo lidhjen");
      expect(rowFor(html, code), code).not.toContain("wa.me");
    }
  });

  it("the code is encoded in the link", async () => {
    const html = await renderWith([{ ...codeRow("c1", "A&B 1", { percent_off: 20 }), books: live }]);
    expect(html).toContain('href="https://librum.al/libra/book-1?kodi=A%26B%201"');
  });
});
