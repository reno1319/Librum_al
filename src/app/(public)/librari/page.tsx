import Link from "next/link";
import { AdultTag } from "@/components/adult-tag";
import { bundleIsAdult } from "@/lib/book-reader-details";
import { createClient } from "@/lib/supabase/server";
import { formatCatalogPriceLabel } from "@/lib/catalog-price";
import { parseBookstoreQuery, buildBookstoreHref, countCatalogueFacets, type FacetRow } from "@/lib/bookstore";
import { GENRES } from "@/lib/genres";
import { StoreBookCard } from "@/components/store-book-card";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClasses } from "@/components/ui/button";
import { resolveBookByline } from "@/lib/book-byline";
import { resolveMaintenanceMode } from "@/lib/maintenance-mode";
import { MaintenanceNotice } from "@/components/maintenance-notice";
import { LibrariaBanner, type BannerSlide } from "@/components/libraria-banner";
import { MAX_SHOWING_SLIDES } from "@/lib/libraria-banner";
import { LibrariaPickCard } from "@/components/libraria-pick";
import {
  fetchCartBookIds,
  fetchOwnedOrOwnBookIds,
  fetchRatings,
  fetchReadingPicks,
  type ReadingPick,
} from "@/lib/libraria-picks-read";
import {
  categoryButtons,
  NON_FICTION_GENRES,
  storeCardAction,
  type RatingSummary,
} from "@/lib/libraria-store";
import type { PublicBook, PublicBundle } from "@/lib/types";
import type { PenNameRef } from "@/lib/pen-names";
import type { Metadata } from "next";
import { canonicalMetadata } from "@/lib/seo";
import { DismissableDetails } from "@/components/dismissable-details";
import { DetailsCloseButton } from "@/components/details-close-button";
import { LISTED_BOOK_STATUSES } from "@/lib/preorder-reader";
import { ShelfSlider } from "@/components/shelf-slider";
import { CategoryShelfTabs } from "@/components/category-shelf-tabs";

export const metadata: Metadata = {
  // M2 (Renato 11-27, fx5 a): the bare address as canonical link.
  ...canonicalMetadata("/librari"),
  title: "Libraria",
  description: "Zbuloni libra elektronikë të pavarur nga autorë që shkruajnë shqip në Librum.",
};

// ALL-CUTOVER APP-A: reads the maintenance env var on every request, so
// this route must never be statically cached -- see V3 §3.
export const dynamic = "force-dynamic";

// LR1 (Renato 11-25, hand sketch, pictures r4 and patch 1 pictures v2):
// Libraria is a shop front of shelves. Two views at one address:
//   - the shelves (no search, no category): the banner slides (patch
//     3; none saved = no banner), "Më të rinjtë në Librum" with
//     category buttons and the "Më shumë kategori" box, "Libra që i
//     gjeni vetëm në Librum", "Çfarë po lexojmë" (patch 4: the newest
//     pick, "Më shumë ›" to every pick), "Libra
//     jo-artistikë", "Paketat" (lr1-10 a), and, for visitors only,
//     "Bota e leximit ju pret" (lr1-5 a, his text as written, lr1-11 b);
//   - the results (?q= and/or ?genre=): only the matching books, newest
//     first, with no filters and no sort (lr1-6 c, lr1-6b a).
// The sidebar filters, the price filter, the sort, the full list, the
// Klasikët shelf (lr1-7 a) and the "Jeni autor?" band are gone. Old
// links that carry ?sort=, ?minPrice= or ?maxPrice= still open, and
// those parts are ignored. The header is Libraria's own (layout.tsx).
// Buying stays on the book page except "Shto" (lr1-4 a), which adds a
// paid live book to the cart without leaving the page.

// PEN-NAMES-1 (migration 20261019184512): every byline on this page is
// the book's (or bundle's) pen name, embedded from the public_pen_names
// view as `pen` -- no account columns -- and links to /autore/<pen
// name id>.
// PEN-NAMES-2: every read on this page goes through the public views.
type BookWithAuthor = PublicBook & {
  pen: PenNameRef | null;
};
type BundleWithAuthor = Pick<PublicBundle, "id" | "title" | "price_all"> & {
  pen: PenNameRef | null;
  // REDESIGN STEP 3: member rows, for the stacked covers and the count.
  // BD15 P8: is_adult and status for the bundle's 18+ tag (bundleIsAdult).
  bundle_books?:
    | { books: (Pick<PublicBook, "cover_path" | "status"> & Pick<PublicBook, "is_adult">) | null }[]
    | null;
};
type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

// Hard cap while the catalog is small -- see the Phase 6 bookstore
// audit. A real pagination UI is separate, later work; this just
// prevents an unbounded grid once the catalog grows. This is the
// VISIBLE result cap, applied after sorting -- see SEARCH_CANDIDATE_LIMIT
// below for the separate, larger concept it must not be confused with.
const SEARCH_RESULT_LIMIT = 48;

// How many matching books search_books() (or the plain newest-first
// query, when there's no search term) may return before the app sorts
// and applies SEARCH_RESULT_LIMIT. This must be large enough to cover
// every book that could plausibly match, not just the 48 eventually
// shown -- otherwise sorting (newest/price/bestselling) would silently
// run over an incomplete, arbitrary subset of the true matches instead
// of the whole matched set (see the Phase 6B-2 correction audit). Also
// doubles as the bound this same query set uses to report an honest
// "N books" / "showing the first 48" count below without a second,
// separate counting query. 500 is a bounded ceiling appropriate for
// Librum's current catalog size, not a claim that it's correct at
// arbitrary scale -- see the comment on search_books() in
// supabase/schema.sql for the full reasoning.
const SEARCH_CANDIDATE_LIMIT = 500;

// A small, fixed cap on the secondary Bundles section below the main
// grid -- bundles are a distinct product entity from books, not part
// of the filtered book search, so they're always the same "most recent
// published bundles" list regardless of the active book filters.
const BUNDLE_LIMIT = 8;

async function fetchSearchResults(
  supabase: SupabaseClient,
  {
    q,
    genre,
  }: {
    q?: string;
    genre?: string;
  },
): Promise<{ books: BookWithAuthor[]; error: boolean; totalMatched: number }> {
  // ALL-WIRING-2: every price predicate on this page reads
  // `books.price_all`, in WHOLE LEK, and a row with no authored ALL
  // price is excluded unconditionally -- not only when a price filter
  // is active. That exclusion is the storefront half of the null rule:
  // such a book is neither free nor purchasable, so it does not belong
  // in a grid whose whole purpose is choosing something to buy. The
  // same two changes are made inside search_books() so the searched and
  // unsearched paths can never disagree about which books exist.
  const baseQuery = () => {
    let query = supabase
      .from("public_books")
      .select("*, pen:public_pen_names(id, name)")
      // BD16 P4 (D1): pre-orders are listed, with their badge.
      .in("status", LISTED_BOOK_STATUSES)
      .not("price_all", "is", null);
    // BD15 P8: a category matches a book in ANY of its (up to 3)
    // categories, not only its primary one.
    if (genre) query = query.contains("categories", [genre]);
    return query;
  };

  const term = q?.trim();
  let results: BookWithAuthor[];
  let hadError = false;

  if (!term) {
    const { data, error } = await baseQuery()
      .order("created_at", { ascending: false })
      .limit(SEARCH_CANDIDATE_LIMIT)
      .returns<BookWithAuthor[]>();
    if (error) {
      console.error("Bookstore: failed to load books:", error);
      hadError = true;
    }
    results = data ?? [];
  } else {
    // Diacritic-tolerant matching (e.g. "Kerc" finding "Kërc") needs
    // Postgres's unaccent(), which the Supabase-js query builder can't
    // express directly -- so matching itself happens server-side in the
    // search_books() RPC (see supabase/schema.sql), which returns only
    // matched book ids. This still fully respects the same genre/price/
    // published-only scoping baseQuery() applies elsewhere on this page
    // -- those filters are passed into the RPC and enforced inside it.
    // ALL-WIRING-2: the RPC's parameter NAMES still read
    // `min_price_cents`/`max_price_cents` and are deliberately not
    // renamed in this patch -- renaming a function's parameters changes
    // its call signature for every caller at once, and this patch is
    // already the atomic free/paid cutover. The VALUES they carry are
    // whole lek, matching `books.price_all`, which is what the function
    // body now compares them against. The rename is a later, separate
    // change; until then this comment is the contract.
    const { data: matches, error: searchError } = await supabase.rpc(
      "search_books",
      {
        search_term: term,
        // BD15 P8: search_books() still compares the primary genre only,
        // so the category is applied in the id re-fetch below instead
        // (any of the 3 categories), with no database change. Known
        // limit: the 500 candidate cap applies before the category.
        genre_filter: null,
        // LR1 (lr1-6 a): no price filter any more.
        min_price_cents: null,
        max_price_cents: null,
        result_limit: SEARCH_CANDIDATE_LIMIT,
      },
    );

    if (searchError) {
      console.error("Bookstore search: search_books RPC failed:", searchError);
      hadError = true;
      results = [];
    } else {
      const matchedIds = (matches as { book_id: string }[] ?? []).map(
        (row) => row.book_id,
      );

      let matchedBooks: BookWithAuthor[] = [];
      if (matchedIds.length > 0) {
        // Re-fetch full rows for the matched ids the same normal way
        // every other book listing on this page already does -- the
        // RPC only ever hands back ids, never book/profile data itself.
        let matchedQuery = supabase
          .from("public_books")
          .select("*, pen:public_pen_names(id, name)")
          .in("status", LISTED_BOOK_STATUSES)
          .not("price_all", "is", null)
          .in("id", matchedIds);
        if (genre) matchedQuery = matchedQuery.contains("categories", [genre]);
        const { data: fetchedBooks, error: fetchError } = await matchedQuery
          .returns<BookWithAuthor[]>();

        if (fetchError) {
          console.error(
            "Bookstore search: failed to load matched books:",
            fetchError,
          );
          hadError = true;
        } else {
          matchedBooks = fetchedBooks ?? [];
        }
      }

      // .in() doesn't preserve the RPC's return order, and the RPC's
      // order isn't meaningful anyway -- explicitly apply the same
      // newest-first order the no-search-term branch above uses.
      results = [...matchedBooks].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
    }
  }

  // LR1 (lr1-6 b a): results are newest first, with no sort menu.

  // Captured before the final visible-result slice below, so the page
  // can show an honest "N books" (when we definitely have everything)
  // or "showing the first 48" (when we know there's more) without a
  // second, separate counting query -- see SEARCH_CANDIDATE_LIMIT above.
  const totalMatched = results.length;

  return { books: results.slice(0, SEARCH_RESULT_LIMIT), error: hadError, totalMatched };
}

// Published bundles only -- the same "published or own author" policy
// that already governs books also covers bundles (see schema.sql), but
// this is a public, unauthenticated-safe listing page, so it only ever
// asks for status = 'published' rather than relying on RLS alone to
// hide drafts. Only the fields this section actually displays are
// selected -- no description, no author_id-only internals.
//
// ALL-WIRING-5: this rail is a discovery surface, so a bundle with no
// authored ALL price is excluded here exactly as an unpriced book is
// excluded from the grid above. It stays published and stays reachable
// at its own address, which says "Price unavailable"; its author still
// sees it on their dashboard, which is where the price gets set. The
// legacy `price_cents` is neither selected nor filtered on.
//
// REDESIGN STEP 3: the same one query also embeds each bundle's member
// rows and their covers (bundle_books -> books.cover_path) for the
// stacked-cover card and its "N books" count. The count is the
// membership, as on the bundle's own page; a member this visitor cannot
// read (RLS) still counts but draws no cover.
async function fetchPublishedBundles(
  supabase: SupabaseClient,
): Promise<BundleWithAuthor[]> {
  const { data, error } = await supabase
    .from("public_bundles")
    .select(
      "id, title, price_all, pen:public_pen_names(id, name), bundle_books(books:public_books(cover_path, status, is_adult))",
    )
    .eq("status", "published")
    .not("price_all", "is", null)
    .order("created_at", { ascending: false })
    .limit(BUNDLE_LIMIT)
    .returns<BundleWithAuthor[]>();

  if (error) {
    // Same fail-soft posture as the rest of this page -- Bundles is a
    // secondary section, not core inventory, so a failure here just
    // means the section doesn't render rather than erroring the whole
    // Bookstore.
    console.error("Bookstore: failed to load published bundles:", error);
    return [];
  }

  return data ?? [];
}

function coverUrlFor(supabase: SupabaseClient, coverPath: string | null | undefined) {
  return coverPath
    ? supabase.storage.from("covers").getPublicUrl(coverPath).data.publicUrl
    : null;
}

// LR1 patch 3: the slides that show today (the view keeps only those
// whose book Libraria lists, inside their days, Tirana), in staff order,
// at most 6 (lr3-7 a). Each takes its book's title, byline, cover and
// link (lr3-1 a, lr1-2c a). A failed read shows no banner.
type SlideViewRow = {
  id: string;
  book_id: string;
  description: string;
  tag: string | null;
  image_path: string;
  phone_image_path: string | null;
};
async function fetchBannerSlides(supabase: SupabaseClient): Promise<BannerSlide[]> {
  const { data, error } = await supabase
    .from("public_libraria_banner_slides")
    .select("id, book_id, description, tag, image_path, phone_image_path")
    .order("position", { ascending: true })
    .limit(MAX_SHOWING_SLIDES)
    .returns<SlideViewRow[]>();
  if (error) {
    console.error("Libraria: failed to load the banner slides:", error);
    return [];
  }
  const rows = data ?? [];
  if (rows.length === 0) return [];
  const { data: books, error: booksError } = await supabase
    .from("public_books")
    .select("*, pen:public_pen_names(id, name)")
    .in("id", [...new Set(rows.map((r) => r.book_id))])
    .returns<BookWithAuthor[]>();
  if (booksError) {
    console.error("Libraria: failed to load the banner books:", booksError);
    return [];
  }
  const byId = new Map((books ?? []).map((b) => [b.id, b]));
  const picture = (path: string) => supabase.storage.from("libraria").getPublicUrl(path).data.publicUrl;
  return rows.flatMap((r) => {
    const book = byId.get(r.book_id);
    if (!book) return [];
    return [
      {
        id: r.id,
        href: `/libra/${book.id}`,
        title: book.title,
        author: resolveBookByline(book),
        description: r.description,
        tag: r.tag,
        pictureUrl: picture(r.image_path),
        phonePictureUrl: r.phone_image_path ? picture(r.phone_image_path) : null,
        coverUrl: coverUrlFor(supabase, book.cover_path),
        price: book.price_all === null ? null : formatCatalogPriceLabel(book.price_all),
      },
    ];
  });
}

// A shelf row (Renato 11-26, Kobo-style): 5 across on a computer, the
// arrows slide it twice, so 3 pages hold 14 books and the "Shiko të
// gjithë listën" tile. The tile shows after the last book whenever the
// row can slide, i.e. it has more books than one page of 5 (sl-3 a),
// and opens the shelf's own list (sl-1 a).
const SHELF_ROW_BOOKS = 14;

// The shelves, by their list's ?rafti= key (sl-1 a).
const SHELVES: Record<string, { title: string; genres?: readonly string[]; onlyOnLibrum?: boolean }> = {
  "te-rinjte": { title: "Më të rinjtë në Librum" },
  "vetem-ne-librum": { title: "Vetëm në Librum", onlyOnLibrum: true },
  "jo-artistike": { title: "Libra jo-artistikë", genres: NON_FICTION_GENRES },
};
type ShelfKey = "te-rinjte" | "vetem-ne-librum" | "jo-artistike";

function shelfKeyFor(raw: string | undefined): ShelfKey | undefined {
  return raw && Object.hasOwn(SHELVES, raw) ? (raw as ShelfKey) : undefined;
}

// The newest listed books of a shelf -- the same listed-and-priced
// scoping as the results.
function shelfQuery(supabase: SupabaseClient, key: ShelfKey, { count = false }: { count?: boolean } = {}) {
  const shelf = SHELVES[key];
  let query = supabase
    .from("public_books")
    .select("*, pen:public_pen_names(id, name)", count ? { count: "exact" } : undefined)
    .in("status", LISTED_BOOK_STATUSES)
    .not("price_all", "is", null);
  if (shelf.genres) query = query.overlaps("categories", [...shelf.genres]);
  // LR1 patch 2: the view's only_on_librum is already false on a free
  // classic (a public-domain edition, lr1-1 c).
  if (shelf.onlyOnLibrum) query = query.eq("only_on_librum", true);
  return query.order("created_at", { ascending: false });
}

// A shelf row: the newest books the row holds. Fail-soft: an error
// gives null, and the caller decides what that hides.
async function fetchShelf(supabase: SupabaseClient, key: ShelfKey): Promise<BookWithAuthor[] | null> {
  const { data, error } = await shelfQuery(supabase, key)
    .limit(SHELF_ROW_BOOKS)
    .returns<BookWithAuthor[]>();
  if (error) {
    console.error("Libraria: failed to load a shelf:", error);
    return null;
  }
  return data ?? [];
}

// One category button's row under "Më të rinjtë" (sl-2 b): that
// category's newest books, read up front so a tap swaps at once
// (sl-4 a). Fail-soft: an error gives null (the row says so).
async function fetchCategoryRow(supabase: SupabaseClient, genre: string): Promise<BookWithAuthor[] | null> {
  const { data, error } = await shelfQuery(supabase, "te-rinjte")
    .contains("categories", [genre])
    .limit(SHELF_ROW_BOOKS)
    .returns<BookWithAuthor[]>();
  if (error) {
    console.error("Libraria: failed to load a category row:", error);
    return null;
  }
  return data ?? [];
}

// A shelf's own list (sl-1 a): its newest books, capped like the
// results, with the full count for the count line.
async function fetchShelfList(
  supabase: SupabaseClient,
  key: ShelfKey,
): Promise<{ books: BookWithAuthor[]; error: boolean; totalMatched: number }> {
  const { data, error, count } = await shelfQuery(supabase, key, { count: true })
    .limit(SEARCH_RESULT_LIMIT)
    .returns<BookWithAuthor[]>();
  if (error) {
    console.error("Libraria: failed to load a shelf list:", error);
    return { books: [], error: true, totalMatched: 0 };
  }
  const books = data ?? [];
  return { books, error: false, totalMatched: count ?? books.length };
}

// Which categories have a listed book (for the category buttons).
// Bounded like the old sidebar counts; a failed read gives no buttons.
const FACET_SCAN_LIMIT = 1000;

async function fetchGenresWithBooks(supabase: SupabaseClient): Promise<string[]> {
  const { data, error } = await supabase
    .from("public_books")
    .select("categories, pen:public_pen_names(id, name)")
    .in("status", LISTED_BOOK_STATUSES)
    .not("price_all", "is", null)
    .limit(FACET_SCAN_LIMIT)
    .returns<FacetRow[]>();
  if (error) {
    console.error("Libraria: failed to load the categories:", error);
    return [];
  }
  return countCatalogueFacets(data ?? []).genres.map((g) => g.genre);
}

// LR1 patch 2 (lb5 a): the category buttons staff chose, in their
// order. Fail-soft: a failed read gives none, so the page falls back to
// the A–Zh rule (lr2-5 b).
async function fetchStaffCategoryButtons(supabase: SupabaseClient): Promise<string[]> {
  const { data, error } = await supabase
    .from("libraria_category_buttons")
    .select("category")
    .order("position", { ascending: true })
    .returns<{ category: string }[]>();
  if (error) {
    console.error("Libraria: failed to load the category buttons:", error);
    return [];
  }
  return (data ?? []).map((r) => r.category);
}

// A2 page heading: thin serif, as on the homepage (Renato D6).
// LIBRARIA REDESIGN (12-22, version "A top + B rest"): bigger serif
// headings with a small red eyebrow line above them.
const SECTION_HEADING = "font-serif text-[2rem] font-normal leading-[1.05] tracking-[-0.01em] text-primary sm:text-[2.5rem]";
const EYEBROW = "mb-2 text-xs font-semibold tracking-[0.14em] text-accent uppercase";
const TEXT_LINK_CLASSES =
  "focus-ring rounded-sm text-sm font-medium text-primary underline underline-offset-2 hover:decoration-2";

type CardContext = {
  supabase: SupabaseClient;
  ratings: Map<string, RatingSummary>;
  signedIn: boolean;
  cartBookIds: Set<string>;
  ownedOrOwnBookIds: Set<string>;
};

export default async function BookstorePage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    genre?: string;
    sort?: string;
    minPrice?: string;
    maxPrice?: string;
    rafti?: string;
  }>;
}) {
  // ALL-CUTOVER APP-A: schema-sensitive public discovery page (V3 §3) --
  // checked as the first statement, before any Supabase call.
  if (resolveMaintenanceMode(process.env.ALL_CUTOVER_MAINTENANCE_MODE)) {
    return <MaintenanceNotice />;
  }

  const rawQuery = await searchParams;
  const supabase = await createClient();
  // Only the words and the category count now (lr1-6 c).
  const { q, genre } = parseBookstoreQuery(rawQuery);
  const words = q?.trim() || undefined;
  // A shelf's own list (sl-1 a); a search or category wins over it.
  const shelfKey = words || genre ? undefined : shelfKeyFor(rawQuery.rafti);
  const isResults = Boolean(words || genre || shelfKey);

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const [cartBookIds, ownedOrOwnBookIds] = user
    ? await Promise.all([fetchCartBookIds(supabase, user.id), fetchOwnedOrOwnBookIds(supabase, user.id)])
    : [new Set<string>(), new Set<string>()];

  if (isResults) {
    const { books, error, totalMatched } = shelfKey
      ? await fetchShelfList(supabase, shelfKey)
      : await fetchSearchResults(supabase, { q: words, genre });
    const ratings = await fetchRatings(supabase, books.map((b) => b.id));
    const ctx: CardContext = { supabase, ratings, signedIn: !!user, cartBookIds, ownedOrOwnBookIds };
    return (
      <main className="flex-1 bg-surface">
        <div className="page-container pt-5 pb-10 sm:pt-6 md:pb-12">
          <ResultsView
            words={words}
            genre={genre}
            shelfTitle={shelfKey && SHELVES[shelfKey].title}
            books={books} error={error} totalMatched={totalMatched} ctx={ctx} />
        </div>
      </main>
    );
  }

  const [newest, onlyOnLibrum, nonFiction, bundles, slides, genresWithBooks, staffCategories, picks] = await Promise.all([
    fetchShelf(supabase, "te-rinjte"),
    fetchShelf(supabase, "vetem-ne-librum"),
    fetchShelf(supabase, "jo-artistike"),
    fetchPublishedBundles(supabase),
    fetchBannerSlides(supabase),
    fetchGenresWithBooks(supabase),
    fetchStaffCategoryButtons(supabase),
    // LR1 patch 4: the newest pick, plus one more to know whether the
    // "Më shumë" page has a past pick to show.
    fetchReadingPicks(supabase, 2),
  ]);
  const pick = picks[0] ?? null;
  const buttons = categoryButtons(genresWithBooks, staffCategories);
  const categoryRows = newest && newest.length > 0 ? await Promise.all(buttons.map((g) => fetchCategoryRow(supabase, g))) : [];
  const shown = [
    ...(newest ?? []),
    ...categoryRows.flatMap((r) => r ?? []),
    ...(onlyOnLibrum ?? []),
    ...(nonFiction ?? []),
    ...(pick ? [pick.book] : []),
  ];
  const ratings = await fetchRatings(supabase, [...new Set(shown.map((b) => b.id))]);
  const ctx: CardContext = { supabase, ratings, signedIn: !!user, cartBookIds, ownedOrOwnBookIds };

  return (
    <main className="flex-1 bg-surface">
      {/* LIBRARIA REDESIGN (12-22, "Version B"): a visible "Libraria."
          heading; with slides it sits above the card carousel, beside
          its counter and arrows. LR1 patch 3: no slides = no carousel. */}
      {slides.length > 0 ? (
        <div className="pt-8 sm:pt-10">
          <LibrariaBanner slides={slides} heading={<LibrariaHeading />} />
        </div>
      ) : (
        <div className="page-container pt-8 sm:pt-10">
          <LibrariaHeading />
        </div>
      )}
      <div className="page-container pb-10 md:pb-12">

        {newest === null ? (
          <EmptyState
            className="mt-10"
            title="Libraria nuk u hap dot tani."
            description="Ju lutemi provoni përsëri pas pak."
          />
        ) : newest.length === 0 ? (
          <EmptyState
            className="mt-10"
            title="Ende nuk ka libra."
            description="Kthehuni së shpejti."
            action={
              <Link href="/" className={TEXT_LINK_CLASSES}>
                Kthehuni në faqen kryesore
              </Link>
            }
          />
        ) : (
          <ShelfSection title={SHELVES["te-rinjte"].title} first hiddenTitle>
            <CategoryShelfTabs
              tabs={[
                {
                  label: "Më të rinjtë",
                  href: "/librari",
                  row: <ShelfRow label={SHELVES["te-rinjte"].title} books={newest} ctx={ctx} />,
                },
                ...buttons.map((g, i) => {
                  const listHref = buildBookstoreHref({}, { genre: g });
                  return {
                    label: g,
                    href: listHref,
                    row: <ShelfRow label={`${SHELVES["te-rinjte"].title}: ${g}`} books={categoryRows[i]} ctx={ctx} />,
                  };
                }),
              ]}
              more={<MoreCategories />}
            />
            <p className="mt-6 text-right">
              <ArrowLink href="/librari?rafti=te-rinjte" label="Shiko të gjithë listën" />
            </p>
          </ShelfSection>
        )}

        {/* LR1 patch 2 (lr1-1 c): the books their authors ticked, newest
            first; hidden while there are none. */}
        {/* LIBRARIA REDESIGN: "Vetëm në Librum" (dark card) and "Çfarë po
            lexojmë" (cream card) side by side from lg up. */}
        {((onlyOnLibrum && onlyOnLibrum.length > 0) || pick) && (
          <div
            className={`mt-14 grid gap-6 sm:mt-20 ${
              onlyOnLibrum && onlyOnLibrum.length > 0 && pick ? "lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : ""
            }`}
          >
            {onlyOnLibrum && onlyOnLibrum.length > 0 && (
              <Shelf shelfKey="vetem-ne-librum" books={onlyOnLibrum} ctx={ctx} />
            )}
            {pick && <ReadingPickSection pick={pick} ctx={ctx} />}
          </div>
        )}

        {/* LR1 patch 4: the newest pick whose book Libraria lists
            (lr4-1 a, lr4-3 a); none = no section. */}
        {nonFiction && nonFiction.length > 0 && <Shelf shelfKey="jo-artistike" books={nonFiction} ctx={ctx} />}

        {bundles.length > 0 && <BundlesSection bundles={bundles} supabase={supabase} />}

        {!user && <ReadingInvite />}
      </div>
    </main>
  );
}

// LR1 patch 4 (sketch r4, lb3 a): "Çfarë po lexojmë", the box, then
// "Më shumë ›" to every pick (lr4-2 a) when there is a past one.
function ReadingPickSection({ pick, ctx }: { pick: ReadingPick; ctx: CardContext }) {
  const { book } = pick;
  return (
    <section className="flex flex-col rounded-[20px] bg-reader-tint px-6 py-8 sm:px-8 sm:py-9">
      <h2 className={EYEBROW}>Çfarë po lexojmë</h2>
      <div className="mt-1 flex-1">
        <LibrariaPickCard
          allHref="/librari/cfare-po-lexojme"
          pick={{
            book,
            coverUrl: coverUrlFor(ctx.supabase, book.cover_path),
            authorName: resolveBookByline(book),
            rating: ctx.ratings.get(book.id) ?? null,
            action: storeCardAction(book, ctx.signedIn, ctx.cartBookIds.has(book.id), ctx.ownedOrOwnBookIds.has(book.id)),
            badge: pick.badge,
            note: pick.note,
            quote: pick.quote,
            quoteFrom: pick.quoteFrom,
          }}
        />
      </div>
    </section>
  );
}

// A shelf. LIBRARIA REDESIGN (12-23, "Version B" as drawn): a red
// eyebrow and a serif title with "Shiko të gjithë →" on the right, then
// one row of cards that slides (ShelfSlider). "Vetëm në Librum" is a
// dark card with four books side by side and no link.
function Shelf({ shelfKey, books, ctx }: { shelfKey: ShelfKey; books: BookWithAuthor[]; ctx: CardContext }) {
  const { title } = SHELVES[shelfKey];
  if (shelfKey === "vetem-ne-librum") {
    return (
      <ShelfSection title={title} boxed>
        <ul aria-label={title} className="mt-7 grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-4">
          {books.slice(0, 4).map((book) => (
            <li key={book.id} className="flex">
              <div className="w-full">
                <Card book={book} ctx={ctx} />
              </div>
            </li>
          ))}
        </ul>
      </ShelfSection>
    );
  }
  return (
    <ShelfSection title={title} link={{ href: `/librari?rafti=${shelfKey}`, label: "Shiko të gjithë" }}>
      <ShelfRow label={title} books={books} ctx={ctx} />
    </ShelfSection>
  );
}

// The dark "Vetëm në Librum" card: the theme's colours turned around
// inside it, so the shared book cards read light on ink.
const DARK_CARD_COLORS = {
  "--color-surface": "#151412",
  "--color-surface-hover": "#262420",
  "--color-foreground": "#faf8f3",
  "--color-muted": "#a8a296",
  "--color-muted-foreground": "#a8a296",
  "--color-border": "#3a3833",
  "--color-primary": "#faf8f3",
  "--color-primary-hover": "#f1ece2",
  "--color-primary-foreground": "#151412",
} as React.CSSProperties;

function LibrariaHeading() {
  return (
    <h1 className="font-serif text-[2.75rem] leading-none font-normal tracking-[-0.02em] text-foreground sm:text-[3.75rem]">
      Libraria<span aria-hidden="true" className="text-accent">.</span>
    </h1>
  );
}

const SHELF_EYEBROWS: Record<string, string> = {
  "Vetëm në Librum": "Ekskluzive",
  "Libra jo-artistikë": "Mendo, mëso, kupto",
};

function ArrowLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="focus-ring shrink-0 rounded-sm text-[0.8125rem] font-semibold text-foreground underline underline-offset-4 hover:decoration-2"
    >
      {label} →
    </Link>
  );
}

function ShelfSection({
  title,
  first = false,
  boxed = false,
  hiddenTitle = false,
  link,
  children,
}: {
  title: string;
  first?: boolean;
  boxed?: boolean;
  hiddenTitle?: boolean;
  link?: { href: string; label: string };
  children: React.ReactNode;
}) {
  const eyebrow = SHELF_EYEBROWS[title];
  // The boxed shelf sits in the row with the pick, which sets its margin.
  return (
    <section
      style={boxed ? DARK_CARD_COLORS : undefined}
      className={boxed ? "min-w-0 rounded-[20px] bg-surface px-6 py-9 sm:px-10 sm:py-11" : first ? "mt-10 sm:mt-14" : "mt-16 sm:mt-24"}
    >
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          {eyebrow && !hiddenTitle && <p className={`${EYEBROW} ${boxed ? "text-[#e9a493]!" : ""}`}>{eyebrow}</p>}
          <h2 className={hiddenTitle ? "sr-only" : SECTION_HEADING}>{title}</h2>
        </div>
        {link && <ArrowLink {...link} />}
      </div>
      {children}
    </section>
  );
}

// LIBRARIA REDESIGN: a fixed-width card, so the row's last card is cut
// at the edge and the row reads as one that slides.
const LIBRARIA_SHELF_ITEM = "flex w-[42%] shrink-0 snap-start sm:w-[11.25rem]";

function ShelfRow({
  label,
  books,
  ctx,
}: {
  label: string;
  books: BookWithAuthor[] | null | undefined;
  ctx: CardContext;
}) {
  if (!books || books.length === 0) {
    return (
      <p className="mt-6 mb-2 text-[0.9375rem] text-muted-foreground">
        {books ? "Ende nuk ka libra në këtë kategori." : "Librat nuk u hapën dot tani. Provoni përsëri pas pak."}
      </p>
    );
  }
  return (
    <ShelfSlider label={label}>
      {books.slice(0, SHELF_ROW_BOOKS).map((book) => (
        <li key={book.id} className={LIBRARIA_SHELF_ITEM}>
          <div className="w-full">
            <Card book={book} ctx={ctx} />
          </div>
        </li>
      ))}
    </ShelfSlider>
  );
}

function Card({ book, ctx }: { book: BookWithAuthor; ctx: CardContext }) {
  return (
    <StoreBookCard
      book={book}
      coverUrl={coverUrlFor(ctx.supabase, book.cover_path)}
      authorName={resolveBookByline(book)}
      rating={ctx.ratings.get(book.id) ?? null}
      action={storeCardAction(book, ctx.signedIn, ctx.cartBookIds.has(book.id), ctx.ownedOrOwnBookIds.has(book.id))}
      roundAdd
    />
  );
}

// After the category buttons (CategoryShelfTabs): "Më shumë kategori",
// a box with every category as plain text (Renato 18:25Z). A tap on a
// category there still opens its results (sl-6 a). The box closes on
// its ✕, a tap outside, Escape or a tap on a category. On phones the
// buttons stay one row that scrolls sideways and the box opens over
// the page.
function MoreCategories() {
  return (
    <DismissableDetails className="group" closeOnLinkClick phoneSheet>
      <summary
        className="focus-ring -mb-px inline-flex min-h-11 cursor-pointer list-none items-center gap-1 border-b-2 border-transparent text-[0.9375rem] whitespace-nowrap text-muted hover:text-foreground [&::-webkit-details-marker]:hidden"
      >
        Më shumë <span aria-hidden="true" className="text-[0.625rem]">▾</span>
      </summary>
      <div
        role="group"
        aria-label="Të gjitha kategoritë"
        className="fixed inset-x-4 top-28 z-40 max-h-[75vh] overflow-y-auto rounded-[10px] border border-border bg-surface p-5 shadow-[0_18px_40px_rgba(0,0,0,0.18)] sm:absolute sm:inset-x-auto sm:top-[calc(100%+0.5rem)] sm:right-0 sm:w-[36rem] sm:max-h-none sm:p-6"
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="font-serif text-lg text-foreground">Të gjitha kategoritë</p>
          <DetailsCloseButton label="Mbyll kategoritë" />
        </div>
        <ul className="grid grid-cols-2 gap-x-4 sm:grid-cols-3">
          {GENRES.map((g) => (
            <li key={g}>
              <Link
                href={buildBookstoreHref({}, { genre: g })}
                className="focus-ring flex min-h-11 items-center rounded-sm px-1 text-[0.9375rem] text-foreground underline decoration-transparent underline-offset-2 hover:decoration-current"
              >
                {g}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </DismissableDetails>
  );
}

// The results view: the category (or the words) as the title, the
// count, one chip per part that removes it, then the matching books.
function ResultsView({
  words,
  genre,
  shelfTitle,
  books,
  error,
  totalMatched,
  ctx,
}: {
  words: string | undefined;
  genre: string | undefined;
  shelfTitle?: string;
  books: BookWithAuthor[];
  error: boolean;
  totalMatched: number;
  ctx: CardContext;
}) {
  const title = shelfTitle ?? genre ?? `“${words}”`;
  const chips: { label: string; href: string }[] = [];
  // A shelf's list: one chip back to Libraria, like a category's.
  if (shelfTitle) chips.push({ label: shelfTitle, href: "/librari" });
  if (genre) chips.push({ label: genre, href: buildBookstoreHref({}, { q: words }) });
  if (words) chips.push({ label: `“${words}”`, href: buildBookstoreHref({}, { genre }) });

  return (
    <>
      <div className="flex items-end justify-between gap-6 border-b border-border pb-4">
        <h1 className="min-w-0 font-serif text-[2.25rem] leading-tight font-normal break-words text-primary sm:text-[2.75rem]">
          {title}
        </h1>
        {!error && (
          <p className="shrink-0 text-base whitespace-nowrap text-muted" aria-live="polite">
            {countLineFor(totalMatched)}
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {chips.map((c) => (
          <Link
            key={c.label}
            href={c.href}
            aria-label={`Hiq ${c.label}`}
            className="focus-ring group -my-1 inline-flex min-h-11 max-w-full min-w-0 items-center rounded-full"
          >
            <span className="inline-flex min-h-9 max-w-full min-w-0 items-center gap-1.5 rounded-control bg-primary/10 px-3 text-sm font-semibold text-primary group-hover:bg-primary/15">
              <span className="min-w-0 truncate">{c.label}</span>
              <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3 shrink-0">
                <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </span>
          </Link>
        ))}
      </div>

      {error ? (
        <EmptyState
          className="mt-10"
          title="Libraria nuk u hap dot tani."
          description="Ju lutemi provoni përsëri pas pak."
        />
      ) : books.length === 0 ? (
        <EmptyState
          className="mt-10"
          title="Asnjë libër nuk përputhet me kërkimin tuaj."
          description="Provoni një fjalë tjetër ose një kategori tjetër."
          action={
            <Link href="/librari" className={buttonClasses("outline", "sm")}>
              Kthehu te Libraria
            </Link>
          }
        />
      ) : (
        <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6 md:grid-cols-4 lg:grid-cols-5">
          {books.map((book) => (
            <li key={book.id}>
              <Card book={book} ctx={ctx} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// The results' count: every match when it fits, else the visible cap.
function countLineFor(totalMatched: number): string {
  return totalMatched <= SEARCH_RESULT_LIMIT
    ? `${totalMatched} ${totalMatched === 1 ? "libër" : "libra"}`
    : `Po shfaqen ${SEARCH_RESULT_LIMIT} librat e parë`;
}

// LIBRARIA REDESIGN (12-23, "Version B" as drawn): a red card with the
// two ways in -- a reader account, or publishing as an author.
function ReadingInvite() {
  return (
    <section className="mt-16 flex flex-col items-center rounded-[20px] bg-accent px-6 py-14 text-center text-accent-foreground sm:mt-24 sm:px-16 sm:py-16">
      <h2 className="font-serif text-[2.25rem] leading-tight font-normal sm:text-[3.25rem]">Bota e leximit ju pret</h2>
      <p className="mt-4 max-w-[30rem] text-[0.9375rem] leading-relaxed text-accent-foreground/90">
        Krijoni një llogari falas dhe lexoni kudo – në telefon, tablet ose kompjuter.
      </p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <Link
          href="/signup"
          className="focus-ring inline-flex min-h-12 items-center justify-center rounded-full bg-surface px-7 text-[0.9375rem] font-semibold text-accent transition-colors hover:bg-background"
        >
          Krijo llogari
        </Link>
        <Link
          href="/si-funksionon"
          className="focus-ring inline-flex min-h-12 items-center justify-center rounded-full border border-accent-foreground px-7 text-[0.9375rem] text-accent-foreground transition-colors hover:bg-accent-foreground/10"
        >
          Jeni autor?
        </Link>
      </div>
    </section>
  );
}

// REDESIGN STEP 3, LIBRARIA REDESIGN (12-23): each bundle is a wide card
// -- up to three covers side by side, overlapping, then the title, "<pen
// name> · N libra", the price and a "Shiko paketën" pill.
const BUNDLE_COVER_LIMIT = 3;

function BundlesSection({
  bundles,
  supabase,
}: {
  bundles: BundleWithAuthor[];
  supabase: SupabaseClient;
}) {
  return (
    <section className="mt-16 sm:mt-24">
      <h2 className={SECTION_HEADING}>Paketat</h2>
      <p className="mt-1.5 text-sm text-muted">Disa libra në një koleksion.</p>
      <ul className="mt-7 grid gap-5 md:grid-cols-2">
        {bundles.map((bundle) => {
          const members = bundle.bundle_books ?? [];
          const covers = members.map((m) => m.books?.cover_path ?? null).slice(0, BUNDLE_COVER_LIMIT);
          const authorName = bundle.pen?.name ?? null;
          const countLabel = `${members.length} ${members.length === 1 ? "libër" : "libra"}`;
          return (
            <li key={bundle.id}>
              <Link
                href={`/paketa/${bundle.id}`}
                className="focus-ring group flex h-full items-center gap-6 rounded-[16px] border border-border bg-surface p-6 transition-colors hover:bg-surface-hover sm:gap-8 sm:p-8"
              >
                <div aria-hidden="true" className="flex shrink-0">
                  {(covers.length > 0 ? covers : [null]).map((path, i) => {
                    const src = coverUrlFor(supabase, path);
                    const position = `aspect-[5/8] w-12 sm:w-[4.375rem] rounded-[2px] ${
                      i > 0 ? "-ml-6 sm:-ml-8 shadow-[-6px_0_14px_rgba(0,0,0,0.2)]" : ""
                    }`;
                    return src ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={i} src={src} alt="" loading="lazy" decoding="async" className={`${position} object-cover`} />
                    ) : (
                      <div key={i} className={`${position} bg-border`} />
                    );
                  })}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="font-serif text-[1.375rem] leading-snug group-hover:underline">{bundle.title}</span>
                  <span className="flex flex-wrap items-center gap-x-2 text-[0.8125rem] text-muted">
                    <span>{authorName ? `${authorName} · ${countLabel}` : countLabel}</span>
                    {/* BD15 P8 (F1 Q1 b): 18+ when any published book in it is. */}
                    {bundleIsAdult(members) && <AdultTag />}
                  </span>
                  <span className="mt-2 flex flex-wrap items-center justify-between gap-3">
                    <span className={`font-bold ${bundle.price_all === 0 ? "text-[#2f6b4f]" : "text-primary"}`}>
                      {formatCatalogPriceLabel(bundle.price_all)}
                    </span>
                    <span className="inline-flex min-h-9 items-center rounded-full bg-primary px-4 text-[0.8125rem] font-semibold text-primary-foreground">
                      Shiko paketën
                    </span>
                  </span>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
