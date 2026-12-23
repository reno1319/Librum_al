import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CategoryShelfTabs } from "@/components/category-shelf-tabs";
import { GENRES } from "@/lib/genres";

// ALL-CUTOVER APP-A: focused coverage of the maintenance gate on this
// schema-sensitive public discovery page (V3 §3) -- not a general audit
// of Bookstore's own search/filter/sort logic, which has no page-level
// test file today.
const SENTINEL = new Error("CREATE_CLIENT_CALLED");
const mockCreateClient = vi.fn((): unknown => {
  throw SENTINEL;
});
vi.mock("@/lib/supabase/server", () => ({ createClient: () => mockCreateClient() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("ADMIN_CLIENT_CALLED"); } }));

const { default: BookstorePage } = await import("./page");

function noParams() {
  return { searchParams: Promise.resolve({}) };
}

describe("BookstorePage: maintenance-mode gate", () => {
  beforeEach(() => {
    mockCreateClient.mockClear();
    vi.stubEnv("ALL_CUTOVER_MAINTENANCE_MODE", "active");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("renders the maintenance notice and performs zero Supabase calls", async () => {
    const element = await BookstorePage(noParams());
    const html = renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);
    expect(html).toContain("Mirëmbajtje e planifikuar");
    expect(html).toContain("përkohësisht i padisponueshëm për mirëmbajtje të planifikuar");
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("the notice contains no price, book title, or other configuration/identifier value", async () => {
    const element = await BookstorePage(noParams());
    const html = renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);
    expect(html).not.toMatch(/\$\d/);
    expect(html).not.toMatch(/ALL_CUTOVER_MAINTENANCE_MODE/);
    expect(html.length).toBeLessThan(600);
  });

  it("maintenance mode off (unset) preserves existing behavior -- the page still reaches Supabase", async () => {
    vi.unstubAllEnvs();
    await expect(BookstorePage(noParams())).rejects.toBe(SENTINEL);
    expect(mockCreateClient).toHaveBeenCalledOnce();
  });
});

// ============================================================
// LR1 (Renato 11-25, Libraria patch 1): the shelves view and the results
// view, rendered against a small in-memory double that evaluates the
// filters the page asks for.
// ============================================================
type Row = Record<string, unknown>;

// Makes every public_books LIST read fail.
let failBookList = false;

function tableStub(rows: Row[]) {
  let result = [...rows];
  // The matches before .limit(), for a { count: "exact" } read.
  let count: number | null = null;
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: (col: string, value: unknown) => ((result = result.filter((r) => r[col] === value)), builder),
    is: (col: string, value: unknown) => ((result = result.filter((r) => (r[col] ?? null) === value)), builder),
    not: (col: string) => ((result = result.filter((r) => r[col] != null)), builder),
    contains: (col: string, values: unknown[]) =>
      ((result = result.filter((r) => values.every((v) => ((r[col] as unknown[]) ?? []).includes(v)))), builder),
    in: (col: string, values: unknown[]) => ((result = result.filter((r) => values.includes(r[col]))), builder),
    overlaps: (col: string, values: unknown[]) =>
      ((result = result.filter((r) => ((r[col] as unknown[]) ?? []).some((v) => values.includes(v)))), builder),
    order: (col: string, opts?: { ascending?: boolean }) =>
      ((result = [...result].sort((a, b) =>
        opts?.ascending ? String(a[col]).localeCompare(String(b[col])) : String(b[col]).localeCompare(String(a[col])),
      )),
      builder),
    limit: (n: number) => ((count = result.length), (result = result.slice(0, n)), builder),
    returns: () => builder,
    maybeSingle: () => Promise.resolve({ data: result[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown) => resolve({ data: result, error: null, count: count ?? result.length }),
  };
  return builder;
}

function failing() {
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "not", "contains", "in", "overlaps", "order", "limit", "returns"]) builder[m] = () => builder;
  builder.maybeSingle = () => Promise.resolve({ data: null, error: null });
  builder.then = (resolve: (v: unknown) => unknown) => resolve({ data: null, error: { message: "boom" } });
  return builder;
}

function book(n: number, priceAll: number, categories: string[] = ["Letërsi artistike"], extra: Row = {}): Row {
  const day = String(n).padStart(2, "0");
  return {
    id: `book-${day}`, title: `Book ${day}`, status: "published", price_all: priceAll,
    genre: categories[0], categories, cover_path: null, description: `About ${day}.`,
    created_at: `2026-10-${day}T00:00:00Z`, pen_name_id: "pen-an-author", original_author: null, is_adult: false,
    pen: { id: "pen-an-author", name: "An Author" }, ...extra,
  };
}

// Ten books, newest = book-10. Book 9 is free, book 8 a pre-order;
// books 2 and 4 are non-fiction (Histori, Filozofi).
const BOOKS: Row[] = Array.from({ length: 10 }, (_, i) => {
  const n = i + 1;
  if (n === 9) return book(n, 0);
  if (n === 8) return book(n, 299, ["Letërsi artistike"], { status: "preorder", release_date: "2026-12-18" });
  if (n === 2) return book(n, 199, ["Histori"]);
  if (n === 4) return book(n, 249, ["Filozofi", "Letërsi artistike"]);
  return book(n, 199);
});

let bookRows: Row[] = BOOKS;
let signedInUser: { id: string } | null = null;
let rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
let bundleRows: Row[] = [];
let reviewRows: Row[] = [];
let cartRows: Row[] = [];
let purchaseRows: Row[] = [];
let authorBookRows: Row[] = [];
let ownedIds: string[] = [];
let categoryRows: Row[] = [];
let failCategoryRead = false;
let slideRows: Row[] = [];
let failSlideRead = false;
let pickRows: Row[] = [];
let failPickRead = false;

function pickRow(n: number, bookId: string, extra: Row = {}): Row {
  return {
    id: `pick-${n}`, book_id: bookId, badge: "Zgjedhja e Librum", note: `Pick note ${n}.`, quote: `Pick quote ${n}.`,
    quote_from: "book", published_at: `2026-11-${String(10 + n).padStart(2, "0")}T09:00:00Z`, ...extra,
  };
}

const PIC = (n: number) => `slides/0000000${n}-0000-4000-8000-000000000000.jpg`;
function slideRow(n: number, bookId: string, extra: Row = {}): Row {
  return { id: `slide-${n}`, position: n, book_id: bookId, description: `Slide line ${n}.`, tag: null, image_path: PIC(n), phone_image_path: null, ...extra };
}

describe("BookstorePage: LR1 shop front", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    signedInUser = null;
    bookRows = BOOKS;
    failBookList = false;
    bundleRows = [];
    reviewRows = [];
    cartRows = [];
    purchaseRows = [];
    authorBookRows = [];
    ownedIds = [];
    categoryRows = [];
    failCategoryRead = false;
    slideRows = [];
    failSlideRead = false;
    pickRows = [];
    failPickRead = false;
    rpcCalls = [];
    mockCreateClient.mockReset();
    mockCreateClient.mockImplementation(() => ({
      auth: { getUser: () => Promise.resolve({ data: { user: signedInUser } }) },
      from: (table: string) => {
        if (table === "public_books" && failBookList) return failing();
        if (table === "libraria_category_buttons") return failCategoryRead ? failing() : tableStub(categoryRows);
        if (table === "public_libraria_banner_slides") return failSlideRead ? failing() : tableStub(slideRows);
        if (table === "public_libraria_reading_picks") return failPickRead ? failing() : tableStub(pickRows);
        return tableStub(
          table === "public_books"
            ? bookRows
            : table === "public_bundles"
              ? bundleRows
              : table === "public_reviews"
                ? reviewRows
                : table === "cart_items"
                  ? cartRows
                  : table === "purchases"
                    ? purchaseRows
                    : table === "books"
                      ? authorBookRows
                      : [],
        );
      },
      rpc: (name: string, args: Record<string, unknown>) => {
        rpcCalls.push({ name, args });
        if (name === "user_owns_book") return Promise.resolve({ data: ownedIds.includes(String(args.target_book_id)), error: null });
        const term = String(args.search_term ?? "").toLowerCase();
        return Promise.resolve({
          data: bookRows
            .filter((r) => r.price_all != null)
            .filter((r) => String(r.title).toLowerCase().includes(term))
            .map((r) => ({ book_id: r.id })),
          error: null,
        });
      },
      storage: {
        from: (bucket: string) => ({
          getPublicUrl: (path: string) => ({
            data: { publicUrl: bucket === "libraria" ? `https://cdn.example/libraria/${path}` : "https://cdn.example/c.png" },
          }),
        }),
      },
    }));
  });

  async function render(params: Record<string, string> = {}) {
    const element = await BookstorePage({ searchParams: Promise.resolve(params) });
    return renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]).replace(/<script>[\s\S]*?<\/script>/g, "");
  }

  function section(html: string, heading: string): string {
    const start = html.indexOf(`>${heading}</h2>`);
    expect(start, heading).toBeGreaterThan(-1);
    return html.slice(start, html.indexOf("</section>", start));
  }

  const titles = (html: string) => [...html.matchAll(/group-hover:underline">(Book \d\d)</g)].map((m) => m[1]);
  // An <a> with this href (any attribute order) whose text starts with `text`.
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const linkRe = (href: string, text: string, extra = "") =>
    new RegExp(`<a\\b(?=[^>]*href="${esc(href)}")${extra ? `(?=[^>]*${extra})` : ""}[^>]*>${esc(text)}<`);

  it("the shelves view: a visible Libraria. heading (redesign 12-22), no strip, every book up to 14, and none of the old page", async () => {
    const html = await render();
    expect(html).toMatch(/<h1 class="[^"]*font-serif[^"]*">Libraria<span aria-hidden="true" class="text-accent">\.<\/span><\/h1>/);
    // lr3-6 a: the old "Zgjedhja e Librum" / "I ri në Librum" strip is gone.
    for (const gone of ["I ri në Librum", "Zgjedhja e Librum"]) expect(html, gone).not.toContain(gone);
    expect(titles(section(html, "Më të rinjtë në Librum"))).toEqual(
      ["Book 10", "Book 09", "Book 08", "Book 07", "Book 06", "Book 05", "Book 04", "Book 03", "Book 02", "Book 01"],
    );
    for (const gone of ["Filtrat", "Renditja", "Zhanri", "Klasikët shqiptarë", "Filloni të publikoni", "Të gjithë librat", "Hiq të gjitha"]) {
      expect(html, gone).not.toContain(gone);
    }
    expect(html).not.toContain("›</a>");
  });

  it("category buttons: Më të rinjtë selected, the first four categories with books in A–Zh order, then the box", async () => {
    bookRows = [
      ...BOOKS,
      book(11, 199, ["Romancë"]),
      book(12, 199, ["Biografi & kujtime"]),
      book(13, 199, ["Horror"]),
    ];
    const html = await render();
    const shelf = section(html, "Më të rinjtë në Librum");
    expect(shelf).toMatch(linkRe("/librari", "Më të rinjtë", 'aria-current="true"'));
    const buttons = [...shelf.slice(0, shelf.indexOf("<details")).matchAll(/href="\/librari\?genre=([^"]*)"/g)].map((m) =>
      decodeURIComponent(m[1].replace(/\+/g, " ")).replace(/&amp;/g, "&"),
    );
    expect(buttons).toEqual(["Biografi & kujtime", "Filozofi", "Histori", "Horror"]);
    expect(shelf).toContain('Më shumë <span aria-hidden="true" class="text-[0.625rem]">▾</span></summary>');
    expect(shelf).toContain('aria-label="Të gjitha kategoritë"');
  });

  // LR1 patch 2 (lb5 a, lr2-3 a, lr2-4 b, lr2-5 b).
  const buttonsOf = (html: string) => {
    const shelf = section(html, "Më të rinjtë në Librum");
    return [...shelf.slice(0, shelf.indexOf("<details")).matchAll(/href="\/librari\?genre=([^"]*)"/g)].map((m) =>
      decodeURIComponent(m[1].replace(/\+/g, " ")).replace(/&amp;/g, "&"),
    );
  };

  it("category buttons: staff's list in their order, up to 6, each shown even with no books", async () => {
    categoryRows = [
      { position: 3, category: "Poezi" },
      { position: 1, category: "Romancë" },
      { position: 2, category: "Histori" },
    ];
    expect(buttonsOf(await render())).toEqual(["Romancë", "Histori", "Poezi"]);
  });

  it("category buttons: none saved, or the read fails, falls back to the first four with books, A–Zh", async () => {
    expect(buttonsOf(await render())).toEqual(["Filozofi", "Histori", "Letërsi artistike"]);
    failCategoryRead = true;
    categoryRows = [{ position: 1, category: "Romancë" }];
    expect(buttonsOf(await render())).toEqual(["Filozofi", "Histori", "Letërsi artistike"]);
  });

  it("Vetëm në Librum: the newest four ticked books after Më të rinjtë, in a plain grid with no link, hidden without any", async () => {
    expect(await render()).not.toContain("Vetëm në Librum");
    bookRows = BOOKS.map((b) =>
      ["book-01", "book-03", "book-05", "book-06", "book-07", "book-09"].includes(String(b.id)) ? { ...b, only_on_librum: true } : b,
    );
    const html = await render();
    const only = section(html, "Vetëm në Librum");
    expect(titles(only)).toEqual(["Book 09", "Book 07", "Book 06", "Book 05"]);
    expect(only).toMatch(/<ul aria-label="Vetëm në Librum" class="[^"]*grid[^"]*">/);
    expect(only).not.toContain("rafti=");
    expect(only).not.toContain("Shiko të gjithë");
    expect(html.indexOf("Më të rinjtë në Librum")).toBeLessThan(html.indexOf(">Vetëm në Librum</h2>"));
    expect(html.indexOf(">Vetëm në Librum</h2>")).toBeLessThan(html.indexOf("Libra jo-artistikë"));
  });

  it("the Më shumë kategori box lists every category as a plain link to its results, with a close button", async () => {
    const html = await render();
    const box = html.slice(html.indexOf('aria-label="Të gjitha kategoritë"'), html.indexOf("</details>"));
    for (const g of GENRES) {
      const href = `/librari?genre=${new URLSearchParams({ g }).toString().slice(2)}`.replace(/&/g, "&amp;");
      expect(box, g).toContain(`href="${href}"`);
    }
    expect(box).toContain('aria-label="Mbyll kategoritë"');
    expect(box).not.toContain("rounded-full border");
  });

  it("Libra jo-artistikë holds only non-fiction books, and hides without any", async () => {
    const html = await render();
    expect(titles(section(html, "Libra jo-artistikë"))).toEqual(["Book 04", "Book 02"]);
    bookRows = BOOKS.filter((b) => b.id !== "book-02" && b.id !== "book-04");
    expect(await render()).not.toContain("Libra jo-artistikë");
  });

  it("a visitor sees Bota e leximit ju pret with Krijo llogari and Jeni autor?; a signed-in reader does not", async () => {
    const html = await render();
    const invite = section(html, "Bota e leximit ju pret");
    expect(invite).toContain(
      "Krijoni një llogari falas dhe lexoni kudo – në telefon, tablet ose kompjuter.",
    );
    expect(invite).toMatch(linkRe("/signup", "Krijo llogari"));
    expect(invite).toMatch(linkRe("/si-funksionon", "Jeni autor?"));
    expect(invite).not.toContain("Regjistrohu");
    expect(invite).not.toContain("<svg");
    signedInUser = { id: "reader-1" };
    expect(await render()).not.toContain("Bota e leximit ju pret");
  });

  it("card buttons for a visitor: a round + Shto through log in, Merre falas and Shiko librin to the book page", async () => {
    const html = await render();
    const shelf = section(html, "Më të rinjtë në Librum");
    expect(shelf).toMatch(/<a aria-label="Shto në shportë: Book 10"[^>]*href="\/login\?next=\/librari"><svg aria-hidden="true"/);
    expect(shelf).not.toContain(">Shto<");
    expect(shelf).toMatch(linkRe("/libra/book-09", "Merre falas"));
    expect(shelf).toMatch(linkRe("/libra/book-08", "Shiko librin"));
    expect(shelf).not.toContain("<form");
  });

  it("card buttons for a signed-in reader: a round + Shto form, and Në shportë for a book already in the cart (gift rows don't count)", async () => {
    signedInUser = { id: "reader-1" };
    cartRows = [
      { reader_id: "reader-1", book_id: "book-10", gift_email: null },
      { reader_id: "reader-1", book_id: "book-07", gift_email: "friend@example.test" },
    ];
    const shelf = section(await render(), "Më të rinjtë në Librum");
    const card10 = shelf.slice(shelf.indexOf(">Book 10<"), shelf.indexOf(">Book 09<"));
    expect(card10).toMatch(linkRe("/shporta", "Në shportë"));
    const card07 = shelf.slice(shelf.indexOf(">Book 07<"), shelf.indexOf(">Book 06<"));
    expect(card07).toMatch(/<form[\s\S]*<button type="submit" aria-label="Shto në shportë: Book 07"[^>]*><svg aria-hidden="true"/);
  });

  it("lr1-12 a: a book the reader owns and the author's own book show Shiko librin; a refunded purchase shows Shto again", async () => {
    signedInUser = { id: "reader-1" };
    purchaseRows = [
      { reader_id: "reader-1", book_id: "book-10" },
      { reader_id: "reader-1", book_id: "book-06" },
      { reader_id: "reader-1", book_id: "book-09" },
    ];
    ownedIds = ["book-10", "book-09"]; // book-06 was refunded
    authorBookRows = [{ id: "book-07", author_id: "reader-1" }];
    const shelf = section(await render(), "Më të rinjtë në Librum");
    const card = (a: string, b: string) => shelf.slice(shelf.indexOf(`>${a}<`), shelf.indexOf(`>${b}<`));
    expect(card("Book 10", "Book 09")).toMatch(linkRe("/libra/book-10", "Shiko librin"));
    expect(card("Book 10", "Book 09")).not.toContain("Shto në shportë");
    expect(card("Book 09", "Book 08")).toMatch(linkRe("/libra/book-09", "Shiko librin"));
    expect(card("Book 09", "Book 08")).not.toContain("Merre falas");
    expect(card("Book 07", "Book 06")).toMatch(linkRe("/libra/book-07", "Shiko librin"));
    expect(card("Book 06", "Libra jo-artistikë")).toMatch(/<button type="submit" aria-label="Shto në shportë: Book 06"[^>]*><svg aria-hidden="true"/);
    expect(rpcCalls.filter((c) => c.name === "user_owns_book").map((c) => c.args.target_book_id).sort()).toEqual(["book-06", "book-09", "book-10"]);
  });

  it("a visitor triggers no ownership reads", async () => {
    await render();
    expect(rpcCalls.filter((c) => c.name === "user_owns_book")).toEqual([]);
  });

  it("stars: an average and count for a reviewed book, nothing for one without reviews", async () => {
    reviewRows = [
      { book_id: "book-10", rating: 5 },
      { book_id: "book-10", rating: 4 },
    ];
    const shelf = section(await render(), "Më të rinjtë në Librum");
    const card10 = shelf.slice(shelf.indexOf(">Book 10<"), shelf.indexOf(">Book 09<"));
    expect(card10).toContain("4,5 nga 5 yje, 2 vlerësime");
    expect(card10).toContain("(2)");
    const card09 = shelf.slice(shelf.indexOf(">Book 09<"), shelf.indexOf(">Book 08<"));
    expect(card09).not.toContain("★");
  });

  it("a category opens the results: its name as the title, the count, a chip back, only its books, no shelves", async () => {
    const html = await render({ genre: "Filozofi" });
    expect(html).toMatch(/<h1[^>]*>Filozofi<\/h1>/);
    expect(html).toContain(">1 libër<");
    expect(html).toMatch(new RegExp('<a\\b(?=[^>]*aria-label="Hiq Filozofi")(?=[^>]*href="/librari")'));
    expect(titles(html)).toEqual(["Book 04"]);
    expect(html).not.toContain("Më të rinjtë në Librum");
    expect(html).not.toContain("I ri në Librum");
    expect(html).not.toContain("Bota e leximit ju pret");
  });

  it("a search opens the results through search_books with no genre and no price", async () => {
    const html = await render({ q: "Book 0" });
    expect(rpcCalls).toEqual([
      { name: "search_books", args: { search_term: "Book 0", genre_filter: null, min_price_cents: null, max_price_cents: null, result_limit: 500 } },
    ]);
    expect(html).toMatch(/<h1[^>]*>“Book 0”<\/h1>/);
    expect(titles(html)).toEqual(["Book 09", "Book 08", "Book 07", "Book 06", "Book 05", "Book 04", "Book 03", "Book 02", "Book 01"]);
  });

  it("old links with sort or a price still open the shelves view; the parts are ignored", async () => {
    const html = await render({ sort: "price_asc", minPrice: "500", maxPrice: "0" });
    expect(html).toContain("Më të rinjtë në Librum");
    expect(titles(section(html, "Më të rinjtë në Librum"))).toHaveLength(10);
  });

  // Renato 11-26 (sl-1 a): Kobo-style rows -- 14 books, then the tile.
  const MANY: Row[] = Array.from({ length: 20 }, (_, i) =>
    book(i + 1, 199, i % 2 ? ["Histori"] : ["Letërsi artistike"], { only_on_librum: true }),
  );
  const TILE = "Shiko të gjithë listën";

  it("sl-1 a: a shelf with more than 14 books shows the newest 14, then a link under the tabs to its own list", async () => {
    bookRows = MANY;
    const html = await render();
    const newest = section(html, "Më të rinjtë në Librum");
    expect(titles(newest)).toEqual(Array.from({ length: 14 }, (_, i) => `Book ${String(20 - i).padStart(2, "0")}`));
    expect(newest).toMatch(linkRe("/librari?rafti=te-rinjte", TILE + " →"));
    expect(newest.indexOf("</ul>")).toBeLessThan(newest.indexOf(TILE));
    expect(section(html, "Vetëm në Librum")).not.toContain('href="/librari?rafti=vetem-ne-librum"');
    // The Jo-artistikë header links to its own list; no tile in the row.
    const nonFiction = section(html, "Libra jo-artistikë");
    expect(titles(nonFiction)).toHaveLength(10);
    expect(nonFiction).toMatch(linkRe("/librari?rafti=jo-artistike", "Shiko të gjithë →"));
    expect(nonFiction.indexOf("Shiko të gjithë →")).toBeLessThan(nonFiction.indexOf("<ul"));
    expect(nonFiction).not.toContain(TILE);
  });

  it("sl-3 a: the newest shelf always has one Shiko të gjithë listën link, after the row, whatever its size", async () => {
    for (const n of [5, 6]) {
      bookRows = MANY.slice(0, n);
      const shelf = section(await render(), "Më të rinjtë në Librum");
      expect(titles(shelf)).toHaveLength(n);
      expect(shelf.split(TILE)).toHaveLength(2);
      expect(shelf).toMatch(linkRe("/librari?rafti=te-rinjte", TILE + " →"));
      expect(shelf.indexOf("Book 01")).toBeLessThan(shelf.indexOf(TILE));
    }
  });

  // sl-2 b (swap in place), sl-4 a, sl-5 a, sl-6 a, sl-7 a: every
  // category button's row is built on the server; the buttons'
  // client component shows one at a time.
  async function categoryTabs(): Promise<{ label: string; href: string; html: string }[]> {
    const element = await BookstorePage({ searchParams: Promise.resolve({}) });
    const find = (node: unknown): { props: { tabs: { label: string; href: string; row: unknown }[] } } | null => {
      if (!node || typeof node !== "object") return null;
      if (Array.isArray(node)) {
        for (const n of node) {
          const hit = find(n);
          if (hit) return hit;
        }
        return null;
      }
      const el = node as { type?: unknown; props?: { tabs?: unknown; children?: unknown } };
      if (el.type === CategoryShelfTabs) return el as never;
      return find(el.props?.children);
    };
    const tabsEl = find(element);
    expect(tabsEl).not.toBeNull();
    return tabsEl!.props.tabs.map((t) => ({
      label: t.label,
      href: t.href,
      html: renderToStaticMarkup(t.row as Parameters<typeof renderToStaticMarkup>[0]),
    }));
  }

  it("sl-2 b: each button carries its category's newest books (14 at most), with no per-row tile", async () => {
    bookRows = MANY;
    categoryRows = [
      { position: 1, category: "Histori" },
      { position: 2, category: "Poezi" },
    ];
    const tabs = await categoryTabs();
    expect(tabs.map((t) => [t.label, t.href])).toEqual([
      ["Më të rinjtë", "/librari"],
      ["Histori", "/librari?genre=Histori"],
      ["Poezi", "/librari?genre=Poezi"],
    ]);
    // All: the newest 14; the list link sits under the tabs, not in the row.
    expect(titles(tabs[0].html)).toHaveLength(14);
    expect(tabs[0].html).not.toContain(TILE);
    // Histori: its 10 books, newest first, with no tile.
    expect(titles(tabs[1].html)).toEqual(["Book 20", "Book 18", "Book 16", "Book 14", "Book 12", "Book 10", "Book 08", "Book 06", "Book 04", "Book 02"]);
    expect(tabs[1].html).not.toContain(TILE);
    expect(tabs[1].html).toContain('aria-label="Më të rinjtë në Librum: Histori"');
    // sl-7 a: a chosen category with no books says so, with no tile.
    expect(titles(tabs[2].html)).toEqual([]);
    expect(tabs[2].html).toContain("Ende nuk ka libra në këtë kategori.");
    expect(tabs[2].html).not.toContain(TILE);
  });

  it("sl-2 b: a category with 5 books or fewer has no tile; the page only shows the first row until a tap", async () => {
    bookRows = MANY.slice(0, 9);
    categoryRows = [{ position: 1, category: "Histori" }];
    const tabs = await categoryTabs();
    expect(titles(tabs[1].html)).toEqual(["Book 08", "Book 06", "Book 04", "Book 02"]);
    expect(tabs[1].html).not.toContain(TILE);
    const shelf = section(await render(), "Më të rinjtë në Librum");
    expect(titles(shelf)).toHaveLength(9);
    expect(shelf).not.toContain("Më të rinjtë në Librum: Histori");
  });

  it("sl-2 b: a book only in a category row (older than the newest 14) still gets its stars", async () => {
    bookRows = [...Array.from({ length: 14 }, (_, i) => book(i + 2, 199)), book(1, 199, ["Poezi"])];
    categoryRows = [{ position: 1, category: "Poezi" }];
    reviewRows = [
      { book_id: "book-01", rating: 5 },
      { book_id: "book-01", rating: 4 },
    ];
    const tabs = await categoryTabs();
    expect(titles(tabs[0].html)).not.toContain("Book 01");
    expect(titles(tabs[1].html)).toEqual(["Book 01"]);
    expect(tabs[1].html).toContain("4,5 nga 5 yje, 2 vlerësime");
  });

  it("sl-6 a: the Më shumë box still links every category to its page", async () => {
    const html = await render();
    const box = html.slice(html.indexOf("<details"), html.indexOf("</details>"));
    expect(box).toContain("Më shumë <span");
    expect(box).toContain('href="/librari?genre=Horror"');
  });

  it("sl-1 a: each row is the labelled sliding list; the arrows stay hidden until the browser measures the row", async () => {
    const html = await render();
    expect(html).toMatch(/<ul class="relative [^"]*snap-x[^"]*overflow-x-auto[^"]*" aria-label="Më të rinjtë në Librum" tabindex="-1">/);
    // Audit N1: room for focus rings and cover shadows inside the row,
    // cancelled by matching negative margins (no layout change).
    const row = html.match(/<ul class="relative ([^"]*)" aria-label="Më të rinjtë në Librum"/)?.[1] ?? "";
    for (const c of ["mt-3", "pt-2", "pb-2", "sm:-mx-2", "sm:px-2", "sm:-mb-2", "sm:scroll-px-2"]) expect(row.split(" "), c).toContain(c);
    // Audit N2: both arrows are always in the page, hidden at the ends
    // (out of the tab order) rather than removed.
    for (const label of ["Librat e mëparshëm", "Librat e tjerë"]) {
      expect(html).toMatch(new RegExp(`<button type="button" aria-label="${label}" aria-hidden="true" tabindex="-1" class="[^"]* invisible"`));
    }
  });

  it("sl-1 a: a shelf's list: its title, the count, a chip back to Libraria, its books, no shelves", async () => {
    bookRows = MANY;
    const html = await render({ rafti: "te-rinjte" });
    expect(html).toMatch(/<h1[^>]*>Më të rinjtë në Librum<\/h1>/);
    expect(html).toContain(">20 libra<");
    expect(html).toMatch(new RegExp('<a\\b(?=[^>]*aria-label="Hiq Më të rinjtë në Librum")(?=[^>]*href="/librari")'));
    expect(titles(html)).toHaveLength(20);
    expect(titles(html)[0]).toBe("Book 20");
    expect(html).not.toContain(TILE);
    expect(html).not.toContain("Libra jo-artistikë");
    expect(html).not.toContain("Bota e leximit ju pret");
  });

  it("sl-1 a: the other lists hold only their shelf's books", async () => {
    bookRows = MANY.map((b, i) => (i < 5 ? { ...b, only_on_librum: false } : b));
    expect(titles(await render({ rafti: "vetem-ne-librum" }))).toHaveLength(15);
    const nonFiction = await render({ rafti: "jo-artistike" });
    expect(nonFiction).toMatch(/<h1[^>]*>Libra jo-artistikë<\/h1>/);
    expect(titles(nonFiction)).toEqual(["Book 20", "Book 18", "Book 16", "Book 14", "Book 12", "Book 10", "Book 08", "Book 06", "Book 04", "Book 02"]);
  });

  it("sl-1 a: a list shows 48 books at most and says so", async () => {
    bookRows = Array.from({ length: 50 }, (_, i) => book(i + 1, 199, ["Letërsi artistike"], { created_at: `2026-10-01T00:00:${String(i).padStart(2, "0")}Z` }));
    const html = await render({ rafti: "te-rinjte" });
    expect(titles(html)).toHaveLength(48);
    expect(html).toContain("Po shfaqen 48 librat e parë");
  });

  it("sl-1 a: an unknown list opens the shelves; a category or search wins over a list; a failed read says so", async () => {
    expect(await render({ rafti: "nope" })).toContain("Libra jo-artistikë");
    expect(await render({ rafti: "toString" })).toContain("Libra jo-artistikë");
    expect(await render({ rafti: "te-rinjte", genre: "Filozofi" })).toMatch(/<h1[^>]*>Filozofi<\/h1>/);
    failBookList = true;
    expect(await render({ rafti: "te-rinjte" })).toContain("Libraria nuk u hap dot tani.");
  });

  it("no match shows the help line and a way back; an unknown genre is ignored", async () => {
    const html = await render({ q: "zzz" });
    expect(html).toContain("Asnjë libër nuk përputhet me kërkimin tuaj.");
    expect(html).toMatch(linkRe("/librari", "Kthehu te Libraria"));
    expect(await render({ genre: "Nope" })).toContain("Më të rinjtë në Librum");
  });

  it("no slides showing, or the slides read fails: no banner", async () => {
    expect(await render()).not.toContain('aria-roledescription="carousel"');
    slideRows = [slideRow(1, "book-03")];
    failSlideRead = true;
    expect(await render()).not.toContain('aria-roledescription="carousel"');
  });

  it("redesign 12-22 (Version B): the banner is a card carousel in the shelves' column, under the Libraria heading", async () => {
    slideRows = [slideRow(1, "book-03"), slideRow(2, "book-08")];
    const html = await render();
    const heading = html.indexOf(">Libraria<");
    const banner = html.indexOf('aria-roledescription="carousel"');
    expect(banner).toBeGreaterThan(-1);
    // The heading sits inside the carousel's top row, beside the arrows.
    expect(heading).toBeGreaterThan(banner);
    expect(html.indexOf('aria-label="Slajdi tjetër"')).toBeGreaterThan(heading);
    // Rounded cards; the next one peeks in.
    expect(html).toMatch(/class="[^"]*group relative[^"]*rounded-\[20px\]/);
    expect(html).toContain("[--slide-w:90%] sm:[--slide-w:78%]");
  });

  it("with no banner the Libraria heading still shows, above the shelves", async () => {
    const html = await render();
    expect(html).not.toContain('aria-roledescription="carousel"');
    expect(html.indexOf(">Libraria<")).toBeLessThan(html.indexOf('class="page-container pb-10 md:pb-12"'));
  });

  it("the banner: the view's slides in order as solid cards, each with the book's own title, author, price pill and link, no uploaded picture (lr3-1 a)", async () => {
    slideRows = [
      slideRow(1, "book-03", { tag: "Ofertë e javës", phone_image_path: PIC(7) }),
      slideRow(2, "book-08"),
      slideRow(3, "book-missing"),
    ];
    const html = await render();
    expect(html).toContain('aria-roledescription="carousel"');
    // A slide whose book the shop can't read hides by itself (lr3-5 a).
    expect(html).not.toContain("Slide line 3.");
    expect(html).toContain('aria-label="1 nga 2"');
    expect(html.indexOf("Slide line 1.")).toBeLessThan(html.indexOf("Slide line 2."));
    expect(html).toMatch(linkRe("/libra/book-03", "", 'class="[^"]*group relative'));
    expect(html).toContain(">Book 03</p>");
    expect(html).toContain("nga An Author");
    expect(html).toContain(">Ofertë e javës</span>");
    expect(html).not.toContain("<picture");
    expect(html).not.toContain("srcSet");
    expect(html).not.toContain("cdn.example/libraria/");
    expect(html).toContain("Bleje · 199");
    // Two slides: arrows and dots.
    expect(html).toContain('aria-label="Slajdi tjetër"');
    expect(html).toContain('aria-label="Shko te slajdi 2"');
  });

  // LR1 patch 4: "Çfarë po lexojmë".
  it("no pick, or the picks read fails: no Çfarë po lexojmë section", async () => {
    expect(await render()).not.toContain("Çfarë po lexojmë");
    pickRows = [pickRow(1, "book-03")];
    failPickRead = true;
    expect(await render()).not.toContain("Çfarë po lexojmë");
  });

  it("the newest pick shows after Vetëm në Librum and before Libra jo-artistikë, as a compact card (lr4-1 a)", async () => {
    bookRows = BOOKS.map((b) => (b.id === "book-05" ? { ...b, only_on_librum: true } : b));
    pickRows = [pickRow(1, "book-03"), pickRow(3, "book-06", { badge: null, quote_from: "author" })];
    reviewRows = [{ book_id: "book-06", rating: 4 }, { book_id: "book-06", rating: 5 }];
    const html = await render();
    const pick = section(html, "Çfarë po lexojmë");
    expect(html.indexOf(">Vetëm në Librum</h2>")).toBeLessThan(html.indexOf("Çfarë po lexojmë"));
    expect(html.indexOf("Çfarë po lexojmë")).toBeLessThan(html.indexOf("Libra jo-artistikë"));
    // pick-3 is the newest; pick-1 is a past pick.
    expect(pick).toContain("“Pick quote 3.”");
    expect(pick).not.toContain("Pick quote 1.");
    expect(pick).toMatch(linkRe("/libra/book-06", "Book 06"));
    expect(pick).toContain(">An Author</p>");
    expect(pick).toMatch(linkRe("/librari/cfare-po-lexojme", "Të gjitha zgjedhjet ›"));
    // Gone by design: note, attribution, (Autor), stars, price, card button, Më shumë.
    for (const gone of ["Pick note 3.", "autori i librit", "(Autor)", "yje", "199 lekë", "Shto në shportë", "Më shumë ›"]) {
      expect(pick, gone).not.toContain(gone);
    }
  });

  it("a pick quoted from the book: no badge, no nga <title>; even with only one pick, Të gjitha zgjedhjet shows", async () => {
    pickRows = [pickRow(1, "book-03")];
    const pick = section(await render(), "Çfarë po lexojmë");
    expect(pick).not.toContain("Zgjedhja e Librum");
    expect(pick).not.toContain("nga <i>Book 03</i>");
    expect(pick).not.toContain("Më shumë");
    expect(pick).toMatch(linkRe("/librari/cfare-po-lexojme", "Të gjitha zgjedhjet ›"));
  });

  it("an 18+ pick shows no 18+ tag (lr4-5 b); free and pre-order picks show no card button", async () => {
    bookRows = BOOKS.map((b) => (b.id === "book-03" ? { ...b, is_adult: true } : b));
    pickRows = [pickRow(1, "book-03")];
    expect(section(await render(), "Çfarë po lexojmë")).not.toContain("18+");
    pickRows = [pickRow(1, "book-09")];
    expect(section(await render(), "Çfarë po lexojmë")).not.toContain("Merre falas");
    pickRows = [pickRow(1, "book-08")];
    expect(section(await render(), "Çfarë po lexojmë")).not.toContain("Shiko librin");
  });

  it("a pick whose book the shop can't read is skipped; the next one shows (lr4-3 a)", async () => {
    pickRows = [pickRow(2, "book-missing"), pickRow(1, "book-03")];
    const pick = section(await render(), "Çfarë po lexojmë");
    expect(pick).toContain("Pick quote 1.");
    expect(pick).not.toContain("Pick quote 2.");
  });

  it("a signed-in reader: the pick card has no Shto, Në shportë or Shiko librin button in any state", async () => {
    signedInUser = { id: "reader-1" };
    pickRows = [pickRow(1, "book-03")];
    expect(section(await render(), "Çfarë po lexojmë")).not.toContain("Shto në shportë");
    cartRows = [{ reader_id: "reader-1", book_id: "book-03", gift_email: null }];
    expect(section(await render(), "Çfarë po lexojmë")).not.toContain("Në shportë");
    cartRows = [];
    purchaseRows = [{ reader_id: "reader-1", book_id: "book-03" }];
    ownedIds = ["book-03"];
    expect(section(await render(), "Çfarë po lexojmë")).not.toContain("Shiko librin");
  });

  it("one slide: no arrows and no dots", async () => {
    slideRows = [slideRow(1, "book-03")];
    const html = await render();
    expect(html).toContain("Slide line 1.");
    expect(html).not.toContain("Slajdi tjetër");
    expect(html).not.toContain("Shko te slajdi");
  });

  it("an empty shop says so; a failed load says it could not open, with no strip", async () => {
    bookRows = [];
    expect(await render()).toContain("Ende nuk ka libra.");
    bookRows = BOOKS;
    failBookList = true;
    const html = await render();
    expect(html).toContain("Libraria nuk u hap dot tani.");
    expect(html).not.toContain("I ri në Librum");
    expect(await render({ genre: "Filozofi" })).toContain("Libraria nuk u hap dot tani.");
  });

  it("phone width: the sideways shelf rows are positioned, so their hidden star text can't widen the page", async () => {
    const html = await render();
    const rows = html.match(/<ul class="[^"]*overflow-x-auto[^"]*"/g) ?? [];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row).toMatch(/class="relative /);
  });
});
