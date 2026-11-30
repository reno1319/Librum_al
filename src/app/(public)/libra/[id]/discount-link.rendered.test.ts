import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// X4 (Renato 2026-11-30, x4s1 a, x4s2 a): a discount code shared as a
// link (/libra/<id>?kodi=CODE). Rendered through the real Server
// Component over a stubbed Supabase client, the same harness as
// paid-checkout-surface.rendered.test.ts.

const mockCreateClient = vi.fn((): unknown => {
  throw new Error("createClient not stubbed");
});
vi.mock("@/lib/supabase/server", () => ({ createClient: () => mockCreateClient() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ insert: async () => ({ data: null }) }) }),
}));
vi.mock("../../shporta/actions", () => ({ addToCart: vi.fn(), saveGift: vi.fn(), removeFromCart: vi.fn(), pressPay: vi.fn() }));
vi.mock("./actions", () => ({
  buyBook: vi.fn(), getFreeBook: vi.fn(), submitReview: vi.fn(),
  addToWishlist: vi.fn(), removeFromWishlist: vi.fn(),
}));

const { default: BookDetailPage } = await import("./page");

const BOOK_ID = "00000000-f1c9-4000-8000-000000000002";
const AUTHOR_ID = "1f9d4948-0000-4000-8000-000000000000";
const READER_ID = "9229f938-0000-4000-8000-000000000000";
const BOOK = {
  id: BOOK_ID, title: "Fixture Book U", price_cents: 799, price_all: 399, author_id: AUTHOR_ID,
  status: "published", cover_path: null, series_id: null, genre: "Letërsi artistike",
  description: "About U.", language: null, created_at: "2026-09-01T00:00:00Z",
  published_at: "2026-09-02T00:00:00Z",
  profiles: { public_author_name: "Fixture Author", bio: null, avatar_path: null },
};
const ON_SALE = { ...BOOK, sale_price_all: 299, sale_ends_on: "2099-12-05" };

function queryStub(listResult: unknown, rowResult?: unknown) {
  let single = false;
  const chain: Record<string, unknown> = new Proxy({}, {
    get(_t, prop) {
      if (prop === "then") {
        const result = single && rowResult !== undefined ? rowResult : listResult;
        return (resolve: (v: unknown) => unknown) => resolve(result);
      }
      if (prop === "single" || prop === "maybeSingle") return () => ((single = true), chain);
      return () => chain;
    },
  });
  return chain;
}

async function render(opts: {
  user: { id: string } | null;
  book?: Record<string, unknown>;
  owned?: boolean;
  searchParams?: Record<string, string>;
}) {
  const rpc = vi.fn(async (name: string) => {
    if (name === "user_owns_book") return { data: opts.owned ?? false };
    return { data: null };
  });
  mockCreateClient.mockImplementation(() => ({
    auth: { getUser: async () => ({ data: { user: opts.user } }) },
    rpc,
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "https://cdn.example/x.png" } }) }) },
    // PEN-NAMES-2: the page reads the book from public_books (no
    // author_id) and asks "is this mine?" with an own-row books query.
    from: (table: string) => {
      const book = opts.book ?? BOOK;
      if (table === "public_books") {
        const publicPart: Record<string, unknown> = { ...book };
        delete publicPart.author_id;
        return queryStub({ data: [] }, { data: publicPart });
      }
      if (table === "books") {
        const mine = !!opts.user && opts.user.id === book.author_id;
        return queryStub({ data: [] }, { data: mine ? { id: book.id } : null });
      }
      return queryStub({ data: [] }, { data: null });
    },
  }));
  const element = await BookDetailPage({
    params: Promise.resolve({ id: String((opts.book ?? BOOK).id) }),
    searchParams: Promise.resolve(
      opts.searchParams ?? {},
    ),
  });
  return { html: renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]), rpc };
}

function openPaidCheckout() {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "staging");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://erhzpapqwyfjotliqdjo.supabase.co");
  vi.stubEnv("PAID_CHECKOUT_MODE", "controlled_staging_checkout_test");
}

beforeEach(() => {
  vi.unstubAllEnvs();
  mockCreateClient.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

const LOGIN_WITH_CODE = `/login?next=${encodeURIComponent(`/libra/${BOOK_ID}?kodi=VERA20`)}`;

describe("code link, paid checkout open", () => {
  beforeEach(openPaidCheckout);

  it("signed-in reader: the code box opens with the code filled in, upper-cased", async () => {
    const { html } = await render({ user: { id: READER_ID }, searchParams: { kodi: " vera20 " } });
    expect(html).toMatch(/<details class="group text-left text-\[0.8125rem\]" open="">/);
    expect(html).toMatch(/<input type="text"[^>]*name="code" value="VERA20"\/>/);
    expect(html).not.toContain("nuk vlen gjatë ofertës");
  });

  it("signed-in reader: the phone bar's Buy sends the code too", async () => {
    const { html } = await render({ user: { id: READER_ID }, searchParams: { kodi: "VERA20" } });
    expect(html).toContain('<input type="hidden" name="code" value="VERA20"/>');
  });

  it("signed-in reader without a link: the box stays closed and empty, as before", async () => {
    const { html } = await render({ user: { id: READER_ID } });
    expect(html).toMatch(/<details class="group text-left text-\[0.8125rem\]">/);
    expect(html).toMatch(/<input type="text"[^>]*name="code"\/>/);
    expect(html).not.toContain('type="hidden" name="code"');
  });

  it("signed-in reader during a sale: no box, one line that the code doesn't apply (x4s1 a)", async () => {
    const { html } = await render({ user: { id: READER_ID }, book: ON_SALE, searchParams: { kodi: "VERA20" } });
    expect(html).not.toContain('name="code"');
    expect(html.split("Kodi VERA20 nuk vlen gjatë ofertës.").length - 1).toBe(1);
  });

  it("signed-out visitor: one line, and sign-in comes back with the code (x4s2 a)", async () => {
    const { html } = await render({ user: null, searchParams: { kodi: "VERA20" } });
    expect(html).toContain("Kodi VERA20 do të përdoret kur të blini.");
    expect(html).toContain(`href="${LOGIN_WITH_CODE.replace(/&/g, "&amp;")}"`);
    expect(html).not.toContain(`href="/login?next=/libra/${BOOK_ID}"&gt;Blej`);
  });

  it("signed-out visitor during a sale: the sale line, not the 'will be used' line", async () => {
    const { html } = await render({ user: null, book: ON_SALE, searchParams: { kodi: "VERA20" } });
    expect(html).toContain("Kodi VERA20 nuk vlen gjatë ofertës.");
    expect(html).not.toContain("do të përdoret kur të blini");
  });

  it("signed-out visitor without a link: the sign-in link is unchanged", async () => {
    const { html } = await render({ user: null });
    expect(html).toMatch(/href="\/login\?next=\/libra\/[^"?]+"[^>]*>Blej librin</);
    expect(html).not.toContain("kur të blini");
  });

  it("a code is shown as text only, never as markup", async () => {
    const { html } = await render({ user: null, searchParams: { kodi: '<b>x"y</b>' } });
    expect(html).not.toContain("<B>");
    expect(html).toContain("Kodi &lt;B&gt;X&quot;Y&lt;/B&gt; do të përdoret kur të blini.");
  });

  it("free book: a code link changes nothing", async () => {
    const { html } = await render({ user: null, book: { ...BOOK, price_all: 0 }, searchParams: { kodi: "VERA20" } });
    expect(html).not.toContain("VERA20");
  });
});

describe("code link, paid checkout closed", () => {
  it("no box and no code line anywhere", async () => {
    for (const user of [null, { id: READER_ID }]) {
      const { html } = await render({ user, searchParams: { kodi: "VERA20" } });
      expect(html).not.toContain("VERA20");
    }
  });
});
