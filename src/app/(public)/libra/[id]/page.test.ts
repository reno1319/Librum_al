import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// ALL-CUTOVER APP-A: focused coverage of the maintenance gate on this
// schema-sensitive public book detail page (V3 §3), covering both the
// page component and generateMetadata -- not a general audit of Book
// Detail's own purchase/review/series logic, which has no page-level
// test file today.
const SENTINEL = new Error("CREATE_CLIENT_CALLED");
// Annotated `(): unknown` rather than left to inference: a factory whose
// only statement throws infers `never`, which then rejects every real
// client the full-page render tests below hand it.
const mockCreateClient = vi.fn((): unknown => {
  throw SENTINEL;
});
vi.mock("@/lib/supabase/server", () => ({ createClient: () => mockCreateClient() }));
// A tripwire by default (the maintenance gate must reach nothing), but
// overridable: the full-page render below legitimately fires the
// book_views insert.
const mockCreateAdminClient = vi.fn((): unknown => { throw new Error("ADMIN_CLIENT_CALLED"); });
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => mockCreateAdminClient() }));
vi.mock("../../shporta/actions", () => ({ addToCart: vi.fn(), saveGift: vi.fn(), removeFromCart: vi.fn(), pressPay: vi.fn() }));
vi.mock("./actions", () => ({
  buyBook: vi.fn(), getFreeBook: vi.fn(), submitReview: vi.fn(),
  addToWishlist: vi.fn(), removeFromWishlist: vi.fn(),
}));

const { default: BookDetailPage, generateMetadata } = await import("./page");

const BOOK_ID = "11111111-1111-4111-8111-111111111111";

// PAID-CHECKOUT-SURFACE-1: the exact protected-staging deployment plus the
// exact checkout mode -- the only configuration in which
// canStartPaidCheckout() is true.
function openPaidCheckout() {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "staging");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://erhzpapqwyfjotliqdjo.supabase.co");
  vi.stubEnv("PAID_CHECKOUT_MODE", "controlled_staging_checkout_test");
}
function pageArgs(searchParams: Record<string, string> = {}) {
  return { params: Promise.resolve({ id: BOOK_ID }), searchParams: Promise.resolve(searchParams) };
}

describe("BookDetailPage: maintenance-mode gate", () => {
  beforeEach(() => {
    mockCreateClient.mockClear();
    vi.stubEnv("ALL_CUTOVER_MAINTENANCE_MODE", "active");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("renders the maintenance notice and performs zero Supabase calls", async () => {
    const element = await BookDetailPage(pageArgs());
    const html = renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);
    expect(html).toContain("Mirëmbajtje e planifikuar");
    expect(html).toContain("përkohësisht i padisponueshëm për mirëmbajtje të planifikuar");
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("the notice contains no price, book id, or other configuration/identifier value", async () => {
    const element = await BookDetailPage(pageArgs());
    const html = renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);
    expect(html).not.toContain(BOOK_ID);
    expect(html).not.toMatch(/\$\d/);
    expect(html.length).toBeLessThan(600);
  });

  // PREVIEW-1: a draft/missing book now gets noindex; maintenance stays {}.
  it("generateMetadata returns {} and performs zero Supabase calls", async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ id: BOOK_ID }) });
    expect(metadata).toEqual({});
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("maintenance mode off (unset) preserves existing behavior -- the page still reaches Supabase", async () => {
    vi.unstubAllEnvs();
    await expect(BookDetailPage(pageArgs())).rejects.toBe(SENTINEL);
    expect(mockCreateClient).toHaveBeenCalled();
  });
});

// ============================================================
// STALE-CHECKOUT-1: the held-quote conflict notice.
//
// This is the one surface in the repair that shows a reader an AMOUNT,
// so what it must never do is take that amount from the URL. buyBook
// redirects here with an intent ID only; the price is read back
// server-side under that id. These tests render the real page against a
// stubbed Supabase and assert both halves: the amount comes from the
// row, and a crafted or foreign id shows nothing at all.
// ============================================================
// ALL-WIRING-2 CORRECTION: `price_all` is EXPLICIT here, and it is a
// valid paid whole-lek price. It used to be absent altogether, so every
// test below rendered a book whose catalog state was "unavailable" --
// and the held-quote assertions passed anyway, which is precisely the
// defect this correction fixes. A fixture that succeeds because a field
// was omitted is proving the wrong thing.
//
// The legacy `price_cents: 799` is deliberately kept and deliberately
// different from `price_all`, so a body that read the wrong column
// would render a visibly wrong price.
const BOOK_ROW = {
  id: BOOK_ID, title: "Test Book", price_cents: 799, price_all: 250, author_id: "author",
  status: "published", cover_path: null, series_id: null, genre: null,
  description: null, language: null, created_at: "2026-09-01T00:00:00Z",
  // PEN-NAMES-1: the book's pen name, embedded from public_pen_names.
  pen_name_id: "pen-an-author",
  pen: { id: "pen-an-author", name: "An Author", bio: null, avatar_path: null, links: [] },
};
const INTENT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

// A chainable stub: every builder method returns the same object, and
// awaiting it resolves to the seeded result. `.single()`/`.maybeSingle()`
// switch it to the ROW result, because a page that asks for one row and
// a page that asks for a list hit the same table through the same
// builder and only that call distinguishes them.
function queryStub(listResult: unknown, rowResult?: unknown) {
  let single = false;
  const builder: Record<string, unknown> = {};
  const chain = new Proxy(builder, {
    get(_target, prop) {
      if (prop === "then") {
        const result = single && rowResult !== undefined ? rowResult : listResult;
        return (resolve: (v: unknown) => unknown) => resolve(result);
      }
      if (prop === "single" || prop === "maybeSingle") {
        return () => { single = true; return chain; };
      }
      return () => chain;
    },
  });
  return chain;
}

// PEN-NAMES-2: the page reads the book from public_books (no author_id)
// and asks "is this mine?" with an own-row books query. The fixture's
// author_id is the hidden truth: stripped from the public row, used only
// to answer the own-row query as RLS would.
function bookTableStub(table: string, book: Record<string, unknown>, user: { id: string } | null | undefined) {
  if (table === "public_books") {
    const publicPart: Record<string, unknown> = { ...book };
    delete publicPart.author_id;
    return queryStub({ data: [] }, { data: publicPart });
  }
  if (table === "books") {
    const mine = !!user && user.id === book.author_id;
    return queryStub({ data: [] }, { data: mine ? { id: book.id } : null });
  }
  return null;
}

function stubSupabase(
  options: {
    user?: { id: string } | null;
    quoteRows?: unknown[] | null;
    book?: Record<string, unknown>;
    owns?: boolean;
  } = {},
) {
  const rpc = vi.fn(async (name: string) => {
    if (name === "user_owns_book") return { data: options.owns ?? false };
    if (name === "get_book_checkout_quote") return { data: options.quoteRows ?? null };
    return { data: null };
  });
  const client = {
    auth: { getUser: async () => ({ data: { user: options.user === undefined ? { id: "reader" } : options.user } }) },
    rpc,
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "https://cdn.example/x.png" } }) }) },
    from: (table: string) => {
      const user = options.user === undefined ? { id: "reader" } : options.user;
      const books = bookTableStub(table, options.book ?? BOOK_ROW, user);
      if (books) return books;
      return queryStub({ data: [] }, { data: null });
    },
  };
  return { client, rpc };
}

describe("BookDetailPage: stale-checkout conflict notice", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    // PAID-CHECKOUT-SURFACE-1: these blocks are about what an OPEN paid
    // checkout offers, so they run under the exact controlled-staging
    // checkout configuration. The closed case has its own file.
    openPaidCheckout();
    mockCreateClient.mockReset();
    mockCreateAdminClient.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function render(searchParams: Record<string, string>, options?: Parameters<typeof stubSupabase>[0]) {
    const { client, rpc } = stubSupabase(options);
    mockCreateClient.mockImplementation(() => client);
    mockCreateAdminClient.mockImplementation(() => ({ from: () => queryStub({ data: null }) }));
    const element = await BookDetailPage(pageArgs(searchParams));
    return { html: renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]), rpc };
  }

  const heldQuote = [{
    intent_id: INTENT_ID, price_cents_at_checkout: 499, currency: "ALL",
    discount_code_id: null, expires_at: "2026-09-15T10:30:00Z",
    provider_window_ends_at: "2026-09-15T10:30:00Z", quote_state: "unresolved_conflict",
  }];

  it("renders the frozen amount read back from the row, and says the new price is not applied", async () => {
    const { html, rpc } = await render({ checkout_conflict: INTENT_ID }, { quoteRows: heldQuote });
    expect(rpc).toHaveBeenCalledWith("get_book_checkout_quote", { p_intent_id: INTENT_ID, p_book_id: BOOK_ID });
    expect(html).toContain("tashmë një pagesë të nisur");
    // The FROZEN 4.99, not the book's current 7.99.
    expect(html).toContain("4,99 lekë");
    expect(html).not.toContain("4.99 lekë");
    expect(html).toContain("not");
    expect(html).toContain("Vazhdoni atë pagesë");
  });

  it("puts the intent id in the resume form, and never an amount", async () => {
    const { html } = await render({ checkout_conflict: INTENT_ID }, { quoteRows: heldQuote });
    expect(html).toContain('name="resume_existing"');
    expect(html).toContain(`value="${INTENT_ID}"`);
    // No price field the reader (or anyone crafting a request) could edit.
    expect(html).not.toMatch(/name="(price|amount|price_cents|price_cents_at_checkout)"/);
  });

  it("never reads an amount from the query string", async () => {
    // A crafted link carrying a price is simply not a thing this page
    // looks at: the notice still shows the database's own amount.
    const { html } = await render(
      { checkout_conflict: INTENT_ID, price_cents_at_checkout: "1", amount: "1" },
      { quoteRows: heldQuote },
    );
    expect(html).toContain("4,99 lekë");
    expect(html).not.toContain("4.99 lekë");
    expect(html).not.toContain("0.01");
    expect(html).not.toContain("0,01");
  });

  it("renders nothing and makes no quote call for a non-UUID conflict parameter", async () => {
    const { html, rpc } = await render({ checkout_conflict: "../../etc/passwd" }, { quoteRows: heldQuote });
    expect(rpc).not.toHaveBeenCalledWith("get_book_checkout_quote", expect.anything());
    expect(html).not.toContain("tashmë një pagesë të nisur");
  });

  it("renders nothing when the RPC returns no row (a foreign or mismatched intent)", async () => {
    const { html } = await render({ checkout_conflict: INTENT_ID }, { quoteRows: [] });
    expect(html).not.toContain("tashmë një pagesë të nisur");
  });

  it.each(["fulfilled", "completed", "superseded", "expired", "not_conflicting"])(
    "renders no resume offer for a quote in state %s", async (quote_state) => {
    const { html } = await render(
      { checkout_conflict: INTENT_ID },
      { quoteRows: [{ ...heldQuote[0], quote_state }] },
    );
    expect(html).not.toContain("Vazhdoni atë pagesë");
  });

  it("makes no quote call at all for an anonymous visitor", async () => {
    const { rpc, html } = await render({ checkout_conflict: INTENT_ID }, { user: null, quoteRows: heldQuote });
    expect(rpc).not.toHaveBeenCalledWith("get_book_checkout_quote", expect.anything());
    expect(html).not.toContain("tashmë një pagesë të nisur");
  });

  it("renders the lapsed-quote notice and offers no resume", async () => {
    const { html } = await render({ checkout_expired: "1" });
    expect(html).toContain("kaloi para se ta vazhdonit");
    expect(html).toContain("nuk u tarifua asgjë");
    expect(html).not.toContain("Vazhdoni atë pagesë");
  });
});

// ============================================================
// ALL-WIRING-2 CORRECTION (Codex finding 1): a book with no authored
// ALL price exposes NO checkout-resume surface.
//
// PurchasePanel already refused to render an acquisition control for
// such a book. The held-quote notice and the lapsed-checkout notice are
// rendered OUTSIDE that panel, and were not gated on the purchase state
// at all -- so an authenticated non-owner arriving at a null-priced book
// with a valid ?checkout_conflict=<uuid> was still shown a frozen
// amount, a resume form carrying a real intent id, and a "Continue that
// checkout" button. Every one of those is an acquisition surface on a
// book the storefront has declared unavailable.
//
// These are RENDERED assertions against the real Server Component, not
// structural ones: the page is executed and its HTML is inspected.
// ============================================================
describe("BookDetailPage: an unavailable book exposes no checkout-resume surface", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    // PAID-CHECKOUT-SURFACE-1: these blocks are about what an OPEN paid
    // checkout offers, so they run under the exact controlled-staging
    // checkout configuration. The closed case has its own file.
    openPaidCheckout();
    mockCreateClient.mockReset();
    mockCreateAdminClient.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function render(searchParams: Record<string, string>, options?: Parameters<typeof stubSupabase>[0]) {
    const { client, rpc } = stubSupabase(options);
    mockCreateClient.mockImplementation(() => client);
    mockCreateAdminClient.mockImplementation(() => ({ from: () => queryStub({ data: null }) }));
    const element = await BookDetailPage(pageArgs(searchParams));
    return { html: renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]), rpc };
  }

  // Identical in every respect to the paid fixture EXCEPT price_all.
  // The legacy price_cents is left at a real 25000, so a body that fell
  // back to it would classify this book as perfectly purchasable.
  const UNPRICED_BOOK = { ...BOOK_ROW, price_all: null, price_cents: 25000 };

  // An otherwise entirely valid unresolved held quote: the right intent
  // id, the right state, a real frozen amount. Nothing about the QUOTE
  // is wrong -- only the book's price state, which is the whole point.
  const heldQuote = [{
    intent_id: INTENT_ID, price_cents_at_checkout: 499, currency: "ALL",
    discount_code_id: null, expires_at: "2026-09-15T10:30:00Z",
    provider_window_ends_at: "2026-09-15T10:30:00Z", quote_state: "unresolved_conflict",
  }];

  it("never calls get_book_checkout_quote for a null-priced book", async () => {
    const { rpc } = await render(
      { checkout_conflict: INTENT_ID },
      { book: UNPRICED_BOOK, quoteRows: heldQuote },
    );
    expect(rpc).not.toHaveBeenCalledWith("get_book_checkout_quote", expect.anything());
  });

  it("renders Price unavailable and none of the held-quote surface", async () => {
    const { html } = await render(
      { checkout_conflict: INTENT_ID },
      { book: UNPRICED_BOOK, quoteRows: heldQuote },
    );

    expect(html).toContain("Çmimi nuk është i disponueshëm");

    // The notice, the frozen amount, the form, its hidden fields and the
    // button -- each asserted individually, so a partial regression
    // cannot hide behind one surviving check.
    expect(html).not.toContain("tashmë një pagesë të nisur");
    expect(html).not.toContain("4.99 lekë");
    expect(html).not.toContain('name="resume_existing"');
    expect(html).not.toContain('name="expected_intent_id"');
    expect(html).not.toContain(INTENT_ID);
    expect(html).not.toContain("Vazhdoni atë pagesë");
    // No copy inviting the reader to start or resume a checkout.
    expect(html).not.toMatch(/start a new one|finish that checkout/i);
  });

  it("renders no buy form and no free-acquisition form", async () => {
    const { html } = await render(
      { checkout_conflict: INTENT_ID },
      { book: UNPRICED_BOOK, quoteRows: heldQuote },
    );

    expect(html).not.toContain("Blej librin");
    expect(html).not.toContain("Merre falas");
    expect(html).not.toContain('name="code"');
    expect(html).not.toContain("Kodi promocional");
    expect(html).not.toMatch(/href="\/login\?next=\/libra\/[^"]+"[^>]*>Blej librin</);
    expect(html).not.toMatch(/href="\/login\?next=\/libra\/[^"]+"[^>]*>Merre falas</);
    // What it DOES show: the unavailable state, and the two things that
    // remain legitimate -- saving it for later, and the sample.
    expect(html).toContain("Nuk mund të blihet tani");
  });

  it("checkout_expired=1 on a null-priced book shows no lapsed-checkout invitation", async () => {
    const { html } = await render(
      { checkout_expired: "1" },
      { book: UNPRICED_BOOK },
    );

    expect(html).toContain("Çmimi nuk është i disponueshëm");
    expect(html).not.toContain("kaloi para se ta vazhdonit");
    // The specific false sentence: a null-priced book has no current
    // purchasable price to start a new checkout at.
    expect(html).not.toContain("Mund të nisni një pagesë të re me çmimin aktual");
    expect(html).not.toContain("pagesë të re me çmimin aktual");
    expect(html).not.toContain("Blej librin");
    expect(html).not.toContain("Merre falas");
    expect(html).not.toContain('name="code"');
  });

  // The gate is the PURCHASE STATE, not merely "is price_all null" --
  // so the states that also have no paid checkout of their own are
  // covered too, and by the same one condition.
  it("an anonymous visitor to a null-priced book sees neither surface", async () => {
    const { html, rpc } = await render(
      { checkout_conflict: INTENT_ID },
      { book: UNPRICED_BOOK, user: null, quoteRows: heldQuote },
    );
    expect(rpc).not.toHaveBeenCalledWith("get_book_checkout_quote", expect.anything());
    expect(html).toContain("Çmimi nuk është i disponueshëm");
    expect(html).not.toContain("Vazhdoni atë pagesë");
    expect(html).not.toMatch(/href="\/login\?next=\/libra\/[^"]+"[^>]*>Blej librin</);
  });

  it("a FREE book exposes no paid-checkout resume surface either", async () => {
    const { html, rpc } = await render(
      { checkout_conflict: INTENT_ID },
      { book: { ...BOOK_ROW, price_all: 0 }, quoteRows: heldQuote },
    );
    expect(rpc).not.toHaveBeenCalledWith("get_book_checkout_quote", expect.anything());
    expect(html).not.toContain("tashmë një pagesë të nisur");
    expect(html).not.toContain("Vazhdoni atë pagesë");
    // ...while its own legitimate free acquisition is untouched.
    expect(html).toContain(">Merre falas</button>");
  });

  // Positive control, in this same block, so the two live side by side:
  // the SAME held quote on a properly priced book still produces the
  // full legitimate experience. Without this, every assertion above
  // could be satisfied by a page that renders nothing at all.
  it("the same held quote on a PAID, unowned book still renders the full resume experience", async () => {
    const { html, rpc } = await render(
      { checkout_conflict: INTENT_ID },
      { book: BOOK_ROW, quoteRows: heldQuote },
    );

    expect(rpc).toHaveBeenCalledWith("get_book_checkout_quote", {
      p_intent_id: INTENT_ID,
      p_book_id: BOOK_ID,
    });
    expect(html).toContain("tashmë një pagesë të nisur");
    // The server-read FROZEN amount (4.99 lekë), not the book's own
    // current catalog price (250 lek).
    expect(html).toContain("4,99 lekë");
    expect(html).not.toContain("4.99 lekë");
    expect(html).not.toContain("250 lekë</strong>. Kjo është shuma");
    expect(html).toContain('name="resume_existing"');
    expect(html).toContain('name="expected_intent_id"');
    expect(html).toContain(`value="${INTENT_ID}"`);
    expect(html).toContain("Vazhdoni atë pagesë");
    // Only the intent id travels: never a client-supplied amount.
    expect(html).not.toMatch(/name="(price|amount|price_cents|price_cents_at_checkout)"/);
  });

  it("checkout_expired=1 on a PAID, unowned book still shows the lapsed notice", async () => {
    const { html } = await render({ checkout_expired: "1" }, { book: BOOK_ROW });
    expect(html).toContain("kaloi para se ta vazhdonit");
    expect(html).toContain("nuk u tarifua asgjë");
    expect(html).not.toContain("Vazhdoni atë pagesë");
  });
});

// QA-FIX-2: POK's failRedirectUrl lands here with ?canceled=true.
describe("BookDetailPage: cancelled POK payment notice", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    openPaidCheckout();
    mockCreateClient.mockReset();
    mockCreateAdminClient.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function render(searchParams: Record<string, string>, options?: Parameters<typeof stubSupabase>[0]) {
    const { client } = stubSupabase(options);
    mockCreateClient.mockImplementation(() => client);
    mockCreateAdminClient.mockImplementation(() => ({ from: () => queryStub({ data: null }) }));
    const element = await BookDetailPage(pageArgs(searchParams));
    return renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);
  }

  const NOTICE = "Pagesa u anulua ose nuk u krye.";

  it("shows the notice on an unowned book", async () => {
    expect(await render({ canceled: "true" })).toContain(NOTICE);
  });

  it("shows nothing without the parameter or with another value", async () => {
    expect(await render({})).not.toContain(NOTICE);
    expect(await render({ canceled: "1" })).not.toContain(NOTICE);
  });

  it("shows nothing once the reader owns the book", async () => {
    expect(await render({ canceled: "true" }, { owns: true })).not.toContain(NOTICE);
  });
});

// ============================================================
// REDESIGN STEP 3: the A2 book page -- the price card's paid-book lines
// (Renato D4), the breadcrumb, and the Follow button in About the
// Author (B5), which reuses the author page's follow state and actions.
// ============================================================
describe("BookDetailPage: redesign step 3", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    openPaidCheckout();
    mockCreateClient.mockReset();
    mockCreateAdminClient.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function render(options: { user: { id: string } | null; following?: boolean; book?: Record<string, unknown> }) {
    const client = {
      auth: { getUser: async () => ({ data: { user: options.user } }) },
      rpc: vi.fn(async () => ({ data: false })),
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "https://cdn.example/x.png" } }) }) },
      from: (table: string) => {
        const books = bookTableStub(table, options.book ?? BOOK_ROW, options.user);
        if (books) return books;
        if (table === "pen_name_follows") {
          return queryStub({ data: [] }, { data: options.following ? { pen_name_id: "pen-an-author" } : null });
        }
        return queryStub({ data: [] }, { data: null });
      },
    };
    mockCreateClient.mockImplementation(() => client);
    mockCreateAdminClient.mockImplementation(() => ({ from: () => queryStub({ data: null }) }));
    const element = await BookDetailPage(pageArgs());
    return renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);
  }

  it("a paid book's price card carries the mockup's three lines and the existing security note", async () => {
    const html = await render({ user: { id: "reader" } });
    expect(html).toContain(">Blej librin</button>");
    // Amazon page (Renato 10:46): his three lines; EPUB sits in its own
    // smaller span. "pa DRM" moved to the Formati detail line.
    expect(html.replace(/<[^>]+>/g, "")).toContain("EPUB mund ta lexoni në telefon, tablet ose lexues elektronik.");
    expect(html).toContain("Shkarkojeni nga Biblioteka juaj në Librum.");
    expect(html).toContain("Paguani me kartë.");
    expect(html).not.toContain("POK app");
    expect(html).toMatch(/Pagesë e sigurt( me POK)?\./);
    expect(html).not.toContain("DRM-free EPUB. Download it anytime from your Librum Library.");
  });

  it("a free book keeps its existing sentence and none of the paid lines", async () => {
    const html = await render({ user: { id: "reader" }, book: { ...BOOK_ROW, price_all: 0 } });
    expect(html).toContain(">Merre falas</button>");
    expect(html).toContain("Falas, pa pagesë.");
    expect(html).not.toContain("Paguani me kartë.");
  });

  it("the breadcrumb links the bookstore and the book's genre", async () => {
    const html = await render({ user: null, book: { ...BOOK_ROW, genre: "Poezi" } });
    expect(html).toContain('aria-label="Rruga e navigimit"');
    expect(html).toContain('href="/librari?genre=Poezi"');
  });

  // BK2 (bk2 a): Libraria › Ebook › genre › title, "Ebook" as plain text.
  it("BK2: the breadcrumb reads Libraria, Ebook, the genre, the title", async () => {
    const html = await render({ user: null, book: { ...BOOK_ROW, genre: "Poezi" } });
    const nav = html.slice(html.indexOf('aria-label="Rruga e navigimit"'), html.indexOf("</nav>"));
    const at = (t: string) => nav.indexOf(t);
    expect(at(">Libraria</a>")).toBeGreaterThan(0);
    expect(at("<li>Ebook</li>")).toBeGreaterThan(at(">Libraria</a>"));
    expect(at(">Poezi</a>")).toBeGreaterThan(at("<li>Ebook</li>"));
    expect(at('aria-current="page"')).toBeGreaterThan(at(">Poezi</a>"));
  });

  it("BK2: with no genre the breadcrumb is Libraria, Ebook, the title", async () => {
    const html = await render({ user: null, book: { ...BOOK_ROW, genre: null } });
    const nav = html.slice(html.indexOf('aria-label="Rruga e navigimit"'), html.indexOf("</nav>"));
    expect(nav).toContain("<li>Ebook</li>");
    expect(nav).not.toContain("?genre=");
  });

  // BK1: no "click the cover" hint.
  it("BK1: no 'Klikoni ballinën' hint under the cover", async () => {
    const html = await render({ user: null });
    expect(html).not.toContain("Klikoni ballinën");
  });

  // FIX1 (X4): no star row until the first review.
  it("shows no stars and no '0 out of 5 stars' before the first review, and keeps the words", async () => {
    const html = await render({ user: null });
    expect(html).toContain("Ende pa vlerësime");
    expect(html).not.toContain("nga 5 yje");
    expect(html).not.toContain("★");
  });

  // FIX1 (X14): a book with no cover gets the green placeholder with its
  // title and author, not a blank block.
  it("draws the cover placeholder with the title and author when there is no cover", async () => {
    const html = await render({ user: null });
    expect(html).toMatch(/aria-hidden="true" class="[^"]*bg-primary[^"]*"><div class="@container[^"]*"><div[^>]*><span[^>]*>Test Book<\/span><span[^>]*>An Author<\/span>/);
  });

  it("About the Author offers Follow to a signed-in reader, Following once followed", async () => {
    expect(await render({ user: { id: "reader" } })).toMatch(/>Ndiq<\/button>/);
    expect(await render({ user: { id: "reader" }, following: true })).toMatch(/>Po e ndjek<\/button>/);
  });

  it("a visitor gets the author page's own Hyr për ta ndjekur link; the author gets no follow control", async () => {
    const anon = await render({ user: null });
    expect(anon).toContain("Hyr për ta ndjekur");
    expect(anon).toContain('href="/login?next=/autore/pen-an-author"');
    const author = await render({ user: { id: "author" } });
    expect(author).not.toContain("Follow");
  });
});

// ============================================================
// P1 (design B, Renato 2026-11-10): the new book page -- white page,
// detail tiles (reading time: minutes under an hour), the original
// author as a Libraria search link, the price box's pills and sharing,
// and the author section's count and link icons.
// ============================================================
describe("BookDetailPage: P1 design B", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    openPaidCheckout();
    mockCreateClient.mockReset();
    mockCreateAdminClient.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function render(options: { user?: { id: string } | null; book?: Record<string, unknown>; penBooks?: number | null; owns?: boolean }) {
    const user = options.user ?? null;
    const book = options.book ?? BOOK_ROW;
    const client = {
      auth: { getUser: async () => ({ data: { user } }) },
      rpc: vi.fn(async (name: string) => ({ data: name === "user_owns_book" ? (options.owns ?? false) : null })),
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "https://cdn.example/x.png" } }) }) },
      from: (table: string) => {
        if (table === "public_books") {
          const publicPart: Record<string, unknown> = { ...book };
          delete publicPart.author_id;
          return queryStub({ data: [], count: options.penBooks ?? null }, { data: publicPart });
        }
        return bookTableStub(table, book, user) ?? queryStub({ data: [] }, { data: null });
      },
    };
    mockCreateClient.mockImplementation(() => client);
    mockCreateAdminClient.mockImplementation(() => ({ from: () => queryStub({ data: null }) }));
    const element = await BookDetailPage(pageArgs());
    return renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);
  }
  const text = (html: string) => html.replace(/<[^>]+>/g, "");

  // BOOK PAGE (2026-12-11): paper, as the rest of the site, with a hero
  // band tinted by the cover.
  it("draws the page on paper", async () => {
    expect(await render({})).toMatch(/^<div data-book-page="" class="flex flex-1 flex-col bg-background max-md:pb-20 [^"]*"><main/);
  });

  it("tiles: pages and reading time from the counted words (minutes under an hour), Formati always", async () => {
    const short = text(await render({ book: { ...BOOK_ROW, word_count: 1000, language: "sq" } }));
    expect(short).toContain("Faqe4");
    expect(short).toContain("Kohë leximi~4 min");
    expect(short).toContain("GjuhaShqip");
    expect(short).toContain("FormatiEPUB");
    const long = text(await render({ book: { ...BOOK_ROW, word_count: 52_500 } }));
    expect(long).toContain("Kohë leximi~4 orë");
    const none = text(await render({}));
    expect(none).not.toContain("Kohë leximi");
    expect(none).not.toContain("Faqe");
    expect(none).toContain("FormatiEPUB");
  });

  it("EPUB and DRM are capitals in their own smaller span", async () => {
    const html = await render({ user: { id: "reader" }, book: { ...BOOK_ROW, price_all: 0 } });
    expect(html).toContain('<span class="text-[0.82em] tracking-[0.03em]">EPUB</span>');
    expect(html).toContain('<span class="text-[0.82em] tracking-[0.03em]">DRM</span>');
  });

  it("a translated book: the original author links to the Libraria search, the pen name follows as translator", async () => {
    const html = await render({ book: { ...BOOK_ROW, original_author: "Arthur Machen" } });
    expect(html).toContain('href="/librari?q=Arthur+Machen"');
    expect(text(html)).toContain("nga Arthur Machen (Autor)");
    expect(html).not.toMatch(/href="\/autore\/pen-an-author"[^>]*>Arthur Machen/);
  });

  // X19 (pictures x19p1): the original title is a detail row above the
  // first-publication date; none without one.
  it("a translated book shows its original title in the details", async () => {
    const html = await render({ book: { ...BOOK_ROW, original_author: "Jane Example", original_title: "The Last Star" } });
    expect(text(html)).toContain("Titulli origjinal: The Last Star");
    const none = await render({ book: { ...BOOK_ROW, original_title: null } });
    expect(text(none)).not.toContain("Titulli origjinal");
  });

  // DR1 fix 1: on phones the one price box sits under the title block,
  // by visual order only. Amazon page (fs1 a): sans 21px bold headings.
  // Patch A: on phones a 7.5rem cover sits beside the title (row 1), the
  // box is row 2 and the rest row 3.
  // BOOK PAGE (2026-12-11): one column on phones, in this order -- the
  // cover, the title, the one price box, the facts, the description; the
  // cover beside them from a tablet up, the price box a third column on a
  // computer.
  it("phone order: the cover, the title, the one price box, the facts, then the description", async () => {
    const html = await render({ book: { ...BOOK_ROW, description: "Një përshkrim." } });
    expect(html.match(/id="blerja"/g)).toHaveLength(1);
    expect(html).toContain("grid grid-cols-1 ");
    expect(html).toMatch(/md:grid-cols-\[15rem_minmax\(0,1fr\)\][^"]* lg:grid-cols-\[19rem_minmax\(0,1fr\)_21rem\]/);
    const at = (marker: string) => html.indexOf(marker);
    const order = ['data-cover-column=""', 'data-hero-title=""', 'id="blerja"', 'data-hero-facts=""', 'data-hero-about=""'];
    for (const marker of order) expect(at(marker)).toBeGreaterThan(0);
    expect(order.map(at)).toEqual([...order.map(at)].sort((a, b) => a - b));
    expect(html).toMatch(/<aside aria-label="Çmimi dhe marrja e librit" data-hero-buy="" class="w-full md:col-start-2 md:row-start-2 lg:sticky /);
    // BOOK TABS (2026-12-11): the parts under the hero are tabs, which
    // name them; each part's own heading is for screen readers.
    expect(html).toContain('<h2 id="rreth-autorit-titulli" class="sr-only">Rreth autorit</h2>');
    expect(html).toContain('<h2 class="sr-only">Vlerësimet</h2>');
    expect(html.indexOf('data-hero-about=""')).toBeLessThan(html.indexOf('role="tablist"'));
  });

  it("an ordinary book: the pen name, linked to its page, then (Autor)", async () => {
    const html = await render({});
    expect(text(html)).toContain("nga An Author (Autor)");
    expect(html).toMatch(/href="\/autore\/pen-an-author"[^>]*>An Author<\/a> <span class="text-muted">\(Autor\)<\/span>/);
  });

  // Amazon page (items 28, 29): the sample left the box for under the
  // cover; save-for-later is the heart on the cover.
  it("the price box: a gold pill main action (patch A, 1a), the sample under the cover, the heart on it, WhatsApp and copy link", async () => {
    const html = await render({ user: { id: "reader" } });
    const box = html.slice(html.indexOf('id="blerja"'), html.indexOf("</aside>"));
    expect(box).toMatch(/<button type="submit" class="[^"]*rounded-control bg-accent [^"]*text-accent-foreground[^"]*">Blej librin<\/button>/);
    expect(box).not.toContain("Lexo një pjesë");
    expect(box).not.toContain("Ruaje për më vonë");
    const cover = html.slice(html.indexOf('data-cover-column=""'), html.indexOf('data-hero-title=""'));
    expect(cover).toMatch(/<button type="button" class="[^"]*rounded-full border border-foreground[^"]*">Lexo një pjesë<\/button>/);
    expect(cover).toMatch(/<button type="submit" aria-label="Ruaje për më vonë" aria-pressed="false"/);
    expect(cover).toContain('aria-label="Ndajeni librin"');
    // SOCIAL (soc2): logos only -- WhatsApp, Facebook, X, LinkedIn, then
    // Copy link (a plain link to this page without JavaScript). The phone
    // menu button is never in the server HTML.
    const labels = [...box.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(labels.filter((l) => /^Ndajeni në |^Kopjo lidhjen$/.test(l))).toEqual([
      "Ndajeni në WhatsApp", "Ndajeni në Facebook", "Ndajeni në X", "Ndajeni në LinkedIn", "Kopjo lidhjen",
    ]);
    expect(box).toMatch(/<a href="[^"]*\/libra\/11111111-1111-4111-8111-111111111111" aria-label="Kopjo lidhjen"/);
    expect(box).not.toContain("Më shumë mënyra për ta ndarë");
    expect(html).not.toContain("Shiko brenda");
  });

  it("an owner gets no sample anywhere (unchanged rule)", async () => {
    const html = await render({ user: { id: "reader" }, owns: true });
    expect(html).not.toContain("Shiko brenda");
    expect(html).not.toContain("Lexo një pjesë");
  });

  it("the cover opens large: a plain link to the image without JavaScript", async () => {
    const html = await render({ book: { ...BOOK_ROW, cover_path: "c/x.png" } });
    expect(html).toMatch(/<a href="https:\/\/cdn\.example\/x\.png" aria-label="Shikoni ballinën të madhe"[^>]*><img/);
  });

  // ba1 b (2026-12-02): the cover keeps its own shape (no empty strip
  // above it), with a 2:3 box reserved until it loads.
  it("the cover keeps its own shape and reserves room before it loads", async () => {
    const html = await render({ book: { ...BOOK_ROW, cover_path: "c/x.png" } });
    const img = html.match(/<img[^>]*data-book-cover=""[^>]*>/)?.[0] ?? "";
    expect(img).toContain('width="1600"');
    expect(img).toContain('height="2400"');
    expect(img).toMatch(/class="h-auto w-full /);
    expect(img).not.toContain("aspect-[5/8]");
    expect(img).not.toContain("object-bottom");
  });

  // cv1 b (2026-12-02): the cover is never taller than 1.6 times its
  // column's width; a taller cover shows whole and centred.
  it("caps the cover at 1 : 1.6 of its column at every width", async () => {
    const html = await render({ book: { ...BOOK_ROW, cover_path: "c/x.png" } });
    const img = html.match(/<img[^>]*data-book-cover=""[^>]*>/)?.[0] ?? "";
    expect(img).toMatch(/class="h-auto w-full object-contain /);
    // BOOK PAGE (2026-12-11): on phones the cover column is at most 15rem
    // wide (centred); from a tablet up it is the hero grid's first column.
    const grid = html.match(/class="[^"]*md:grid-cols-\[15rem[^"]*"/)?.[0] ?? "";
    const coverColumn = html.match(/<div data-cover-column="" class="([^"]*)"/)?.[1] ?? "";
    const col = (prefix: string) =>
      prefix === ""
        ? Number(coverColumn.match(/(?:^| )w-\[min\(([\d.]+)rem,/)?.[1])
        : Number(grid.match(new RegExp(`(?:^|[ "])${prefix}grid-cols-\\[([\\d.]+)rem_`))?.[1]);
    const cap = (prefix: string) => Number(img.match(new RegExp(`(?:^|[ "])${prefix}max-h-\\[([\\d.]+)rem\\]`))?.[1]);
    for (const prefix of ["", "md:", "lg:"]) {
      expect(col(prefix)).toBeGreaterThan(0);
      expect(cap(prefix)).toBeCloseTo(col(prefix) * 1.6, 5);
    }
  });

  it("the description and bio render in full on the server (the fold needs JavaScript)", async () => {
    const html = await render({
      book: { ...BOOK_ROW, description: "Një përshkrim.", pen: { ...BOOK_ROW.pen, bio: "Një bio." } },
    });
    expect(html).toContain("Një përshkrim.");
    expect(html).toContain("Një bio.");
    expect(html).not.toContain("Lexo më shumë");
  });

  it("the author's book count, only when there is one", async () => {
    expect(text(await render({ penBooks: 1 }))).toContain("1 libër në Librum");
    expect(text(await render({ penBooks: 3 }))).toContain("3 libra në Librum");
    expect(text(await render({ penBooks: 0 }))).not.toMatch(/\d+ lib(ër|ra) në Librum/);
    expect(text(await render({ penBooks: null }))).not.toMatch(/\d+ lib(ër|ra) në Librum/);
  });

  it("the author's links as Instagram / Facebook / globe icons, nofollow ugc", async () => {
    const links = ["https://www.instagram.com/someone", "https://www.facebook.com/someone", "https://example.com/"];
    const html = await render({ book: { ...BOOK_ROW, pen: { ...BOOK_ROW.pen, links } } });
    expect(html).toContain('href="https://www.instagram.com/someone" rel="nofollow ugc noopener noreferrer" target="_blank" aria-label="Instagram: www.instagram.com/someone"');
    expect(html).toContain('aria-label="Facebook: www.facebook.com/someone"');
    expect(html).toContain('aria-label="example.com"');
  });
});

// Patch A (Renato 11-13): the buy box and the phone sticky bar. The bar
// repeats the box's main action only, under the same purchaseState gate.
describe("BookDetailPage: patch A buy box and sticky bar", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    mockCreateClient.mockReset();
    mockCreateAdminClient.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function render(options: { user?: { id: string } | null; book?: Record<string, unknown>; owns?: boolean; open?: boolean }) {
    vi.unstubAllEnvs();
    if (options.open !== false) openPaidCheckout();
    const { client } = stubSupabase({ user: options.user ?? null, book: options.book, owns: options.owns });
    mockCreateClient.mockImplementation(() => client);
    mockCreateAdminClient.mockImplementation(() => ({ from: () => queryStub({ data: null }) }));
    const element = await BookDetailPage(pageArgs());
    return renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);
  }
  const bar = (html: string) => {
    const at = html.indexOf("data-sticky-buy-bar");
    return at === -1 ? null : html.slice(at);
  };
  const FREE = { ...BOOK_ROW, price_all: 0 };
  const LOGIN = `href="/login?next=/libra/${BOOK_ID}"`;

  it("signed-in reader, checkout open: the bar's button is a Blej librin submit, with no promo code; starts hidden, phones only", async () => {
    const b = bar(await render({ user: { id: "reader" } }));
    expect(b).not.toBeNull();
    expect(b).toMatch(/^data-sticky-buy-bar="" aria-hidden="true" inert="" class="[^"]*md:hidden[^"]*translate-y-full"/);
    expect(b).toContain("env(safe-area-inset-bottom)");
    expect(b).toMatch(/<form[^>]*><button type="submit" class="[^"]*bg-accent[^"]*">Blej librin<\/button><\/form>/);
    expect(b).toContain("Test Book");
    expect(b).toContain("250 lekë");
    expect(b).not.toContain('name="code"');
  });

  it("anonymous, checkout open: the bar and the box both send to sign-in and back", async () => {
    const html = await render({ user: null });
    expect(bar(html)).toContain(`${LOGIN}>Blej librin</a>`);
    const box = html.slice(html.indexOf('id="blerja"'), html.indexOf("</aside>"));
    expect(box).toMatch(/<a class="[^"]*bg-accent[^"]*" href="\/login\?next=\/libra\/[^"]+">Blej librin<\/a>/);
  });

  it("free book: Merre falas, a submit for a reader and a sign-in link for a visitor", async () => {
    expect(bar(await render({ user: { id: "reader" }, book: FREE }))).toMatch(/<button type="submit" class="[^"]*">Merre falas<\/button>/);
    expect(bar(await render({ user: null, book: FREE }))).toContain(`${LOGIN}>Merre falas</a>`);
  });

  it("no bar for the author, an owner or an unavailable price; a closed checkout's bar adds to the cart (signed in or not)", async () => {
    expect(bar(await render({ user: { id: "author" } }))).toBeNull();
    expect(bar(await render({ user: { id: "reader" }, owns: true }))).toBeNull();
    expect(bar(await render({ user: { id: "reader" }, book: { ...BOOK_ROW, price_all: null } }))).toBeNull();
    expect(bar(await render({ user: null, book: { ...BOOK_ROW, price_all: null } }))).toBeNull();
    const closedReader = await render({ user: { id: "reader" }, open: false });
    const closedAnon = await render({ user: null, open: false });
    // CART (item 32, c1 a): the bar repeats the box's main action.
    expect(bar(closedReader)).toContain(">Shto në shportë</button>");
    expect(bar(closedAnon)).toContain('href="/login?next=/libra/');
    expect(bar(closedAnon)).toContain(">Shto në shportë</a>");
    for (const html of [closedReader, closedAnon]) {
      expect(html).not.toContain("Blej librin");
      expect(html).not.toContain('name="code"');
    }
  });

  // P7a (item 1, bp13 a): a sale on today. BOOK_ROW costs 250 lekë.
  it("a sale: the box shows Ofertë, the struck normal price and the end day; no promo code; the bar shows the sale price", async () => {
    const html = await render({ user: { id: "reader" }, book: { ...BOOK_ROW, sale_price_all: 199, sale_ends_on: "2026-12-05", sale_last_ended_at: null } });
    const box = html.slice(html.indexOf('id="blerja"'), html.indexOf("</aside>"));
    expect(box).toContain(">Ofertë<");
    expect(box).toContain("−20%");
    expect(box).toContain("199 lekë");
    expect(box).toContain("Çmimi i zakonshëm: <s>250 lekë</s>");
    expect(box).toContain("Oferta mbaron më 5 dhjetor");
    expect(box).toContain("Blej librin");
    expect(html).not.toContain('name="code"');
    expect(html).not.toContain("Keni një kod promocional");
    const b = bar(html)!;
    expect(b).toContain("199 lekë");
    expect(b).toContain("<s");
    expect(b).not.toContain("−20%");
  });

  it("no sale columns, or a sale not below the normal price: the normal box", async () => {
    for (const book of [BOOK_ROW, { ...BOOK_ROW, sale_price_all: 250, sale_ends_on: "2026-12-05" }]) {
      const html = await render({ user: { id: "reader" }, book });
      expect(html).not.toContain(">Ofertë<");
      expect(html).toContain("Keni një kod promocional");
    }
  });

  it("the promo code sits in a closed <details>, same input name", async () => {
    const html = await render({ user: { id: "reader" } });
    expect(html).toMatch(/<details class="[^"]*"><summary class="[^"]*min-h-11[^"]*">Keni një kod promocional\?<\/summary><input type="text" [^>]*name="code"\/><\/details>/);
    expect(html).not.toMatch(/<details[^>]* open/);
  });

  it("no rating line under the title before the first review; one quiet line in the empty section, none for the owner", async () => {
    const reader = await render({ user: { id: "reader" } });
    // Amazon page P2: the section bar links to the reviews too, so
    // the check is on the rating line itself.
    expect(reader).not.toContain("data-rating-line");
    expect(reader).toContain("Ende pa vlerësime. Vlerësimi i parë mund të jetë i juaji, pasi ta lexoni librin.");
    expect(reader).not.toContain("Ende nuk ka vlerësime.");
    const owner = await render({ user: { id: "reader" }, owns: true });
    expect(owner).not.toContain("Vlerësimi i parë mund të jetë i juaji");
  });

  it("the sample's end link speaks informally", async () => {
    // The end link label travels to the client reader as a prop; the
    // server-rendered trigger is what this test can see, so it checks
    // the page source's own labels instead.
    const src = await import("node:fs").then((fs) => fs.readFileSync(new URL("./page.tsx", import.meta.url), "utf8"));
    expect(src).toContain('? "Merre falas"');
    expect(src).toContain('? "Blej librin"');
    expect(src).not.toContain("Blini e-librin");
    expect(src).not.toContain("Merreni e-librin");
  });

  it("the page leaves room for the bar on phones and sizes card genre labels on this page only", async () => {
    const html = await render({ user: { id: "reader" } });
    expect(html).toMatch(/^<div data-book-page="" class="flex flex-1 flex-col bg-background max-md:pb-20 \[&amp;_\[data-card-genre\]\]:text-\[0.8125rem\]/);
  });
});
