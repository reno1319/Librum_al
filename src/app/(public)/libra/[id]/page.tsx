import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cache, Fragment } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  buyBook,
  getFreeBook,
  submitReview,
  addToWishlist,
  removeFromWishlist,
} from "./actions";
import { followPenName, unfollowPenName } from "../../autore/[id]/actions";
import { notifyMeWhenOut, removePreorderNotice } from "./preorder-actions";
import {
  LISTED_BOOK_STATUSES,
  NOTIFY_HELP,
  NOTIFY_ME_LABEL,
  NOTIFY_ON_NOTICE,
  NOTIFY_REMOVE_LABEL,
  NOTIFY_SIGN_IN_LABEL,
  NOTIFY_STATUS_MESSAGES,
  PREORDER_PRICE_NOTE,
  isPreorder,
  preorderReleaseLabel,
  readNotifyStatus,
  tiranaToday,
} from "@/lib/preorder-reader";
import { buildBookstoreHref } from "@/lib/bookstore";
import { StarRating } from "@/components/star-rating";
import { RatingPopover } from "@/components/rating-popover";
import { ReviewHistogram } from "@/components/review-histogram";
import { ReviewListItem } from "@/components/review-list-item";
import {
  BOOK_PAGE_REVIEW_COUNT,
  HOW_REVIEWS_WORK_LINES,
  REVIEW_OWNERS_ONLY_NOTE,
  reviewCountLabel,
  reviewFormStartsOpen,
  reviewsPageHref,
  summarizeReviews,
} from "@/lib/review-summary";
import { BookPageShelf } from "@/components/book-page-shelf";
import {
  ADD_BOTH_LABEL,
  ALSO_BOUGHT_CHIP,
  ALSO_BOUGHT_HEADING,
  BOUGHT_TOGETHER_HEADING,
  THIS_BOOK_LABEL,
  inIdOrder,
  pickTogetherBook,
  readBooksBoughtTogether,
  showAddBoth,
  togetherTotalLabel,
} from "@/lib/bought-together";
import { BookPageCard } from "@/components/book-page-card";
import { BookTabs } from "@/components/book-tabs";
import { openingBookTab, type BookTabKey } from "@/lib/book-tabs";
import { descriptionPlainText } from "@/lib/book-description";
import { AdultTag } from "@/components/adult-tag";
import { isNewOnLibrum, sameBookIds, SHELF_ROW_LIMIT } from "@/lib/book-page-shelf";
import { fetchRatings } from "@/lib/libraria-picks-read";
import {
  PICK_BADGE_TEXT,
  RANK_DETAIL_LABEL,
  rankNumberText,
  rankParts,
  readBookSalesRanks,
  readIsLibrumPick,
  topRankBadge,
} from "@/lib/book-rank";
import { bundleMembersAtTodayPrice, formatBundleSavingsAll, resolveBundleSavingsAll } from "@/lib/bundle-catalog";
import { BookSampleReader } from "@/components/book-sample-reader";
import { latestApprovedReview, readReviewSnapshots } from "@/lib/book-reviews";
import { initialReviewStars, parseRateStars } from "@/lib/rate-prompt";
import { CONTRIBUTOR_ROLE_VERB } from "@/lib/contributor-roles";
import { getLanguageLabel } from "@/lib/languages";
import { BOOK_TYPE_LABEL, bookTypeOf } from "@/lib/book-types";
import { PAGE_ESTIMATE_LABEL, pageEstimateText } from "@/lib/page-estimate";
import { READING_TIME_LABEL, readingTimeText } from "@/lib/reading-time";
import { formatDateOnly, formatTimestampAsDate } from "@/lib/book-detail-dates";
import { formatTransactionAmount, provenanceFromStoredCurrency } from "@/lib/transaction-money";
import { formatCatalogPriceLabel } from "@/lib/catalog-price";
import { resolveActiveCheckoutProvider } from "@/lib/checkout-regime";
import { canStartPaidCheckout } from "@/lib/paid-readiness";
import {
  resolveBookPurchaseState,
  resolveShowSample,
  resolveCheckoutSecurityNote,
  type BookPurchaseState,
} from "@/lib/book-purchase";
import { orderSeriesBooks, resolveSeriesNeighbors } from "@/lib/series-order";
import { getAuthorInitials } from "@/lib/author-initials";
import {
  resolveBookByline,
  resolveBookPenName,
  resolveOriginalAuthor,
  ORIGINAL_TITLE_LABEL,
  resolveTranslatorLine,
} from "@/lib/book-byline";
import { PD_PREPARED_BY, readPdEditionRedirect, showsPreparedBy } from "@/lib/pd-editions";
import { readRightsBasisForPages } from "@/lib/librum-download-rights";
import {
  authorPagePath,
  penNameLinkKind,
  penNameLinkLabel,
  readPenNameLinks,
  type PenNameRef,
  type PublicPenName,
} from "@/lib/pen-names";
import { buttonClasses } from "@/components/ui/button";
import { resolveMaintenanceMode } from "@/lib/maintenance-mode";
import { MaintenanceNotice } from "@/components/maintenance-notice";
import type { PublicBook, PublicBundle, PublicReview, PublicSeries, Contributor } from "@/lib/types";
import { CoverPlaceholder } from "@/components/cover-placeholder";
import { classicAuthorPath, formatClassicYears, loadClassicAuthorsByWork } from "@/lib/classic-authors";
import { buyerDownloadNote, readMyDownloadStates, SHARING_REMINDER, DOWNLOAD_CANCEL_WARNING } from "@/lib/book-downloads";
import { bookShareTarget } from "@/lib/contact";
import { ShareButtons } from "@/components/share-buttons";
import { bookPagePath, buildBookBreadcrumbJsonLd, buildBookJsonLd, canonicalMetadata, serializeJsonLd, siteOriginOrNull, NOT_FOUND_METADATA, shareCardImages } from "@/lib/seo";
import { pageErrorMessage } from "@/lib/page-messages";
import { editorPath } from "@/lib/book-editor-copy";
import {
  ADULT_DETAIL_LABEL,
  ADULT_DETAIL_VALUE,
  EDITION_LABEL,
  READING_AGE_LABEL,
  bookCategories,
  bundleIsAdult,
  categoriesLabel,
  descriptionSnippet,
  editionValue,
  isYoungReaderBook,
  readingAgeValue,
} from "@/lib/book-reader-details";
import { BookDescriptionView } from "@/components/book-description-view";
import { CoverZoom, ExpandableText, ShareIconButton, TileStrip } from "@/components/book-page-extras";
import { CoverFlightLanding } from "@/components/cover-flight";
import { StickyBuyBar } from "@/components/sticky-buy-bar";
import { SalePriceBox, SalePriceCompact } from "@/components/sale-price";
import { liveSale, priceTodayAll } from "@/lib/book-sale";
import {
  discountLinkPath,
  discountLinkSaleLine,
  discountLinkSignedOutLine,
  parseDiscountLinkCode,
} from "@/lib/discount-link";
import { ADD_TO_CART_LABEL, CARD_PAYMENT_SOON_LINE, GIFT_LABEL, IN_CART_LABEL } from "@/lib/cart";
import { addBothToCart, addToCart } from "../../shporta/actions";
import {
  IconBuilding,
  IconCalendar,
  IconClock,
  IconDevice,
  IconFacebook,
  IconGlobe,
  IconHeart,
  IconInstagram,
  IconPage,
  IconPerson,
} from "@/components/icons";
import {
  REVIEW_BODY_MAX,
  REVIEW_TITLE_MAX,
  REVIEW_EDIT_WARNING,
  REVIEW_NAME_HELP,
  REVIEW_NAME_MAX,
  REVIEW_RULES_NOTE,
  ownReviewNotice,
  savedReviewNotice,
  type OwnReview,
} from "@/lib/reader-reviews";

// LIBRUM 2.0 UI-5: this page is the reader DECISION + PURCHASE surface
// -- Bookstore (UI-4) owns discovery/browsing, this page owns "should I
// buy this book." Every server action bound into a form here is
// unchanged since UI-5 -- see actions.ts/checkout-logic.ts, neither of
// which any pass touching this file has ever modified.
//
// LIBRUM 2.0 PERF-1: query CONCURRENCY was revisited in this pass (see
// getBookForDetail's own comment, and the two Promise.all groupings
// below) -- purely a scheduling change. No query's actual filter
// conditions, no visibility rule, and no business/purchase logic
// changed; every query still runs, still returns the same rows it
// always did, just not all of them one-at-a-time anymore.

// The book's own author/profile join needs `bio` (for the "About the
// Author" section) and, since PRODUCT-1, `avatar_path` (for that same
// section's avatar thumbnail) on top of the `display_name`/
// `public_author_name` pair every other book-with-author query on this
// page already selects -- kept as its own type, distinct from
// BookWithAuthor below, so the shelf queries (which only ever need the
// name pair) aren't forced to also carry fields they never fetch.
// Extending this one existing joined select (rather than adding a
// second, sequential profile query) is exactly what PERF-1's own
// concurrency work calls for reusing.
//
// LIBRUM 2.0 AUTHOR-1B: every render site below resolves author
// attribution through resolvePublicAuthorName(), never a raw
// display_name read, so a pseudonymous author's private account name
// never leaks here.
//
// LIBRUM 2.0 AUTHOR-1C: all four profiles joins on this page (this one,
// the reviews join, and the moreByAuthor/youMightLike joins further
// below) now read the safe public_author_profiles VIEW (migration 045),
// aliased back to `profiles` in every select string so property access
// (`book.profiles`, `review.profiles`) needs no further changes. That
// view physically has no display_name column, so every one of these
// types drops "display_name" from its Pick<Profile, ...>. This
// includes ReviewWithReader, previously left deliberately untouched by
// AUTHOR-1B (a reviewer's own account identity was treated as a
// separate concept from author attribution) -- AUTHOR-1C's database-level
// fix necessarily changes that: display_name is now a private column no
// ordinary reader/anon query can read for ANYONE else's row, author or
// reviewer alike, so this join can no longer request it at all without
// breaking the whole page with a hard permission error. See the reviews
// render site further below for the resulting fallback behavior.
//
// PEN-NAMES-1 (migration 20261019184512): the book's own byline, "About
// the author" and "More by" now come from the BOOK'S PEN NAME (3a),
// embedded from the public_pen_names view as `pen` (no account
// columns); the shelves embed it too. Only the reviews join still reads
// public_author_profiles (out of scope here; PR B).
//
// PEN-NAMES-2: every public read on this page goes through the views
// (public_books, public_series, public_reviews), whose types carry no
// account column, so nothing here can render or serialise an account id.
// The author check is an own-row query on the base table.
type BookWithAuthorBio = PublicBook & {
  pen: PublicPenName | null;
};
type BookWithAuthor = PublicBook & {
  pen: PenNameRef | null;
};
// Amazon page P2 (item 9): a bundle that holds this book, with its books.
type BookPageBundle = Pick<PublicBundle, "id" | "title" | "price_all"> & {
  bundle_books:
    | { books: Pick<PublicBook, "id" | "title" | "cover_path" | "price_all" | "sale_price_all" | "sale_ends_on" | "status" | "is_adult"> | null }[]
    | null;
};
// LIBRUM 2.0 PRODUCT-3: `created_at` added to what this already-existing
// query selects (no new query, no new PERF-1 batch member) so
// orderSeriesBooks() -- shared with the public Series page -- has the
// same deterministic tie-break data here that it has there. The `.order()`
// call below stays as a DB-level head start; orderSeriesBooks() is the
// actual authoritative order both surfaces agree on.
type SeriesEntry = Pick<PublicBook, "id" | "title" | "series_position" | "created_at">;
// The caller's own review, read from the base table (own-row policy).
// BD13: with its status and, when rejected, the reason and staff note.
type MyReview = OwnReview;

// ALL-CUTOVER APP-A: reads the maintenance env var on every request, so
// this route must never be statically cached -- see V3 §3.
export const dynamic = "force-dynamic";

const METADATA_DESCRIPTION_MAX = 160;

function truncateForMetadata(text: string, max: number) {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

// LIBRUM 2.0 PERF-1: generateMetadata() and the page component below are
// separate invocations Next.js calls for the same request -- neither
// automatically sees the other's already-fetched data. Before this pass
// each ran its own independent `books` fetch (metadata's narrower,
// title/description/status/cover_path only; the page's wider `*,
// profiles(display_name,bio)`), meaning every single Book Detail view
// paid for the book row twice. `cache()` (React's own per-request
// memoization, NOT a persistent/cross-request cache -- it's cleared once
// this request finishes) makes both callers share the one, wider fetch:
// whichever runs first (generateMetadata, per Next's own render order)
// populates it, the page component's own call just reuses the resolved
// value. Each caller still applies its OWN visibility rule against the
// shared row -- metadata's own "published only" gate and the page's own
// "author OR owner OR published" gate are both untouched below, so this
// changes nothing about what either caller does with the data, only how
// many times the row is fetched. No user-specific data (ownership,
// wishlist, auth) is ever part of this cached call -- those stay
// separate, uncached, per-request queries exactly as before.
const getBookForDetail = cache(async (id: string) => {
  const supabase = await createClient();
  const { data: book } = await supabase
    .from("public_books")
    .select("*, pen:public_pen_names(id, name, bio, avatar_path, links)")
    .eq("id", id)
    .single<BookWithAuthorBio>();
  return book;
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  // ALL-CUTOVER APP-A: no book-specific metadata (and no Supabase call
  // via getBookForDetail) while maintenance is active -- the same {}
  // fallback this function already uses for a draft/unpublished/
  // nonexistent book, letting the root layout's generic metadata apply.
  if (resolveMaintenanceMode(process.env.ALL_CUTOVER_MAINTENANCE_MODE)) {
    return {};
  }

  const { id } = await params;
  const book = await getBookForDetail(id);

  // Draft/unpublished/nonexistent books never get book-specific public
  // metadata. An author can still view their own draft's page body, but
  // metadata lives in <head> and can be read by crawlers/link-preview
  // bots regardless of who's logged in -- it must never present a
  // private draft's title/description/cover as public marketing copy.
  // Falling back to the root layout's generic site metadata instead.
  //
  // PREVIEW-1 (A5, Renato 7a): plus noindex. Only the author (their
  // "Preview my book" page) and earlier buyers can open an unpublished
  // book's page, so a crawler never sees it anyway; this is extra safety.
  // BD16 P4 (D1): a pre-order is a public book page too.
  // S2 (pb1 a): no book at all = the page answers notFound() (or sends
  // to a picked edition); keep its tab title. A draft its author can
  // still open keeps the site title.
  if (!book) {
    return { ...NOT_FOUND_METADATA, robots: { index: false, follow: false } };
  }
  if (book.status !== "published" && !isPreorder(book)) {
    return { robots: { index: false, follow: false } };
  }

  // LIBRUM 2.0 SEO-1: `title` is the bare book title, deliberately NOT
  // suffixed here -- the root layout's "%s | Librum" title template
  // appends that automatically, so a manual suffix here would render as
  // "<title> | Librum | Librum". Open Graph's own title is a separate
  // field the template never touches, so it keeps its existing
  // "<title> — Librum" form unchanged (no Open Graph format change).
  const title = book.title;
  const ogTitle = `${book.title} — Librum`;
  // BD15 P8: the plain text of the rich description, never its marks.
  const plainDescription = descriptionSnippet(book.description);
  const description = plainDescription
    ? truncateForMetadata(plainDescription, METADATA_DESCRIPTION_MAX)
    : undefined;
  // Local URL construction only -- getPublicUrl() makes no network call,
  // so creating a client here purely for this doesn't reintroduce a
  // second `books` fetch.
  const supabase = await createClient();
  const coverUrl = book.cover_path
    ? supabase.storage.from("covers").getPublicUrl(book.cover_path).data.publicUrl
    : null;
  return {
    title,
    description,
    ...canonicalMetadata(bookPagePath(book.id)),
    openGraph: {
      title: ogTitle,
      description,
      type: "book",
      // S1 (pb2 a): no cover = the site-wide share card.
      ...(coverUrl ? { images: [{ url: coverUrl }] } : shareCardImages()),
    },
    twitter: {
      card: "summary_large_image",
    },
  };
}

// STALE-CHECKOUT-1: the only shape a checkout_conflict query parameter
// is ever allowed to have. It selects a row; it never carries data.
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The frozen quote as get_book_checkout_quote returns it. price and
// currency come from the database row, never from the URL.
type HeldQuote = {
  intent_id: string;
  price_cents_at_checkout: number;
  currency: string;
  discount_code_id: string | null;
  expires_at: string;
  provider_window_ends_at: string | null;
  quote_state: string;
};

export default async function BookDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    purchase?: string;
    free?: string;
    review?: string;
    report?: string;
    error?: string;
    // STALE-CHECKOUT-1: an INTENT ID, never an amount. The frozen
    // economics shown to the reader are read back from the database
    // under that id; nothing about the money this page displays or that
    // a resume submits can be steered from the query string.
    checkout_conflict?: string;
    checkout_expired?: string;
    // QA-FIX-2: set by POK's failRedirectUrl (src/lib/pok-checkout.ts)
    // when the reader cancels or the payment fails on POK's page.
    canceled?: string;
    // BD16 P4: the "Më njofto" result (on / off / error), words only.
    notify?: string;
    // K8 rate prompt: the stars chosen in the reader (1..5, words only).
    yje?: string;
    // X4: a discount code shared as a link (fills the code box only;
    // still checked at Buy).
    kodi?: string | string[];
  }>;
}) {
  // ALL-CUTOVER APP-A: schema-sensitive public book detail page (V3 §3)
  // -- checked as the first statement, before any Supabase call.
  if (resolveMaintenanceMode(process.env.ALL_CUTOVER_MAINTENANCE_MODE)) {
    return <MaintenanceNotice />;
  }

  const { id } = await params;
  const {
    purchase,
    free: freeStatus,
    review: reviewStatus,
    report: reportStatus,
    error: rawError,
    checkout_conflict: checkoutConflict,
    checkout_expired: checkoutExpired,
    canceled,
    notify: rawNotify,
    yje: rawRateStars,
    kodi: rawLinkCode,
  } = await searchParams;
  const linkCode = parseDiscountLinkCode(rawLinkCode);
  const rateStars = parseRateStars(rawRateStars);
  const error = pageErrorMessage(rawError);

  const supabase = await createClient();

  // LIBRUM 2.0 PERF-1: getUser() and the book fetch are INDEPENDENT of
  // each other in this codebase -- the book select below doesn't filter
  // on `user` at all (RLS enforces visibility server-side from the
  // request's own cookies, already attached to `supabase` regardless of
  // whether getUser() has resolved yet), and getUser() doesn't need
  // anything from `book`. Previously sequential; now dispatched together.
  // `getBookForDetail` is the same React.cache()-memoized fetch
  // generateMetadata() already ran for this request -- see its own
  // comment above for why sharing it is safe here.
  const [
    {
      data: { user },
    },
    book,
  ] = await Promise.all([supabase.auth.getUser(), getBookForDetail(id)]);

  // BD15 P7 (Q2 a): a public-domain edition Librum replaced with another
  // sends readers to the picked one (only when the page would otherwise
  // be "not found": its author and earlier readers still see it).
  const notFoundOrPickedEdition = async (): Promise<never> => {
    const picked = await readPdEditionRedirect(supabase, id);
    if (picked) redirect(`/libra/${picked}`);
    notFound();
  };

  if (!book) {
    return notFoundOrPickedEdition();
  }

  // PEN-NAMES-2: an own-row query, so the page never needs the book's
  // author_id (public_books has none). Works before and after the
  // contract: the base table only ever returns the caller's own row here.
  let isAuthor = false;
  if (user) {
    const { data: ownRow } = await supabase
      .from("books")
      .select("id")
      .eq("id", id)
      .eq("author_id", user.id)
      .maybeSingle();
    isAuthor = !!ownRow;
  }

  // LAUNCH-1 P1-7A: routed through user_owns_book() (also excludes a
  // purchase whose payment intent has a dispute at status 'lost', see
  // migration 035) rather than a raw purchases select -- public.
  // payment_disputes is fully closed to this request-scoped client, and
  // this SECURITY DEFINER RPC already encapsulates the complete,
  // correct ownership predicate (the same one the download route and
  // submitReview now also use). This is a display/UX check, not a
  // security boundary -- the download route independently re-verifies.
  //
  // LIBRUM 2.0 PERF-1: kept sequential and ahead of the visibility gate,
  // unchanged -- `wishlisted` is only meaningful (and only queried) once
  // `owned` is known (DEPENDENT), and the gate right below needs `owned`
  // itself. Neither depends on any of the presentation data fetched
  // further down, so this short chain doesn't block the parallel batch
  // from starting as soon as it's done.
  let owned = false;
  let wishlisted = false;
  // CART (item 32): whether this book is already in the reader's cart as
  // their own copy, so the button says "Në shportë" instead of adding it
  // again.
  let inCart = false;
  if (user) {
    const { data: ownsBook } = await supabase.rpc("user_owns_book", {
      target_book_id: id,
    });
    owned = !!ownsBook;

    if (!owned) {
      const { data: wishlistRow } = await supabase
        .from("wishlist_items")
        .select("id")
        .eq("book_id", id)
        .eq("reader_id", user.id)
        .maybeSingle();
      wishlisted = !!wishlistRow;
      const { data: cartRow } = await supabase
        .from("cart_items")
        .select("id")
        .eq("book_id", id)
        .eq("reader_id", user.id)
        .is("gift_email", null)
        .maybeSingle();
      inCart = !!cartRow;
    }
  }

  // Belt-and-suspenders on top of RLS: even though RLS should already
  // make an unrelated user's fetch above return no row, this explicit
  // check is what actually decides visibility from the application's
  // point of view, and keeps this page's behavior legible without
  // having to reason about the RLS policy to know what it does.
  // BD16 P4 (D1): a live pre-order is public like a published book.
  const preorder = isPreorder(book);
  if (book.status !== "published" && !preorder && !isAuthor && !owned) {
    return notFoundOrPickedEdition();
  }

  // BD16 P4 ("Më njofto"): the reader's own row (RLS: own rows only).
  // Not for the author, and not for a reader who already owns the book
  // (an earlier buyer of a book that is now pre-ordered again).
  const notifyStatus = preorder ? readNotifyStatus(rawNotify) : null;
  let notifyOn = false;
  if (preorder && user && !isAuthor && !owned) {
    const { data: noticeRow } = await supabase
      .from("preorder_notify_requests")
      .select("book_cancelled_at")
      .eq("book_id", id)
      .eq("user_id", user.id)
      .maybeSingle<{ book_cancelled_at: string | null }>();
    notifyOn = !!noticeRow && noticeRow.book_cancelled_at === null;
  }
  const releaseLabel = preorder ? preorderReleaseLabel(book.release_date, tiranaToday()) : null;

  const coverUrl = book.cover_path
    ? supabase.storage.from("covers").getPublicUrl(book.cover_path).data.publicUrl
    : null;

  // LIBRUM 2.0 PERF-1: everything below is INDEPENDENT -- each query
  // depends only on fields already known from `book` itself (id,
  // author_id, genre, series_id, status), never on `owned`/`wishlisted`
  // or on each other's results. Previously six-plus sequential round
  // trips (reviews, contributors, series row, series entries, more-by-
  // author, you-might-like, plus a synchronously-awaited book_views
  // insert in between); now one batch bounded by the slowest single
  // query. Series entries only need `book.series_id` -- confirmed by
  // reading its own query below, which never references the series
  // row's own fetched data -- so it runs alongside the series row
  // fetch, not after it. `book_views`' insert result is never read, so
  // it joins the batch too instead of blocking ahead of it.
  // Conditional members use `Promise.resolve({ data: null })` (a
  // resolved value, not a query) to keep positions/shapes uniform --
  // never a real query run just to fill a slot.
  // BD3 patch 4 (audit r1, H1; Renato 16:37Z 1a): with an original
  // author, whether the pen name may be named as translator depends on
  // the rights basis, which only the author may read through RLS -- the
  // same service-role read of one column the download route makes.
  // Started here, awaited after the batch below; only for such a book.
  const rightsForBylinePromise = resolveOriginalAuthor(book)
    ? readRightsBasisForPages(createAdminClient(), book.id)
    : null;

  const [
    { data: reviews },
    { data: myReviewRow, error: myReviewError },
    { data: contributors },
    { data: seriesRow },
    { data: seriesEntriesData },
    { data: youMightLikeData },
    { data: followRow },
    { count: penBookCount },
    ,
    classicsByWork,
    { data: moreByAuthorData },
    categoryRows,
    { data: bundleLinks },
    salesRanks,
    isLibrumPick,
    boughtTogetherIds,
  ] = await Promise.all([
    // PEN-NAMES-2 (22a): reviews come from public_reviews -- no reader_id.
    // BD13: approved reviews only; reviewer_name is the chosen review name
    // or null, never a pen name; verified is the badge.
    supabase
      .from("public_reviews")
      .select("id, book_id, rating, body, created_at, reviewer_name, verified, reviewer_is_author, title")
      .eq("book_id", id)
      .order("created_at", { ascending: false })
      .returns<PublicReview[]>(),
    // The caller's own review, for the form's defaults: an own-row read.
    user
      ? supabase
          .from("reviews")
          .select("id, rating, body, title, status, rejection_reason, rejection_note")
          .eq("book_id", id)
          .eq("reader_id", user.id)
          .maybeSingle<MyReview>()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("book_contributors")
      .select("*")
      .eq("book_id", id)
      .order("created_at")
      .returns<Contributor[]>(),
    book.series_id
      ? supabase
          .from("public_series")
          .select("id, title, pen_name_id, created_at")
          .eq("id", book.series_id)
          .maybeSingle<PublicSeries>()
      : Promise.resolve({ data: null }),
    // ALL-WIRING-2: all three of these lists are navigation/discovery --
    // "the rest of this series", "more by this author", "you might
    // like" -- so each excludes a book with no authored ALL price. Such
    // a row is not ALL-ready: it is neither free nor purchasable, so
    // offering it as a next thing to read would be an invitation the
    // storefront cannot honour. Its own detail page stays reachable.
    book.series_id
      ? supabase
          .from("public_books")
          .select("id, title, series_position, created_at")
          .eq("series_id", book.series_id)
          // BD16 P4 (D1): pre-orders are listed with the rest.
          .in("status", LISTED_BOOK_STATUSES)
          .not("price_all", "is", null)
          .order("series_position", { ascending: true, nullsFirst: false })
          .returns<SeriesEntry[]>()
      : Promise.resolve({ data: null }),
    // BD15 P8 (Q2 a): books sharing ANY of this book's categories; on a
    // book for children or teens, never an 18+ book.
    bookCategories(book).length > 0
      ? (() => {
          let sameGenre = supabase
            .from("public_books")
            .select("*, pen:public_pen_names(id, name)")
            .in("status", LISTED_BOOK_STATUSES)
            .not("price_all", "is", null)
            .overlaps("categories", bookCategories(book))
            .neq("id", id);
          if (isYoungReaderBook(book)) sameGenre = sameGenre.eq("is_adult", false);
          // PEN-NAMES-2 (L15): leave out the same pen name only. Leaving
          // out the whole account would let two shelves be compared to
          // tell which pen names share an account. BD15 P7: a
          // public-domain edition without the editor mention shows no pen
          // name, so there is none to leave out.
          return book.pen_name_id ? sameGenre.neq("pen_name_id", book.pen_name_id) : sameGenre;
        })()
          .order("created_at", { ascending: false })
          // Amazon page P2 (item 11): up to three pages of seven.
          .limit(SHELF_ROW_LIMIT)
          .returns<BookWithAuthor[]>()
      : Promise.resolve({ data: null }),
    // REDESIGN STEP 3 (B5): whether this reader already follows the
    // book's pen name (PEN-NAMES-1, 4a), for the Follow button in About
    // the Author -- the same query the pen name's own page runs. Never
    // asked for the author themself or for a visitor who is not signed in.
    user && !isAuthor && book.pen_name_id
      ? supabase
          .from("pen_name_follows")
          .select("pen_name_id")
          .eq("follower_id", user.id)
          .eq("pen_name_id", book.pen_name_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    // P1 (design B): "N libra në Librum" under the author's name -- a
    // count only (no rows) of the very books "More by" may list: this
    // pen name's listed books with an authored ALL price, this one too.
    book.pen_name_id
      ? supabase
          .from("public_books")
          .select("id", { count: "exact", head: true })
          .in("status", LISTED_BOOK_STATUSES)
          .not("price_all", "is", null)
          .eq("pen_name_id", book.pen_name_id)
      : Promise.resolve({ count: null }),
    // A basic view count, not deduplicated unique visitors — a reload
    // or a repeat visit counts again. Only published books, and never
    // the author's own visits (so previewing/editing doesn't inflate
    // it). Admin client because this is a system-recorded event, not
    // something tied to the viewer's own RLS-governed rows. Its result
    // is never read -- it rides along in this batch purely so its
    // latency doesn't sit ahead of the rest.
    book.status === "published" && !isAuthor
      ? createAdminClient().from("book_views").insert({ book_id: id })
      : Promise.resolve(null),
    // K6 (Q1 b): a public-domain edition whose work is linked to a live
    // classic author: the byline links to their page, with the years.
    loadClassicAuthorsByWork(supabase, [book.pd_work_id]),
    // Amazon page P2 (chip 24): "Nga <autori>" -- the other books under
    // this book's pen name (the same rows the old "More by" listed).
    // Not on a book whose byline is an original author: the pen name
    // there is the translator or editor, not the author.
    book.pen_name_id && !resolveOriginalAuthor(book)
      ? supabase
          .from("public_books")
          .select("*, pen:public_pen_names(id, name)")
          .in("status", LISTED_BOOK_STATUSES)
          .not("price_all", "is", null)
          .eq("pen_name_id", book.pen_name_id)
          .neq("id", id)
          .order("created_at", { ascending: false })
          .limit(SHELF_ROW_LIMIT)
          .returns<BookWithAuthor[]>()
      : Promise.resolve({ data: null }),
    // Amazon page P2 (item 11): one chip per category of this book --
    // its listed, priced books (any author; never an 18+ book on a book
    // for children or teens).
    Promise.all(
      bookCategories(book).map(async (category) => {
        let inCategory = supabase
          .from("public_books")
          .select("*, pen:public_pen_names(id, name)")
          .in("status", LISTED_BOOK_STATUSES)
          .not("price_all", "is", null)
          .contains("categories", [category])
          .neq("id", id);
        if (isYoungReaderBook(book)) inCategory = inCategory.eq("is_adult", false);
        const { data } = await inCategory
          .order("created_at", { ascending: false })
          .limit(SHELF_ROW_LIMIT)
          .returns<BookWithAuthor[]>();
        return { category, books: data ?? [] };
      }),
    ),
    // Amazon page P2 (item 9): the bundles this book is in (ids only;
    // the row rules show only rows of published bundles).
    supabase
      .from("bundle_books")
      .select("bundle_id")
      .eq("book_id", id)
      .returns<{ bundle_id: string }[]>(),
    // Amazon page P4 (items 2 + 7): the rank (paid sales of the last 30
    // days; ranks only, server-side admin client) and whether staff ever
    // picked this book in Admin › Libraria.
    readBookSalesRanks(createAdminClient(), id),
    readIsLibrumPick(supabase, id),
    // Amazon page P5 (fb1 a, fb4 a): the other books 3+ readers bought
    // as well (paid copies, any age; book ids only, server-side admin
    // client).
    readBooksBoughtTogether(createAdminClient(), id),
  ]);
  const rankBadge = topRankBadge(salesRanks);
  const rankLine = rankParts(salesRanks);
  const classicAuthor = book.pd_work_id ? (classicsByWork.get(book.pd_work_id) ?? null) : null;

  const allReviews = reviews ?? [];
  const reviewCount = allReviews.length;
  const averageRating =
    reviewCount > 0
      ? allReviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount
      : 0;
  const myReview: MyReview | null = myReviewRow ?? null;
  // Amazon book page P3: the 5 -> 1 rows from the same approved reviews.
  const reviewSummary = summarizeReviews(allReviews.map((r) => r.rating));
  const reviewFormOpen = reviewFormStartsOpen({
    rateStars,
    reviewStatus,
    error,
    ownStatus: myReview?.status ?? null,
  });
  const myReviewNotice = ownReviewNotice(myReview);
  // BD13a: the after-save box (only "unchanged"; see savedReviewNotice).
  const savedNotice = savedReviewNotice(reviewStatus);

  // BD13 (Q2a): the account's public review name, read only for a reader
  // who may review (own-row read). Null = the form asks for one.
  let myReviewName: string | null = null;
  if (owned && user) {
    const { data: ownProfile } = await supabase
      .from("profiles")
      .select("review_name")
      .eq("id", user.id)
      .maybeSingle<{ review_name: string | null }>();
    myReviewName = ownProfile?.review_name ?? null;
  }

  const seriesInfo: PublicSeries | null = seriesRow ?? null;
  // LIBRUM 2.0 PRODUCT-3: orderSeriesBooks() is the same canonical
  // ordering the public Series page uses -- see src/lib/series-order.ts.
  // No extra query: this re-sorts the exact PERF-1 Group B rows already
  // fetched above, it doesn't fetch anything new.
  const seriesEntries: SeriesEntry[] = orderSeriesBooks(seriesEntriesData ?? []);
  // Absent from `seriesEntries` (e.g. the author previewing their own
  // still-unpublished book, which the published-only query above never
  // returns) resolves to no neighbors on either side, not a guess.
  const { previous: previousInSeries, next: nextInSeries } = seriesInfo
    ? resolveSeriesNeighbors(seriesEntries, book.id)
    : { previous: null, next: null };
  const youMightLike: BookWithAuthor[] = youMightLikeData ?? [];
  const moreByAuthor: BookWithAuthor[] = moreByAuthorData ?? [];
  const isFollowingAuthor = !!followRow;

  // Amazon page P2 (item 9): "Edhe në paketë" -- the published bundles
  // with an ALL price that hold this book (the same terms as the author
  // page's bundle list), newest first, at most three.
  const bundleIds = [...new Set((bundleLinks ?? []).map((row) => row.bundle_id))];
  const { data: bundlesData } =
    bundleIds.length > 0
      ? await supabase
          .from("public_bundles")
          .select("id, title, price_all, bundle_books(books:public_books(id, title, cover_path, price_all, sale_price_all, sale_ends_on, status, is_adult))")
          .in("id", bundleIds)
          .eq("status", "published")
          .not("price_all", "is", null)
          .order("created_at", { ascending: false })
          .limit(3)
          .returns<BookPageBundle[]>()
      : { data: null };
  const bundles: BookPageBundle[] = bundlesData ?? [];

  // Amazon page P5: the paired books, read back through public_books with
  // the shelf's own rules (listed, priced; never an 18+ book on a book for
  // children or teens), in pair order.
  const { data: boughtTogetherData } =
    boughtTogetherIds.length > 0
      ? await (() => {
          let paired = supabase
            .from("public_books")
            .select("*, pen:public_pen_names(id, name)")
            .in("id", boughtTogetherIds)
            .in("status", LISTED_BOOK_STATUSES)
            .not("price_all", "is", null);
          if (isYoungReaderBook(book)) paired = paired.eq("is_adult", false);
          return paired.returns<BookWithAuthor[]>();
        })()
      : { data: null };
  const boughtTogether = inIdOrder(boughtTogetherData ?? [], boughtTogetherIds);
  // bp9 b + fb2 b: "Blihen shpesh bashkë" shows the best real pair, else
  // the first same-genre book, always under the same heading.
  const togetherBook = pickTogetherBook(boughtTogether, youMightLike, book.id);

  // Amazon page P2 (item 11): the shelf's chips. "Libra të ngjashëm"
  // first, then "Nga <autori>", then one per category -- a chip whose
  // books are exactly the first chip's is left out, and so is an empty one.
  const shelfRows: { kind: "bought" | "similar" | "author" | "category"; label: string; href: string; books: BookWithAuthor[] }[] = [];
  // fb3 b: "Blerë bashkë me këtë" first, only when real pairs exist.
  if (boughtTogether.length > 0) {
    shelfRows.push({ kind: "bought", label: ALSO_BOUGHT_CHIP, href: `/libra/${book.id}#te-ngjashem`, books: boughtTogether });
  }
  if (youMightLike.length > 0) {
    shelfRows.push({
      kind: "similar",
      label: "Libra të ngjashëm",
      href: book.genre ? buildBookstoreHref({}, { genre: book.genre }) : "/librari",
      books: youMightLike,
    });
  }
  if (moreByAuthor.length > 0 && book.pen) {
    shelfRows.push({
      kind: "author",
      label: `Nga ${book.pen.name}`,
      href: authorPagePath(book.pen.id),
      books: moreByAuthor,
    });
  }
  for (const { category, books } of categoryRows) {
    if (books.length === 0 || sameBookIds(books, youMightLike)) continue;
    shelfRows.push({ kind: "category", label: category, href: buildBookstoreHref({}, { genre: category }), books });
  }
  const shelfBookIds = [...new Set(shelfRows.flatMap((row) => row.books.map((b) => b.id)))];
  const shelfRatings = await fetchRatings(supabase, shelfBookIds);
  const shelfNow = new Date();

  // PAID-CHECKOUT-SURFACE-1: read once, from the one server-only
  // interpretation of PAID_CHECKOUT_MODE buyBook itself uses. Nothing
  // about it reaches the browser except which controls are rendered.
  const paidCheckoutAvailable = canStartPaidCheckout();
  const purchaseState = resolveBookPurchaseState({
    user: user ? { id: user.id } : null,
    isAuthor,
    owned,
    priceAll: book.price_all,
    paidCheckoutAvailable,
  });
  // DOWNLOADS-1 (3a, 4a): read only when the panel shows a buyer's
  // Download EPUB.
  const downloadNote =
    purchaseState === "owned"
      ? buyerDownloadNote((await readMyDownloadStates(supabase)).get(book.id))
      : null;
  const usePok = resolveActiveCheckoutProvider({
    newCheckoutRegime: process.env.NEW_CHECKOUT_REGIME,
    ledgerPaymentProvider: process.env.LEDGER_PAYMENT_PROVIDER,
  }) === "pok";
  // ALL-WIRING-2: the displayed price is a pure function of this book's
  // own `price_all` and nothing else. The environment-variable branch
  // that used to choose the currency here is GONE: which payment
  // provider a deployment has configured was never a fact about what
  // this book costs, and reading `usePok` to pick between a "$" and an
  // "ALL" rendering of the SAME legacy `price_cents` number meant the
  // very same row displayed as two different amounts depending on a
  // deployment setting. `usePok` survives below, where it belongs --
  // describing the checkout, not the price.
  //
  // Three outcomes, never two: "Price unavailable" for a row with no
  // authored ALL price, "Free" for 0, and the lek amount otherwise.
  const formattedPrice = formatCatalogPriceLabel(book.price_all);
  // P7 (item 1): the sale on today, if any (public_books sets the sale
  // columns only while one is on). The box, the phone bar and "Blihen
  // shpesh bashkë" show it; checkout charges it (the database decides).
  const sale = liveSale(book);
  const formattedPriceToday = formatCatalogPriceLabel(priceTodayAll(book));

  // STALE-CHECKOUT-1: the held-quote notice. buyBook redirects here with
  // ?checkout_conflict=<intent id> when the reader has an unresolved
  // paid attempt whose frozen economics no longer match what this page
  // would quote today (a price change, or a promo code they just typed).
  //
  // Everything shown about that quote is read back HERE, server-side,
  // from the exact intent id, through get_book_checkout_quote -- which
  // enforces auth.uid() ownership and the book id inside SECURITY
  // DEFINER, so a foreign or mismatched id returns no rows and this
  // renders nothing at all. The amount is never taken from the query
  // string, and the id is validated as a UUID before it is used, so a
  // crafted link can neither display a false price nor point the resume
  // form at someone else's intent.
  //
  // ALL-WIRING-2 CORRECTION (Codex finding 1): every checkout-resume
  // surface on this page is gated on THIS one named condition, computed
  // once and used at all three sites below.
  //
  // PurchasePanel already refused to render an acquisition control for a
  // book with no authored ALL price -- but the held-quote notice and the
  // lapsed-checkout notice are rendered OUTSIDE that panel, so an
  // authenticated non-owner could open a null-priced book with a valid
  // ?checkout_conflict=<uuid> and still be shown a frozen amount, a
  // resume form and a "Continue that checkout" button. That is an
  // acquisition surface on a book the storefront has declared
  // unavailable, which is exactly what the null-price rule forbids.
  //
  // `paid-unowned` is the ONLY state in which resuming a paid checkout
  // is a coherent offer: an author, an owner, an anonymous visitor, a
  // free book and an unpriced book each have no paid checkout of their
  // own to continue.
  //
  // PAID-CHECKOUT-SURFACE-1: and because resolveBookPurchaseState() only
  // returns `paid-unowned` while paid checkout is OPEN, this same one
  // condition also closes the quote lookup, the resume form and the
  // lapsed-checkout notice whenever canStartPaidCheckout() is false. No
  // second condition is added at any of the three sites.
  const canResumePaidCheckout = purchaseState === "paid-unowned";

  const conflictIntentId =
    typeof checkoutConflict === "string" && UUID_PATTERN.test(checkoutConflict)
      ? checkoutConflict
      : null;
  let heldQuote: HeldQuote | null = null;
  // The gate is on the LOOKUP, not only on the rendering: an unavailable
  // book must not even call get_book_checkout_quote. The rendering is
  // gated again below as defence in depth.
  if (conflictIntentId && user && canResumePaidCheckout) {
    const { data: quoteRows } = await supabase.rpc("get_book_checkout_quote", {
      p_intent_id: conflictIntentId,
      p_book_id: book.id,
    });
    const row = (quoteRows as HeldQuote[] | null)?.[0];
    // Only a still-unresolved attempt gets the resume form. A quote that
    // has since been fulfilled, completed, superseded or expired is
    // stale UI, not an offer -- the reader simply buys again.
    if (row && row.quote_state === "unresolved_conflict") heldQuote = row;
  }

  // See resolveShowSample's own comment (src/lib/book-purchase.ts) for
  // the full rule -- omitted for "owned" (who already have Download
  // EPUB), shown otherwise (PREVIEW-1: the author too), identically regardless of whether
  // this book's manuscript was uploaded directly as an EPUB or
  // converted from DOCX.
  // PREVIEW-READER-1 (Q6 b, replaces BD16 P4 D6): a pre-order's readers
  // get a sample only once a file has been APPROVED (the sample route
  // reads that same file and never the current one). No approved file
  // yet, or a read error: the button stays hidden. Its author still
  // previews their own.
  let preorderSampleReady = false;
  if (preorder && purchaseState !== "author" && resolveShowSample(purchaseState)) {
    const reviews = await readReviewSnapshots(createAdminClient(), [book.id]);
    preorderSampleReady = reviews.ok && !!latestApprovedReview(reviews.byBook.get(book.id) ?? [])?.file_path;
  }
  const showSample =
    resolveShowSample(purchaseState) && (!preorder || purchaseState === "author" || preorderSampleReady);
  // PREVIEW-READER-1: the sample's end page button, by what the price
  // card offers (the author gets none).
  const sampleEndLink =
    purchaseState === "author"
      ? null
      : {
          targetId: "blerja",
          label: preorder
            ? "Më njofto kur të dalë"
            : purchaseState.includes("free")
              ? "Merre falas"
              : purchaseState.includes("paid") && !purchaseState.includes("closed")
                ? "Blej librin"
                : "Kthehu te libri",
        };

  const authorAvatarUrl = book.pen?.avatar_path
    ? supabase.storage.from("avatars").getPublicUrl(book.pen.avatar_path).data.publicUrl
    : null;
  const penNameLinks = readPenNameLinks(book.pen?.links);
  const penNamePath = book.pen ? authorPagePath(book.pen.id) : null;

  // REDESIGN STEP 3 (P2): the existing purchase sentence, as the price
  // card's footnote. Shown in the same purchase states as before.
  const showPurchaseNote =
    !preorder &&
    (purchaseState === "anonymous-paid" ||
    purchaseState === "anonymous-free" ||
    purchaseState === "anonymous-unavailable" ||
    purchaseState === "paid-unowned" ||
    purchaseState === "free-unowned" ||
    purchaseState === "unavailable-unowned");
  // BD16 P4: a pre-order offers no buy or free form to readers (plan §1
  // "No payment"); the author and an earlier buyer keep their panels.
  const showPreorderPanel = preorder && purchaseState !== "author" && purchaseState !== "owned";
  const checkoutSecurityNote = resolveCheckoutSecurityNote({
    priceAll: book.price_all,
    usePok,
    paidCheckoutAvailable,
  });
  // PEN-NAMES-1 (3a): the byline, "About the author" and "More by ..."
  // all name the book's pen name and link to its page.
  const bookByline = resolveBookByline(book);
  // BD3 patch 4 (1a, 4a): a translated or public-domain book's byline is
  // its "Autori origjinal"; "About the author" and "More by" stay on the
  // pen name the book is published under.
  const authorName = resolveBookPenName(book);
  const originalAuthor = resolveOriginalAuthor(book);
  // 1a (16:05Z): "Përktheu:" names the Translator contributors, else the
  // pen name (linked to its page). Those contributors then leave the
  // contributor line below, so nobody is named twice.
  const translatorNames = originalAuthor
    ? (contributors ?? []).filter((c) => c.role === "Translator").map((c) => c.name.trim()).filter(Boolean)
    : [];
  const otherContributors = originalAuthor
    ? (contributors ?? []).filter((c) => c.role !== "Translator")
    : (contributors ?? []);
  // A "public_domain" book names only typed translators (it can be an
  // untranslated original); an unreadable basis never names the pen name.
  const rightsForByline = rightsForBylinePromise ? await rightsForBylinePromise : null;
  const translatorLine = originalAuthor
    ? resolveTranslatorLine(
        translatorNames,
        authorName,
        rightsForByline?.ok ? rightsForByline.basis : null,
        rightsForByline?.ok === true,
      )
    : null;
  const penIsTranslator = translatorLine !== null && translatorNames.length === 0;
  // TRUST PACK (item 5, 6. a): a plain wa.me link, nothing loaded from WhatsApp.
  const shareTarget = bookShareTarget(book, bookByline);
  // P2: schema.org Book data for Google, only on a published book (the
  // author's own preview and an earlier buyer's view of an unpublished
  // book carry none, the same rule as generateMetadata's).
  // BD16 P4: a pre-order too, but never with an offer (it can't be bought).
  const jsonLdOrigin = book.status === "published" || preorder ? siteOriginOrNull() : null;
  const bookJsonLd = jsonLdOrigin
    ? serializeJsonLd(
        buildBookJsonLd(book, {
          origin: jsonLdOrigin,
          coverUrl,
          pen: book.pen,
          paidCheckoutOn: paidCheckoutAvailable && !preorder,
          originalAuthor,
          translators: translatorNames,
          penIsTranslator,
        }),
      )
    : null;
  // B2: the visible breadcrumbs' path as BreadcrumbList data, on the
  // same pages as the Book data above.
  const breadcrumbJsonLd = jsonLdOrigin
    ? serializeJsonLd(buildBookBreadcrumbJsonLd(book, jsonLdOrigin))
    : null;

  // P1 book page (design B): the price box's "Lexoni një pjesë" and the
  // "Shikoni brenda" pill on the cover open the same sample reader, by
  // the same showSample rule as before.
  const sampleReader = (label: string, triggerClassName: string) => (
    <BookSampleReader
      bookId={book.id}
      bookTitle={book.title}
      label={label}
      triggerClassName={triggerClassName}
      coverUrl={coverUrl}
      endLink={sampleEndLink}
    />
  );
  const ownedRead = (
    <BookSampleReader
      bookId={book.id}
      bookTitle={book.title}
      mode="owned"
      label="Lexo librin"
      triggerClassName={PRIMARY_ACTION_CLASSES}
      coverUrl={coverUrl}
      confirmFirst={downloadNote === DOWNLOAD_CANCEL_WARNING}
      // K8 rate prompt (Renato 11-20): an owner (never the author) with no
      // review of this book in any status, and only if that was read.
      ratePrompt={purchaseState === "owned" && !myReviewError && myReview === null}
    />
  );
  // P1 (Renato 11-10): pages and reading time come from the same count.
  const pagesText = pageEstimateText(book.word_count);
  const readingTime = readingTimeText(book.word_count);
  const publishedOnLibrum =
    book.status === "published" && book.published_at ? formatTimestampAsDate(book.published_at) : null;
  // Item 3: "4,6" before the stars.
  const ratingText = averageRating.toFixed(1).replace(".", ",");
  // Item 5: the Mosha tile -- the reading age, or 18+ on an adult book.
  const ageTile = book.is_adult ? "18+" : readingAgeValue(book);
  // Item 29 (bp1 a): the heart on the cover. Where the box used to offer
  // "Ruaje për më vonë" it now lives here; a signed-out visitor goes to
  // log in and back. Never for the author, an owner or a pre-order.
  const heart: "none" | "login" | "add" | "remove" =
    showPreorderPanel || purchaseState === "author" || purchaseState === "owned"
      ? "none"
      : !user
        ? "login"
        : wishlisted
          ? "remove"
          : "add";
  // Item 4: follow the author from under the cover (phones: under the
  // title). Same rule and same actions as "Rreth autorit".
  const followAction =
    !isAuthor && penNamePath && book.pen_name_id
      ? user
        ? (isFollowingAuthor ? unfollowAuthorFromBook : followAuthorFromBook).bind(null, book.pen_name_id, book.id)
        : null
      : undefined;
  const followControl = (className: string, label: string) =>
    followAction === undefined ? null : followAction === null ? (
      <Link href={`/login?next=${penNamePath}`} className={className}>
        {label}
      </Link>
    ) : (
      <form action={followAction}>
        <button type="submit" className={className}>
          {isFollowingAuthor ? "Po e ndjek" : label}
        </button>
      </form>
    );
  const followBox = followControl(FOLLOW_BOX_CLASSES, "Ndiq");
  const followSmall = followControl(FOLLOW_SMALL_CLASSES, "Ndiq autorin");
  // Item 8: seller and refunds, on a paid book still for sale to this
  // reader (not for a free book, an owner or the author).
  const showSellerRows =
    !showPreorderPanel &&
    typeof book.price_all === "number" &&
    book.price_all > 0 &&
    purchaseState !== "owned" &&
    purchaseState !== "author";

  // Patch A (Renato 11-13, 2a/3a): the phone sticky bar repeats the
  // box's main action only (no promo code). Same server actions and the
  // same purchaseState gate as the box: no bar for author, owned,
  // unavailable, checkout-closed, or a pre-order already on "Më njofto".
  const STICKY_BTN = "focus-ring inline-flex min-h-11 items-center justify-center rounded-control bg-accent px-5 text-[0.9375rem] font-semibold text-accent-foreground";
  const stickyAction =
    showPreorderPanel
      ? (!user
          ? <Link href={`/login?next=/libra/${book.id}`} className={STICKY_BTN}>Më njofto</Link>
          : notifyOn ? null
          : <form action={notifyMeWhenOut.bind(null, book.id)}><button type="submit" className={STICKY_BTN}>Më njofto</button></form>)
      : purchaseState === "paid-unowned-checkout-closed"
        ? (inCart
            ? <Link href="/shporta" className={STICKY_BTN}>Në shportë</Link>
            : <form action={addToCart.bind(null, book.id)}><button type="submit" className={STICKY_BTN}>{ADD_TO_CART_LABEL}</button></form>)
      : purchaseState === "anonymous-paid-checkout-closed"
        ? <Link href={`/login?next=/libra/${book.id}`} className={STICKY_BTN}>{ADD_TO_CART_LABEL}</Link>
      : purchaseState === "paid-unowned"
        ? <form action={buyBook.bind(null, book.id)}>
            {/* X4: a code link's code goes with the bar's Buy too (never during a sale). */}
            {linkCode && !sale && <input type="hidden" name="code" value={linkCode} />}
            <button type="submit" className={STICKY_BTN}>Blej librin</button>
          </form>
        : purchaseState === "free-unowned"
          ? <form action={getFreeBook.bind(null, book.id)}><button type="submit" className={STICKY_BTN}>Merre falas</button></form>
          : purchaseState === "anonymous-paid" || purchaseState === "anonymous-free"
            ? <Link href={purchaseState === "anonymous-paid" && linkCode ? `/login?next=${encodeURIComponent(discountLinkPath(book.id, linkCode))}` : `/login?next=/libra/${book.id}`} className={STICKY_BTN}>{purchaseState === "anonymous-free" ? "Merre falas" : "Blej librin"}</Link>
            : null;

  // BOOK TABS (2026-12-11): which tabs this book has, in their order.
  const hasAboutTab = !!book.description || !!(seriesInfo && seriesEntries.length > 1);
  const hasSimilarTab = !!togetherBook || shelfRows.length > 0;
  const bookTabKeys: BookTabKey[] = [
    ...(hasAboutTab ? (["about"] as const) : []),
    "reviews",
    ...(book.pen ? (["author"] as const) : []),
    ...(hasSimilarTab ? (["similar"] as const) : []),
    "details",
  ];
  const plainDescriptionText = book.description ? descriptionPlainText(book.description) : "";

  return (
    // BOOK PAGE (2026-12-11): paper like the rest of the site, the site's
    // serif for titles; the site header and footer are outside this.
    <div
      data-book-page=""
      className="flex flex-1 flex-col bg-background max-md:pb-20 [&_[data-card-genre]]:text-[0.8125rem] [&_[data-card-genre]]:tracking-[0.04em]"
    >
    <main className="flex-1 pb-16">
      {bookJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: bookJsonLd }} />
      )}
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />
      )}
      <div className="page-container pt-4 sm:pt-5">
        {/* PREVIEW-1 (A5, Renato 1a): the author's own unpublished book is
            their "Preview my book" page. Not "only you can see this": a
            reader who bought the book before it was unpublished still can. */}
        {/* BD16 P4: a pre-order is in Librari, so only a draft says this. */}
        {isAuthor && book.status === "draft" && (
          <p
            role="status"
            className="mb-4 rounded-[3px] border-l-4 border-accent bg-accent-tint px-3 py-2 text-sm font-medium text-foreground"
          >
            Parapamje. Ky libër nuk është në Librari.
          </p>
        )}
        {/* REDESIGN STEP 3 (P1): Bookstore › Genre › Title. BK2 (Renato
            11-25, bk2 a): Libraria › Ebook › Genre › Title. "Ebook" is plain
            text: every book is an ebook, so it has no page of its own yet. */}
        <nav aria-label="Rruga e navigimit" className="-my-2 text-[0.875rem] text-muted">
          <ol className="flex flex-wrap items-center gap-x-2">
            <li>
              <Link href="/librari" className={BREADCRUMB_LINK_CLASSES}>
                Libraria
              </Link>
            </li>
            <li aria-hidden="true">›</li>
            <li>Ebook</li>
            {book.genre && (
              <>
                <li aria-hidden="true">›</li>
                <li>
                  <Link
                    href={buildBookstoreHref({}, { genre: book.genre })}
                    className={BREADCRUMB_LINK_CLASSES}
                  >
                    {book.genre}
                  </Link>
                </li>
              </>
            )}
            <li aria-hidden="true">›</li>
            <li aria-current="page" className="min-w-0 truncate">
              {book.title}
            </li>
          </ol>
        </nav>

        {/* P1 (design B): the result of what the reader just did (bought,
            got, followed a notice, reported, a held or lapsed checkout, an
            error) sits above the book, where the page opens after the
            redirect. Same texts and the same conditions as before. */}
        {purchase === "success" && (
          <p className={`${NOTICE_CLASSES} bg-green-50 text-green-700`}>
            {owned ? (
              <>
                Blerja u krye. Faleminderit!{" "}
                <Link href="/library" className="focus-ring rounded-sm font-medium underline">
                  Shkoni te Biblioteka juaj
                </Link>{" "}
                për ta shkarkuar kurdo.
              </>
            ) : (
              "Blerja u krye. Faleminderit! Mund të duhen disa sekonda që libri të shfaqet më poshtë si i juaji."
            )}
          </p>
        )}
        {freeStatus === "success" && (
          <p className={`${NOTICE_CLASSES} bg-green-50 text-green-700`}>
            {owned ? (
              <>
                U shtua në Bibliotekën tuaj!{" "}
                <Link href="/library" className="focus-ring rounded-sm font-medium underline">
                  Shkoni te Biblioteka juaj
                </Link>{" "}
                për ta shkarkuar kurdo.
              </>
            ) : (
              "U shtua në Bibliotekën tuaj! Mund të duhen disa sekonda që libri të shfaqet më poshtë si i juaji."
            )}
          </p>
        )}
        {/* "Më njofto" (Renato 11-12, a): no top box for "on" -- the price
            panel already says NOTIFY_ON_NOTICE, so it showed twice. */}
        {notifyStatus && notifyStatus !== "on" && (
          <p
            role="status"
            className={`${NOTICE_CLASSES} ${
              notifyStatus === "error" ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"
            }`}
          >
            {NOTIFY_STATUS_MESSAGES[notifyStatus]}
          </p>
        )}
        {reportStatus === "success" && (
          <p className={`${NOTICE_CLASSES} bg-green-50 text-green-700`}>
            Faleminderit! E morëm raportimin tuaj dhe do ta shqyrtojmë.
          </p>
        )}
        {/* STALE-CHECKOUT-1: the held-quote conflict notice. It states
            the frozen amount, says plainly that today's price and any
            code just entered are NOT applied to it, and offers the
            deliberate resume as its own separate form -- never as a
            silent continuation of the buy button, which is how a
            reader would otherwise be charged an amount they never
            agreed to. */}
        {heldQuote && canResumePaidCheckout && (
          <div className={`${NOTICE_CLASSES} bg-amber-50 text-amber-800`}>
            <p className="font-medium">
              Keni tashmë një pagesë të nisur për këtë libër.
            </p>
            <p className="mt-1">
              Shuma e saj e ruajtur është{" "}
              <strong>
                {/* ALL-TXN-CURRENCY-4: a FROZEN checkout amount, in the
                    intent's own frozen currency -- never "any non-ALL
                    currency is dollars". */}
                {formatTransactionAmount(
                  heldQuote.price_cents_at_checkout,
                  provenanceFromStoredCurrency(heldQuote.currency),
                )}
              </strong>
              . Kjo është shuma që do të paguanit. Çmimi i sotëm dhe kodi
              promocional që sapo vendosët <strong>nuk</strong> zbatohen për
              të.
            </p>
            <p className="mt-1">
              Mund ta përfundoni atë pagesë, ose të prisni t&apos;i kalojë afati
              dhe të nisni një të re me çmimin aktual.
            </p>
            <form
              action={buyBook.bind(null, book.id)}
              className="mt-2 flex flex-wrap items-center gap-2"
            >
              <input type="hidden" name="resume_existing" value="1" />
              <input
                type="hidden"
                name="expected_intent_id"
                value={heldQuote.intent_id}
              />
              <button type="submit" className={buttonClasses("primary", "sm")}>
                Vazhdoni atë pagesë
              </button>
            </form>
          </div>
        )}
        {/* The accepted quote lapsed between the notice being rendered
            and the reader pressing Continue. Deliberately NOT
            auto-minted into a fresh one: that would silently move the
            reader onto a different price they never saw. */}
        {/* ALL-WIRING-2 CORRECTION: gated on the same condition. This
            notice ends with "You can start a new one at the current
            price", which is simply false on a book that has no current
            purchasable price -- and on an unavailable book it would also
            be an invitation to start a checkout the page refuses to
            offer. */}
        {checkoutExpired === "1" && canResumePaidCheckout && (
          <p className={`${NOTICE_CLASSES} bg-amber-50 text-amber-800`}>
            Afati i asaj pagese kaloi para se ta vazhdonit, prandaj nuk u
            tarifua asgjë. Mund të nisni një pagesë të re me çmimin aktual.
          </p>
        )}
        {/* QA-FIX-2: POK sends both a cancel and a failed payment here,
            so the text claims neither a charge nor its absence. Hidden
            once the book is owned (e.g. a later retry succeeded), where
            it would contradict the page. */}
        {canceled === "true" && !owned && (
          <p
            role="status"
            className={`${NOTICE_CLASSES} bg-amber-50 text-amber-800`}
          >
            Pagesa u anulua ose nuk u krye. Mund të provoni përsëri
            kur të jeni gati.
          </p>
        )}
        {error && (
          <p className={`${NOTICE_CLASSES} bg-red-50 text-red-700`}>
            {error}
          </p>
        )}

      </div>

      {/* ============================================================
          BOOK PAGE (2026-12-11): rebuilt from the ground up. A hero band
          tinted with the cover's own colours (the cover, blurred, under
          a paper veil -- globals.css, data-hero-backdrop): the cover, the
          title and the buy card first, then the quick facts and the
          description. Phones: one column like a native book store -- the
          cover centred and large, the title under it, the buy card, the
          facts strip, the description. Tablets: the cover beside the
          title and the buy card. Computers: three columns -- the cover
          (19rem), the title, facts and description, and the buy card,
          which stays in view while the hero scrolls. Every notice, form,
          rule and text is as before; only where things sit and how they
          look changed.
          ============================================================ */}
      <section data-book-hero="" aria-labelledby="book-title" className="relative isolate overflow-hidden">
        {coverUrl && (
          <div aria-hidden="true" data-hero-backdrop="" style={{ backgroundImage: `url("${coverUrl}")` }} />
        )}
        <div className="page-container grid grid-cols-1 gap-y-7 pt-6 pb-10 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-x-10 md:gap-y-8 md:pt-10 md:pb-14 lg:grid-cols-[19rem_minmax(0,1fr)_21rem] lg:grid-rows-[auto_auto_1fr] lg:gap-x-14 lg:pt-14 lg:pb-16">
          <div
            data-cover-column=""
            className="mx-auto flex w-[min(15rem,62vw)] flex-col md:row-span-2 md:mx-0 md:w-full lg:row-span-3"
          >
            {/* COVER FLIGHT (2026-12-10): a cover tapped on the last screen
                lands here (cover-flight.tsx). */}
            <CoverFlightLanding bookId={book.id} />
            <div data-cover-frame="" className="relative w-full">
              {coverUrl ? (
                <CoverZoom src={coverUrl} alt={`Ballina e librit ${book.title}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={coverUrl}
                    alt={`Ballina e librit ${book.title}`}
                    fetchPriority="high"
                    // ba1 b (2026-12-02): the cover keeps its own shape, so
                    // its top is level with the title (no empty strip above
                    // it). width/height only reserve a 2:3 box until it
                    // loads (no jump); the real shape wins after that.
                    // cv1 b (2026-12-02): no taller than 1 : 1.6 of the
                    // column (COVER_MAX_HEIGHT_CLASSES); a taller cover
                    // shows whole, centred, instead of pushing the page down.
                    width={1600}
                    height={2400}
                    data-book-cover=""
                    className={`h-auto w-full object-contain rounded-[4px] drop-shadow-[0_22px_28px_rgba(21,20,18,0.34)] ${COVER_MAX_HEIGHT_CLASSES}`}
                  />
                </CoverZoom>
              ) : (
                <CoverPlaceholder
                  title={book.title}
                  authorName={bookByline}
                  className="aspect-[5/8] w-full rounded-[4px] shadow-[0_26px_50px_-18px_rgb(21_20_18/0.6)]"
                />
              )}
              {/* Item 29: share + save on the cover. The heart is the
                  wishlist ("Ruaje për më vonë"); signed out it goes to log
                  in and back (bp1 a). */}
              {(shareTarget || heart !== "none") && (
                <div data-cover-actions="" className="absolute top-2 right-2 z-10 flex gap-2 md:top-3 md:right-3 md:gap-2.5">
                  {shareTarget && <ShareIconButton url={shareTarget.url} title={book.title} className={COVER_ICON_CLASSES} />}
                  {heart === "login" && (
                    <Link href={`/login?next=/libra/${book.id}`} aria-label={WISHLIST_ADD_LABEL} title={WISHLIST_ADD_LABEL} className={COVER_ICON_CLASSES}>
                      <IconHeart className={COVER_ICON_SVG_CLASSES} />
                    </Link>
                  )}
                  {(heart === "add" || heart === "remove") && (
                    <form action={(heart === "remove" ? removeFromWishlist : addToWishlist).bind(null, book.id)}>
                      <button
                        type="submit"
                        aria-label={heart === "remove" ? WISHLIST_REMOVE_LABEL : WISHLIST_ADD_LABEL}
                        aria-pressed={heart === "remove"}
                        title={heart === "remove" ? WISHLIST_REMOVE_LABEL : WISHLIST_ADD_LABEL}
                        className={COVER_ICON_CLASSES}
                      >
                        <IconHeart
                          className={`${COVER_ICON_SVG_CLASSES} ${heart === "remove" ? "fill-current text-[#a3261c]" : ""}`}
                        />
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
            {/* Item 28: the sample under the cover, centred (also on phones);
                it replaces the "Shiko brenda" pill and left the buy box. */}
            {showSample && (
              <div data-under-cover-sample="" className="mt-5 flex justify-center">
                {sampleReader("Lexo një pjesë", UNDER_COVER_SAMPLE_CLASSES)}
              </div>
            )}
            {/* Item 4: "Ndiqni autorin" under the sample (tablet and
                computer; phones get the small row under the title). */}
            {followBox && (
              <div data-follow-box="" className="mt-6 rounded-card border border-border bg-surface/80 p-4 backdrop-blur max-md:hidden">
                <p className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">Ndiqni autorin</p>
                <div className="mt-3 flex items-center gap-3">
                  {authorAvatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={authorAvatarUrl} alt="" className="size-[3.125rem] shrink-0 rounded-full object-cover" />
                  ) : (
                    <div aria-hidden="true" className="flex size-[3.125rem] shrink-0 items-center justify-center rounded-full bg-[#e9e2d6] text-[1.0625rem] font-semibold text-foreground/70">
                      {getAuthorInitials(authorName ?? "")}
                    </div>
                  )}
                  <Link href={penNamePath!} className="focus-ring min-w-0 truncate rounded-sm text-[0.9375rem] font-semibold text-foreground hover:underline">
                    {authorName}
                  </Link>
                  <div className="ml-auto shrink-0">{followBox}</div>
                </div>
              </div>
            )}
          </div>

          <div data-hero-title="" className="min-w-0 text-center md:col-start-2 md:row-start-1 md:text-left">
            <h1
              id="book-title"
              className="font-serif text-[2.125rem] leading-[1.06] font-normal tracking-[-0.02em] text-balance text-foreground md:text-[2.625rem] lg:text-[3.125rem]"
            >
              {book.title}
            </h1>
            {/* SUBTITLE (Renato 12:40): visually secondary, never joined
                into the h1's own text. Omitted entirely when null. */}
            {book.subtitle && (
              <p className="mt-2 font-serif text-lg leading-snug text-muted italic md:text-xl">{book.subtitle}</p>
            )}
            {/* BK3: the book type only, now right under the title. */}
            {bookTypeOf(book) && (
              <p data-book-type="" className="mt-2 text-sm text-muted">{bookTypeOf(book)}</p>
            )}
            {releaseLabel && (
              <p data-preorder-release="" className="mt-3">
                <span className={PREORDER_BADGE_CLASSES}>{releaseLabel}</span>
              </p>
            )}

            {/* BD3 patch 4: a public-domain book reads "nga <original
                author> (Autor) · <translator> (Përkthyes)". */}
            {(originalAuthor || bookByline) && (
              <p data-hero-byline="" className="mt-4 text-base text-foreground">
                nga{" "}
                {originalAuthor && classicAuthor ? (
                  <>
                    <Link href={classicAuthorPath(classicAuthor.slug)} className={INLINE_LINK_CLASSES}>
                      {originalAuthor}
                    </Link>{" "}
                    <span className="text-muted">({formatClassicYears(classicAuthor)})</span>
                  </>
                ) : originalAuthor ? (
                  <Link href={buildBookstoreHref({}, { q: originalAuthor })} className={INLINE_LINK_CLASSES}>
                    {originalAuthor}
                  </Link>
                ) : penNamePath ? (
                  <Link href={penNamePath} className={INLINE_LINK_CLASSES}>
                    {bookByline}
                  </Link>
                ) : (
                  <span className="font-semibold">{bookByline}</span>
                )}{" "}
                <span className="text-muted">(Autor)</span>
                {originalAuthor && translatorLine && (
                  <>
                    {" · "}
                    {!penIsTranslator ? (
                      <span className="font-semibold">{translatorLine}</span>
                    ) : penNamePath ? (
                      <Link href={penNamePath} className={INLINE_LINK_CLASSES}>
                        {authorName}
                      </Link>
                    ) : (
                      <span className="font-semibold">{authorName}</span>
                    )}{" "}
                    <span className="text-muted">{TRANSLATOR_ROLE}</span>
                  </>
                )}
              </p>
            )}

            {showsPreparedBy(book) && authorName && (
              <p className="mt-1 text-sm text-foreground">
                {PD_PREPARED_BY}{" "}
                {penNamePath ? (
                  <Link href={penNamePath} className={INLINE_LINK_CLASSES}>
                    {authorName}
                  </Link>
                ) : (
                  <span className="font-semibold">{authorName}</span>
                )}
              </p>
            )}

            {otherContributors.length > 0 && (
              <p className="mt-1 text-sm text-muted">
                {otherContributors
                  .map(
                    (c) =>
                      `${CONTRIBUTOR_ROLE_VERB[c.role as keyof typeof CONTRIBUTOR_ROLE_VERB] ?? c.role} ${c.name}`,
                  )
                  .join(" · ")}
              </p>
            )}

            {/* Item 3: the rating number first, then the stars and the
                count ("(128)" on phones). P3 item 21: the stars open the
                star pop-up; the count still jumps to the reviews. */}
            {reviewCount > 0 && (
              <div data-hero-rating="" className="mt-3 flex justify-center md:justify-start">
              <RatingPopover
                ratingText={ratingText}
                rating={averageRating}
                countLong={reviewCountLabel(reviewCount)}
                countShort={`(${reviewCount})`}
              >
                <ReviewHistogram bookId={book.id} summary={reviewSummary} />
              </RatingPopover>
              </div>
            )}

            {/* Amazon page P4 (item 2): "Nr. 1 në <kategoria>" when the
                book is first there (bp6 a minimum, paid sales of the last
                30 days), and "Zgjedhja e Librum" for a book staff picked in
                Admin › Libraria (bp8 a, rk3 a). */}
            {(rankBadge || isLibrumPick) && (
              <p data-title-badges="" className="mt-3 flex flex-wrap items-center justify-center gap-2 md:justify-start">
                {rankBadge && (
                  <span className="rounded-[3px] bg-primary px-[0.5625rem] py-[0.1875rem] text-[0.78125rem] font-semibold text-[#f4c9bc]">
                    {rankNumberText(1)} në{" "}
                    <Link href={rankBadge.href} className="focus-ring rounded-sm text-[#f4c9bc] hover:underline">
                      {rankBadge.label}
                    </Link>
                  </span>
                )}
                {isLibrumPick && (
                  <span className="rounded-[3px] border border-[#e8c4b8] bg-accent-tint px-[0.5625rem] py-[0.1875rem] text-[0.78125rem] font-semibold text-[#9a2a16]">
                    {PICK_BADGE_TEXT}
                  </span>
                )}
              </p>
            )}

            {seriesInfo && (
              <p className="mt-1 text-sm text-foreground">
                {book.series_position ? `Libri ${book.series_position} i serisë ` : "Pjesë e serisë "}
                <Link href={`/seri/${seriesInfo.id}`} className={INLINE_LINK_CLASSES}>
                  {seriesInfo.title}
                </Link>
              </p>
            )}

            {/* Item 4 on phones: a small follow row under the title. */}
            {followSmall && (
              <div data-follow-phone="" className="mt-4 flex items-center justify-center gap-2.5 md:hidden">
                {authorAvatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={authorAvatarUrl} alt="" className="size-[2.125rem] shrink-0 rounded-full object-cover" />
                ) : (
                  <div aria-hidden="true" className="flex size-[2.125rem] shrink-0 items-center justify-center rounded-full bg-[#e9e2d6] text-xs font-semibold text-foreground/70">
                    {getAuthorInitials(authorName ?? "")}
                  </div>
                )}
                {followSmall}
              </div>
            )}
          </div>

          {/* The buy box: price, the main action, then the notes, seller,
              refunds and sharing (item 8, Renato 10:46 text). The sample
              and save-for-later left it (items 28, 29). Which controls
              show, and every form and action, are exactly as before.
              PREVIEW-READER-1: id="blerja" is where the sample's end page
              button takes the reader. */}
          <aside
            aria-label="Çmimi dhe marrja e librit"
            data-hero-buy=""
            className="w-full md:col-start-2 md:row-start-2 lg:sticky lg:top-6 lg:col-start-3 lg:row-span-3 lg:row-start-1 lg:self-start"
          >
            <div id="blerja" data-buy-card="" className="flex scroll-mt-24 flex-col gap-3 rounded-card border border-border bg-surface p-5 shadow-[0_24px_48px_-28px_rgb(21_20_18/0.4)] md:p-6">
              {sale ? (
                <SalePriceBox sale={sale} />
              ) : (
                <span data-buy-price="" className="text-[2.125rem] leading-none font-semibold tracking-[-0.02em] text-foreground">{formattedPrice}</span>
              )}
              {showPreorderPanel ? (
                <PreorderPanel
                  bookId={book.id}
                  signedIn={!!user}
                  notifyOn={notifyOn}
                />
              ) : (
                <PurchasePanel
                  state={purchaseState}
                  bookId={book.id}
                  inCart={inCart}
                  downloadNote={downloadNote}
                  readSlot={ownedRead}
                  saleOn={!!sale}
                  linkCode={linkCode}
                />
              )}
              {preorder && <p className={BOX_NOTE_CLASSES}>{PREORDER_PRICE_NOTE}</p>}

              {showPurchaseNote &&
                (purchaseState === "anonymous-unavailable" ||
                purchaseState === "unavailable-unowned" ? (
                  <p className={BOX_NOTE_CLASSES}>
                    Ky libër nuk ka ende çmim, prandaj nuk mund të blihet ose të shkarkohet tani.
                  </p>
                ) : book.price_all === 0 ? (
                  <p className={BOX_NOTE_CLASSES}>
                    Falas, pa pagesë. Do të merrni një <Acronym>EPUB</Acronym> pa <Acronym>DRM</Acronym> që mund ta shkarkoni kurdo nga Biblioteka juaj në Librum.
                    {checkoutSecurityNote}
                  </p>
                ) : (
                  <ul className={`flex flex-col gap-1 ${BOX_NOTE_CLASSES}`}>
                    <li><Acronym>EPUB</Acronym> mund ta lexoni në telefon, tablet ose lexues elektronik.</li>
                    <li>Shkarkojeni nga Biblioteka juaj në Librum.</li>
                    <li>Paguani me kartë.</li>
                    {checkoutSecurityNote && <li>{checkoutSecurityNote.trim()}</li>}
                  </ul>
                ))}

              {/* OWNED-DRAFT: a buyer of a book the author later unpublished
                  -- the book is off sale, but their own copy is not. */}
              {purchaseState === "owned" && book.status === "draft" && (
                <p className="text-[0.8125rem] font-medium text-amber-700">
                  Ky libër nuk shitet më. Kopjen tuaj mund ta shkarkoni
                  përsëri kurdo.
                </p>
              )}

              {/* Item 8: who sells it and how refunds work, on a paid book
                  that is still for sale to this reader. */}
              {showSellerRows && (
                <dl data-seller-rows="" className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1 border-t border-border pt-2.5 text-[0.8125rem]">
                  <dt className="text-muted">Shitës</dt>
                  <dd>Librum</dd>
                  <dt className="text-muted">Rimbursimet</dt>
                  <dd>
                    <Link href="/rimbursimet" className="focus-ring rounded-sm text-primary underline underline-offset-2 hover:decoration-2">
                      Si funksionojnë
                    </Link>
                  </dd>
                </dl>
              )}

              {/* SHARE-ROW-1: the share row, logos only, plain links (nothing
                  loaded from those sites). */}
              {shareTarget && (
                <ShareButtons url={shareTarget.url} text={shareTarget.text} className="border-t border-border pt-1 text-xs" />
              )}
            </div>

            {/* Item 9: "Edhe në paketë" -- the bundles this book is in,
                each a link to its page, with what it saves (only when the
                saving can be stated honestly, as on the bundle page). */}
            {bundles.length > 0 && (
              <section data-bundle-box="" aria-labelledby="ne-pakete" className="mt-4 rounded-card border border-border bg-surface px-5 py-4">
                <h2 id="ne-pakete" className="text-sm font-bold text-foreground">Edhe në paketë</h2>
                <ul className="mt-2 flex flex-col gap-3">
                  {bundles.map((bundle) => {
                    const members = bundle.bundle_books ?? [];
                    const memberBooks = members
                      .map((m) => m.books)
                      .filter((b): b is NonNullable<typeof b> => !!b);
                    // P7b (bb1 a): members at today's price, as on the bundle page.
                    const savings = formatBundleSavingsAll(
                      resolveBundleSavingsAll(bundle.price_all, bundleMembersAtTodayPrice(members.map((m) => m.books))),
                    );
                    return (
                      <li key={bundle.id}>
                        <Link href={`/paketa/${bundle.id}`} className="focus-ring group flex items-center gap-3.5 rounded-sm">
                          <span aria-hidden="true" className="flex shrink-0 pr-3">
                            {memberBooks.slice(0, 3).map((member) => {
                              const memberCover = member.cover_path
                                ? supabase.storage.from("covers").getPublicUrl(member.cover_path).data.publicUrl
                                : null;
                              return memberCover ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  key={member.id}
                                  src={memberCover}
                                  alt=""
                                  loading="lazy"
                                  className="-mr-3 aspect-[5/8] w-[2.125rem] rounded-[2px] border border-white bg-surface object-contain object-bottom shadow-[0_1px_3px_rgba(0,0,0,0.25)]"
                                />
                              ) : (
                                <span
                                  key={member.id}
                                  className="-mr-3 aspect-[5/8] w-[2.125rem] rounded-[2px] border border-white bg-primary shadow-[0_1px_3px_rgba(0,0,0,0.25)]"
                                />
                              );
                            })}
                          </span>
                          <span className="min-w-0 text-[0.8125rem] text-foreground">
                            <span className="block text-sm font-semibold group-hover:underline">
                              {bundle.title}
                              {bundleIsAdult(bundle.bundle_books) && (
                                <>
                                  {" "}
                                  <AdultTag />
                                </>
                              )}
                            </span>
                            {members.length} {members.length === 1 ? "libër" : "libra"} · {formatCatalogPriceLabel(bundle.price_all)}
                            {savings && (
                              <span className="block text-[#a3261c]">Kurseni {savings.savings}</span>
                            )}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </aside>

          <div data-hero-facts="" className="min-w-0 md:col-span-2 md:row-start-3 lg:col-span-1 lg:col-start-2 lg:row-start-2">
            {/* Item 5: the quick facts as a frameless strip (label, picture,
                value), five at a time with an arrow for the rest (Mosha,
                Formati). Every tile but Formati shows only with a real
                value; nothing is guessed (Publisher never falls back to
                "Librum" or the author's own name). */}
            <section aria-labelledby="fakte" data-facts="" className="rounded-card border border-border bg-surface/80 py-4 backdrop-blur">
              <h2 id="fakte" className="sr-only">Shkurt për librin</h2>
              <TileStrip>
                {pagesText && (
                  <DetailTile label={PAGE_ESTIMATE_LABEL} icon={<IconPage className={TILE_ICON_CLASSES} />}>
                    {pagesText}
                  </DetailTile>
                )}
                {readingTime && (
                  <DetailTile label={READING_TIME_LABEL} icon={<IconClock className={TILE_ICON_CLASSES} />}>
                    {readingTime}
                  </DetailTile>
                )}
                {book.language && (
                  <DetailTile label="Gjuha" icon={<IconGlobe className={TILE_ICON_CLASSES} />}>
                    {getLanguageLabel(book.language)}
                  </DetailTile>
                )}
                {book.publisher && (
                  <DetailTile label="Botuesi" icon={<IconBuilding className={TILE_ICON_CLASSES} />}>
                    {book.publisher}
                  </DetailTile>
                )}
                {/* 11-07: the day the book went live on Librum, never
                    created_at/updated_at; needs a published book AND a real
                    published_at. */}
                {publishedOnLibrum && (
                  <DetailTile label="Botuar" icon={<IconCalendar className={TILE_ICON_CLASSES} />}>
                    {publishedOnLibrum}
                  </DetailTile>
                )}
                {ageTile && (
                  <DetailTile label={READING_AGE_LABEL} icon={<IconPerson className={TILE_ICON_CLASSES} />}>
                    {ageTile}
                  </DetailTile>
                )}
                <DetailTile label="Formati" icon={<IconDevice className={TILE_ICON_CLASSES} />}>
                  <Acronym>EPUB</Acronym>
                </DetailTile>
              </TileStrip>
            </section>

          </div>

          <div data-hero-about="" className="min-w-0 md:col-span-2 md:row-start-4 lg:col-span-1 lg:col-start-2 lg:row-start-3">
            {/* BOOK TABS (2026-12-11): the description's opening lines; the
                whole of it (MARKDOWN-1, parsed, never raw HTML) is the
                "Rreth librit" tab, which "Lexo më shumë" opens. */}
            {plainDescriptionText && (
              <div data-hero-teaser="">
                <p className="line-clamp-4 text-[0.9375rem] leading-7 text-foreground md:text-base">{plainDescriptionText}</p>
                {plainDescriptionText.length > 240 && (
                  <a
                    href="#rreth-librit"
                    className="focus-ring mt-1 inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-foreground underline underline-offset-4 hover:decoration-2 md:min-h-8"
                  >
                    Lexo më shumë
                  </a>
                )}
              </div>
            )}

            {/* Item 22: report a problem, under the description, for
                everyone but the author (bp2 a: the report page itself
                sends a signed-out visitor to log in first). */}
            {!isAuthor && (
              <p data-report-link="" className="mt-4 text-sm text-muted">
                <span aria-hidden="true">⚑ </span>
                <Link
                  href={`/libra/${book.id}/report`}
                  className="focus-ring rounded-sm underline underline-offset-2 hover:decoration-2"
                >
                  Raportoni një problem me këtë libër
                </Link>
              </p>
            )}

            {/* Item 6: the full details now sit lower on the page. */}
            <a
              href="#te-dhenat"
              className="focus-ring mt-2 inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-foreground underline underline-offset-4 hover:decoration-2 md:min-h-8"
            >
              Të gjitha të dhënat ↓
            </a>
          </div>
        </div>
      </section>

      {/* ============================================================
          BOOK TABS (2026-12-11): under the hero, tabs -- "Rreth librit"
          (the whole description and the series), "Vlerësimet", "Rreth
          autorit", "Të ngjashëm" (what is bought with it, then the shelf),
          "Të dhënat"
          (src/components/book-tabs.tsx). The reviews open first when the
          reader came to review. Every panel is in the page; one shows.
          ============================================================ */}
      <BookTabs
        title={book.title}
        coverUrl={coverUrl}
        price={sale ? <SalePriceCompact sale={sale} percent={false} /> : formattedPrice}
        opening={openingBookTab(bookTabKeys, !!(savedNotice || reviewFormOpen || rateStars))}
        tabs={[
          ...(hasAboutTab
            ? [
                {
                  key: "about" as const,
                  label: "Rreth librit",
                  panel: (
                    <div data-about-panel="" className="flex flex-col gap-14">
                      {book.description && (
                        <section aria-labelledby="rreth-librit">
                          <h2 id="rreth-librit" className="sr-only">
                            Rreth librit
                          </h2>
                          <div
                            data-book-description=""
                            className="max-w-[46rem] text-base leading-8 text-foreground md:text-[1.0625rem]"
                          >
                            <BookDescriptionView stored={book.description} />
                          </div>
                        </section>
                      )}
                      {/* ============================================================
                          Series entries -- LIBRUM 2.0 PRODUCT-3: now also the home for
                          "View series ->" (the one clear link to the new /seri/[id]
                          page from this section) and a Previous/Next continuity block,
                          both derived from the exact same seriesEntries/orderSeriesBooks
                          order this list itself already renders in -- never a second,
                          differently-ordered query.
                          ============================================================ */}
                      {seriesInfo && seriesEntries.length > 1 && (
                        <section data-series="">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                            <h2 className={SECTION_HEADING}>{seriesInfo.title}</h2>
                            <Link
                              href={`/seri/${seriesInfo.id}`}
                              className="focus-ring shrink-0 rounded-sm text-sm font-medium text-primary underline underline-offset-2 hover:decoration-2"
                            >
                              Shikoni serinë &rarr;
                            </Link>
                          </div>

                          {/* Previous/Next -- published-only (seriesEntries is already
                              published-only), never wraps last -> first or first ->
                              last. Absent entirely for a single-book series (this whole
                              section already requires seriesEntries.length > 1) and
                              renders nothing on whichever side has no neighbor. */}
                          {(previousInSeries || nextInSeries) && (
                            <div className="mt-6 flex flex-col gap-4 rounded-card border border-border bg-surface p-5 sm:flex-row sm:items-start sm:justify-between md:p-6">
                              {previousInSeries ? (
                                <Link
                                  href={`/libra/${previousInSeries.id}`}
                                  className="focus-ring group flex flex-col rounded-sm"
                                >
                                  <span className="text-xs text-muted">&larr; I mëparshmi në seri</span>
                                  <span className="font-serif text-lg text-primary underline underline-offset-2 group-hover:decoration-2">
                                    {previousInSeries.series_position != null
                                      ? `Libri ${previousInSeries.series_position} — `
                                      : ""}
                                    {previousInSeries.title}
                                  </span>
                                </Link>
                              ) : (
                                <span />
                              )}
                              {nextInSeries ? (
                                <Link
                                  href={`/libra/${nextInSeries.id}`}
                                  className="focus-ring group flex flex-col rounded-sm sm:items-end sm:text-right"
                                >
                                  <span className="text-xs text-muted">I radhës në seri &rarr;</span>
                                  <span className="font-serif text-lg text-primary underline underline-offset-2 group-hover:decoration-2">
                                    {nextInSeries.series_position != null
                                      ? `Libri ${nextInSeries.series_position} — `
                                      : ""}
                                    {nextInSeries.title}
                                  </span>
                                </Link>
                              ) : (
                                <span />
                              )}
                            </div>
                          )}

                          <ol className="mt-4 flex flex-col gap-2">
                            {seriesEntries.map((entry) => (
                              <li key={entry.id}>
                                {entry.id === book.id ? (
                                  <span className="font-medium">
                                    {entry.series_position != null && `${entry.series_position}. `}
                                    {entry.title}{" "}
                                    <span className="text-xs text-muted">(ky libër)</span>
                                  </span>
                                ) : (
                                  <Link href={`/libra/${entry.id}`} className={INLINE_LINK_CLASSES}>
                                    {entry.series_position != null && `${entry.series_position}. `}
                                    {entry.title}
                                  </Link>
                                )}
                              </li>
                            ))}
                          </ol>
                        </section>
                      )}

                    </div>
                  ),
                },
              ]
            : []),
          {
            key: "reviews" as const,
            label: "Vlerësimet",
            count: reviewCount,
            panel: (
              <>
                {/* ============================================================
                    Reviews
                    ============================================================ */}
                {/* BD13: id="vleresimet" is where the end page's review link
                    (BD4b) and the after-save redirect land.
                    Amazon book page P3 (design r7): left, the average, the 5 -> 1
                    rows (15, 26), "Si funksionojnë vlerësimet" (25) and "Vlerësoni
                    këtë libër" (16); right, the newest 3 (18, 19) and "Shiko të
                    gjitha vlerësimet (N)" (bp4 a). Stacked on phones. */}
                <section id="vleresimet">
                  <h2 className="sr-only">Vlerësimet</h2>

                  {savedNotice && (
                    <p
                      role="status"
                      className="mt-4 max-w-[42.5rem] rounded-[3px] bg-green-50 px-3 py-2 text-sm text-green-700"
                    >
                      {savedNotice}
                    </p>
                  )}

                  <div className="grid gap-8 lg:grid-cols-[19rem_minmax(0,1fr)] lg:gap-x-14">
                    <div data-review-summary="" className="self-start rounded-card border border-border bg-surface p-5 md:p-6">
                      {reviewCount > 0 && (
                        <>
                          <p className="flex items-center gap-2.5 text-xl leading-7">
                            <span className="text-[1.375rem]"><StarRating rating={averageRating} /></span>
                            <b className="font-bold text-foreground">{`${ratingText} nga 5`}</b>
                          </p>
                          <p className="mt-1 text-sm text-muted">{reviewCountLabel(reviewCount)}</p>
                          <ReviewHistogram bookId={book.id} summary={reviewSummary} className="mt-3.5" />
                        </>
                      )}
                      <details className="group mt-3.5 text-sm">
                        <summary className="focus-ring inline-flex min-h-8 cursor-pointer list-none items-center gap-1 rounded-sm text-primary underline underline-offset-2 hover:decoration-2 [&::-webkit-details-marker]:hidden">
                          Si funksionojnë vlerësimet
                          <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <path d="M2.5 4.5 6 8l3.5-3.5" />
                          </svg>
                        </summary>
                        <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-[0.8125rem] leading-5 text-muted">
                          {HOW_REVIEWS_WORK_LINES.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      </details>
                      {reviewCount > 0 && (
                        <p className="mt-1.5 text-[0.8125rem] leading-5 text-muted">
                          Klikoni një rresht yjesh për të parë vetëm ato vlerësime.
                        </p>
                      )}

                      {/* Item 16 (bp3 a): "Shkruani një vlerësim" for everyone but
                          the book's author (who cannot review their own book).
                          Owner: opens the form (rv1 a). Signed in without the
                          book: the one-line rule. Signed out: log in first. */}
                      {!isAuthor && (
                        <div data-review-write="" className="mt-5 border-t border-border pt-4">
                          <h3 className="text-lg leading-6 font-bold text-foreground">Vlerësoni këtë libër</h3>
                          <p className="mt-1 text-sm text-muted">Tregojuni lexuesve të tjerë si ju duk.</p>
                          {owned && myReviewNotice && (
                            <div
                              className={`mt-3 rounded-[3px] px-3 py-2 text-sm ${
                                myReviewNotice.tone === "warning" ? "bg-amber-50 text-amber-800" : "bg-blue-50 text-blue-800"
                              }`}
                            >
                              {myReviewNotice.lines.map((line) => (
                                <p key={line}>{line}</p>
                              ))}
                            </div>
                          )}
                          {!user ? (
                            <Link
                              href={`/login?next=/libra/${book.id}`}
                              className={`${REVIEW_PILL_CLASSES} mt-3 w-full`}
                            >
                              Shkruani një vlerësim
                            </Link>
                          ) : (
                            <details className="mt-3" open={owned ? reviewFormOpen : undefined}>
                              <summary className={`${REVIEW_PILL_CLASSES} w-full cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
                                {owned && myReview ? "Përditësoni vlerësimin tuaj" : "Shkruani një vlerësim"}
                              </summary>
                              {owned ? (
                                <form
                                  action={submitReview.bind(null, book.id)}
                                  className="mt-3 flex flex-col gap-3 rounded-[8px] border border-border p-4"
                                >
                                  <p className="text-sm font-medium">
                                    {myReview ? "Përditësoni vlerësimin tuaj" : "Lini një vlerësim"}
                                  </p>
                                  {myReviewName ? (
                                    <p className="text-sm text-muted">
                                      Shfaqeni si: <span className="font-medium text-foreground">{myReviewName}</span>
                                    </p>
                                  ) : (
                                    <label className="flex flex-col gap-1 text-sm">
                                      Emri që shfaqet
                                      <input
                                        type="text"
                                        name="review_name"
                                        required
                                        minLength={2}
                                        maxLength={REVIEW_NAME_MAX}
                                        autoComplete="nickname"
                                        className="focus-ring rounded-[3px] border border-control bg-surface px-3 py-2"
                                      />
                                      <span className="text-xs text-muted">{REVIEW_NAME_HELP}</span>
                                    </label>
                                  )}
                                  <label className="flex flex-col gap-1 text-sm">
                                    Yjet
                                    <select
                                      name="rating"
                                      required
                                      defaultValue={initialReviewStars(myReview?.rating, rateStars)}
                                      className="focus-ring rounded-[3px] border border-control bg-surface px-3 py-2"
                                    >
                                      <option value="" disabled>
                                        Zgjidhni yjet
                                      </option>
                                      <option value="5">★★★★★</option>
                                      <option value="4">★★★★☆</option>
                                      <option value="3">★★★☆☆</option>
                                      <option value="2">★★☆☆☆</option>
                                      <option value="1">★☆☆☆☆</option>
                                    </select>
                                  </label>
                                  {/* P6 (item 17, bp11 a, rt1 a): optional, up to 80
                                      characters; stars + a title alone is fine. */}
                                  <label className="flex flex-col gap-1 text-sm">
                                    Titulli (opsional)
                                    <input
                                      type="text"
                                      name="title"
                                      maxLength={REVIEW_TITLE_MAX}
                                      defaultValue={myReview?.title ?? ""}
                                      className="focus-ring rounded-[3px] border border-control bg-surface px-3 py-2"
                                    />
                                  </label>
                                  <label className="flex flex-col gap-1 text-sm">
                                    Komenti (opsional)
                                    <textarea
                                      name="body"
                                      rows={3}
                                      maxLength={REVIEW_BODY_MAX}
                                      defaultValue={myReview?.body ?? ""}
                                      className="focus-ring rounded-[3px] border border-control bg-surface px-3 py-2"
                                    />
                                  </label>
                                  {myReview?.status === "approved" && (
                                    <p className="text-xs text-muted">{REVIEW_EDIT_WARNING}</p>
                                  )}
                                  <button
                                    type="submit"
                                    className={buttonClasses("primary", "md", "w-fit rounded-full")}
                                  >
                                    {myReview ? "Përditësoni vlerësimin" : "Dërgoni vlerësimin"}
                                  </button>
                                  <p className="text-xs text-muted">{REVIEW_RULES_NOTE}</p>
                                </form>
                              ) : (
                                <p data-review-owners-only="" className="mt-2 text-sm text-foreground">
                                  {REVIEW_OWNERS_ONLY_NOTE}
                                </p>
                              )}
                            </details>
                          )}
                        </div>
                      )}
                    </div>

                    <div data-review-list="">
                      {allReviews.length === 0 ? (
                        <p className="text-[0.9375rem] text-muted">
                          {owned ? "Ende pa vlerësime." : "Ende pa vlerësime. Vlerësimi i parë mund të jetë i juaji, pasi ta lexoni librin."}
                        </p>
                      ) : (
                        <>
                          <p className="mb-3.5 text-sm text-muted">
                            {`Më të rejat · ${Math.min(BOOK_PAGE_REVIEW_COUNT, reviewCount)} nga ${reviewCount}`}
                          </p>
                          <ul className="flex flex-col">
                            {allReviews.slice(0, BOOK_PAGE_REVIEW_COUNT).map((review) => (
                              <ReviewListItem key={review.id} review={review} />
                            ))}
                          </ul>
                          {reviewCount > BOOK_PAGE_REVIEW_COUNT && (
                            <Link
                              href={reviewsPageHref(book.id)}
                              className={`${REVIEW_PILL_CLASSES} mt-2 px-6`}
                            >
                              {`Shiko të gjitha vlerësimet (${reviewCount})`}
                            </Link>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </section>

              </>
            ),
          },
          ...(book.pen
            ? [
                {
                  key: "author" as const,
                  label: "Rreth autorit",
                  panel: (
                    <>
                      {/* ============================================================
                          About the Author -- P1 (design B): no big card. The photo,
                          name, how many of its books are in Librum, Follow, the
                          author's own links as icons, the bio (folded). Amazon page
                          (md1 a): no "Më shumë nga" shelf any more. Phones: the photo
                          left, name / count / Ndiq right, the bio full width.
                          ============================================================ */}
                      {/* BD15 P7: not on a public-domain edition without the editor
                          mention -- the page has no pen name for it. */}
                      {book.pen && (
                      <section id="rreth-autorit" aria-labelledby="rreth-autorit-titulli">
                        <h2 id="rreth-autorit-titulli" className="sr-only">Rreth autorit</h2>
                        <div className="flex flex-col gap-5 rounded-card border border-border bg-surface p-5 sm:flex-row sm:items-start sm:gap-8 md:p-8 lg:gap-12">
                          <div data-author-column="" className="grid shrink-0 grid-cols-[6rem_minmax(0,1fr)] items-center justify-items-start gap-x-4 gap-y-1.5 sm:flex sm:w-48 sm:flex-col sm:items-start sm:gap-2 lg:w-[17.875rem]">
                            {authorAvatarUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={authorAvatarUrl}
                                alt=""
                                className="row-span-4 size-24 shrink-0 rounded-full object-cover lg:size-[8.125rem]"
                              />
                            ) : (
                              // iPhone step (I4): the author's initials, as on the author's
                              // own page, instead of an empty circle. aria-hidden: the name
                              // is the very next element.
                              <div
                                aria-hidden="true"
                                className="row-span-4 flex size-24 shrink-0 items-center justify-center rounded-full bg-[#e9e2d6] text-2xl font-semibold text-foreground/70 lg:size-[8.125rem] lg:text-4xl"
                              >
                                {getAuthorInitials(authorName ?? "")}
                              </div>
                            )}
                            {penNamePath ? (
                              <Link href={penNamePath} className="focus-ring rounded-sm text-base font-semibold text-primary hover:underline">
                                {authorName}
                              </Link>
                            ) : (
                              <p className="text-base font-semibold text-foreground">{authorName}</p>
                            )}
                            {/* P1: only the books readers can already find under this pen
                                name (the same listed, priced rows as "More by"). */}
                            {typeof penBookCount === "number" && penBookCount > 0 && (
                              <p className="text-[0.8125rem] text-muted">
                                {penBookCount} {penBookCount === 1 ? "libër" : "libra"} në Librum
                              </p>
                            )}
                            {!isAuthor &&
                              penNamePath &&
                              (user ? (
                                <form
                                  action={(isFollowingAuthor ? unfollowAuthorFromBook : followAuthorFromBook).bind(
                                    null,
                                    book.pen_name_id!,
                                    book.id,
                                  )}
                                >
                                  <button
                                    type="submit"
                                    className={isFollowingAuthor ? FOLLOWING_PILL_CLASSES : FOLLOW_PILL_CLASSES}
                                  >
                                    {isFollowingAuthor ? "Po e ndjek" : "Ndiq"}
                                  </button>
                                </form>
                              ) : (
                                // The author page's own "Log in to follow" link, unchanged:
                                // after logging in the reader follows from that page.
                                <Link href={`/login?next=${penNamePath}`} className={FOLLOWING_PILL_CLASSES}>
                                  Hyr për ta ndjekur
                                </Link>
                              ))}
                            {penNameLinks.length > 0 && (
                              <ul className="flex flex-wrap justify-start gap-1 sm:mt-1">
                                {penNameLinks.map((link) => (
                                  <li key={link}>
                                    <a
                                      href={link}
                                      rel="nofollow ugc noopener noreferrer"
                                      target="_blank"
                                      aria-label={penNameLinkName(link)}
                                      title={penNameLinkLabel(link)}
                                      className="focus-ring flex size-10 items-center justify-center rounded-full text-primary hover:bg-surface-hover"
                                    >
                                      <PenNameLinkIcon link={link} />
                                    </a>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            {/* Items 14 + 27: why follow, and (signed in) where the
                                followed authors are. Not for the author. */}
                            {!isAuthor && penNamePath && (
                              <p data-follow-why="" className="mb-3 text-sm text-muted">
                                Ndiqni autorin dhe ju dërgojmë email kur del një libër i ri.
                                {user && (
                                  <>
                                    {" "}
                                    <Link
                                      href="/following"
                                      className="focus-ring rounded-sm text-primary underline underline-offset-2 hover:decoration-2"
                                    >
                                      Shikoni autorët që ndiqni
                                    </Link>
                                  </>
                                )}
                              </p>
                            )}
                            {book.pen?.bio && (
                              <ExpandableText lines={3} className="max-w-[42.5rem] text-sm leading-5 text-foreground">
                                <p className="whitespace-pre-line">{book.pen.bio}</p>
                              </ExpandableText>
                            )}
                            {penNamePath && (
                              <Link
                                href={penNamePath}
                                className="focus-ring mt-2 inline-block rounded-sm text-sm font-medium text-primary underline underline-offset-2 hover:decoration-2"
                              >
                                Shikoni profilin e autorit &rsaquo;
                              </Link>
                            )}
                            {/* 3a: "More by" = only books under this book's pen name. */}
                          </div>
                        </div>
                      </section>
                      )}

                    </>
                  ),
                },
              ]
            : []),
          ...(hasSimilarTab
            ? [
                {
                  key: "similar" as const,
                  label: "Të ngjashëm",
                  panel: (
                    <div data-similar-panel="" className="flex flex-col gap-14">
                      {/* ============================================================
                          Item 10 (P5, bp9 b, bp10 b, fb2 b): "Blihen shpesh bashkë" --
                          this book + the best real pair (3+ readers bought both), else
                          the first same-genre book; the two prices added up. The add
                          button shows only once card payment is open.
                          ============================================================ */}
                      {togetherBook && (
                        <section
                          data-bought-together=""
                          aria-labelledby="blihen-bashke"
                        >
                          <h2 id="blihen-bashke" className={SECTION_HEADING}>
                            {BOUGHT_TOGETHER_HEADING}
                          </h2>
                          <div className="mt-5 flex flex-col gap-6 rounded-card border border-border bg-surface p-5 sm:flex-row sm:items-center md:gap-10 md:p-7 lg:max-w-[48rem]">
                            <div className="flex items-start gap-3 sm:gap-5">
                            <TogetherItem
                              href={null}
                              title={book.title}
                              coverUrl={coverUrl}
                              authorName={resolveBookByline(book)}
                              label={THIS_BOOK_LABEL}
                              price={formattedPriceToday}
                            />
                            <span aria-hidden="true" className="self-center pb-10 text-[1.75rem] leading-none text-muted">
                              +
                            </span>
                            <TogetherItem
                              href={`/libra/${togetherBook.id}`}
                              title={togetherBook.title}
                              coverUrl={
                                togetherBook.cover_path
                                  ? supabase.storage.from("covers").getPublicUrl(togetherBook.cover_path).data.publicUrl
                                  : null
                              }
                              authorName={resolveBookByline(togetherBook)}
                              label={togetherBook.title}
                              price={formatCatalogPriceLabel(priceTodayAll(togetherBook))}
                            />
                            </div>
                            {(() => {
                              const total = togetherTotalLabel(priceTodayAll(book), priceTodayAll(togetherBook));
                              const addBoth = showAddBoth({ paidCheckoutAvailable, purchaseState, books: [book, togetherBook] });
                              if (!total && !addBoth) return null;
                              return (
                                <div data-together-total="" className="flex w-full flex-col gap-3 border-t border-border pt-5 sm:ml-auto sm:w-auto sm:min-w-[16rem] sm:border-t-0 sm:border-l sm:pt-0 sm:pl-10">
                                  {total && (
                                    <p className="text-sm text-muted">
                                      Gjithsej: <b className="mt-1 block text-[1.75rem] leading-tight font-semibold text-foreground">{total}</b>
                                    </p>
                                  )}
                                  {addBoth &&
                                    (user ? (
                                      <form action={addBothToCart.bind(null, book.id, togetherBook.id)}>
                                        <button type="submit" data-add-both="" className={ADD_BOTH_BTN}>
                                          {ADD_BOTH_LABEL}
                                        </button>
                                      </form>
                                    ) : (
                                      <Link href={`/login?next=/libra/${book.id}`} data-add-both="" className={ADD_BOTH_BTN}>
                                        {ADD_BOTH_LABEL}
                                      </Link>
                                    ))}
                                </div>
                              );
                            })()}
                          </div>
                        </section>
                      )}

                      {/* ============================================================
                          Item 11 (+ 12, 20, 23, 24): the shelf of other books, with a
                          chip per list, cards with stars and "I ri". It replaces the old
                          "Mund t'ju pëlqejnë edhe" row at the bottom of the page.
                          ============================================================ */}
                      {shelfRows.length > 0 && (
                        <div>
                          <BookPageShelf
                            id="te-ngjashem"
                            heading={ALSO_BOUGHT_HEADING}
                            headingClassName={SECTION_HEADING}
                            tabs={shelfRows.map((row) => ({
                              label: row.label,
                              href: row.href,
                              leading:
                                row.kind === "author" ? (
                                  authorAvatarUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={authorAvatarUrl} alt="" className="size-6 shrink-0 rounded-full object-cover" />
                                  ) : (
                                    <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#e9e2d6] text-[0.625rem] font-semibold text-foreground/70">
                                      {getAuthorInitials(book.pen?.name ?? "")}
                                    </span>
                                  )
                                ) : undefined,
                              items: row.books.map((shelfBook) => ({
                                key: shelfBook.id,
                                node: (
                                  <BookPageCard
                                    book={shelfBook}
                                    coverUrl={
                                      shelfBook.cover_path
                                        ? supabase.storage.from("covers").getPublicUrl(shelfBook.cover_path).data.publicUrl
                                        : null
                                    }
                                    authorName={resolveBookByline(shelfBook)}
                                    rating={shelfRatings.get(shelfBook.id) ?? null}
                                    isNew={isNewOnLibrum(shelfBook, shelfNow)}
                                  />
                                ),
                              })),
                            }))}
                          />
                        </div>
                      )}

                    </div>
                  ),
                },
              ]
            : []),
          {
            key: "details" as const,
            label: "Të dhënat",
            panel: (
              <>
                {/* ============================================================
                    Book Details (item 6): all the facts as "Label: value" lines,
                    full width, lower on the page. Every row but Formati renders
                    only when the book carries a real value.
                    ============================================================ */}
                <section id="te-dhenat" aria-labelledby="te-dhenat-titulli">
                  <h2 id="te-dhenat-titulli" className="sr-only">Të dhënat e librit</h2>
                  <dl data-detail-rows="" className="grid gap-x-12 rounded-card border border-border bg-surface px-5 py-2 text-sm md:grid-cols-2 md:px-6">
                    {bookTypeOf(book) && (
                      <DetailRow label={BOOK_TYPE_LABEL}>{bookTypeOf(book)}</DetailRow>
                    )}
                    {/* BD15 P8 (P7 3a): every category, each a link to the same
                        category in Libraria; then 18+ or the reading age. */}
                    {bookCategories(book).length > 0 && (
                      <DetailRow label={categoriesLabel(bookCategories(book).length)}>
                        {bookCategories(book).map((category, index) => (
                          <Fragment key={category}>
                            {index > 0 && ", "}
                            <Link
                              href={buildBookstoreHref({}, { genre: category })}
                              className={DETAIL_LINK_CLASSES}
                            >
                              {category}
                            </Link>
                          </Fragment>
                        ))}
                      </DetailRow>
                    )}
                    {book.is_adult && (
                      <DetailRow label={ADULT_DETAIL_LABEL}>{ADULT_DETAIL_VALUE}</DetailRow>
                    )}
                    {readingAgeValue(book) && (
                      <DetailRow label={READING_AGE_LABEL}>{readingAgeValue(book)}</DetailRow>
                    )}
                    {seriesInfo && (
                      <DetailRow label="Seria">
                        {book.series_position ? `Libri ${book.series_position} i serisë ` : ""}
                        <Link href={`/seri/${seriesInfo.id}`} className={DETAIL_LINK_CLASSES}>
                          {seriesInfo.title}
                        </Link>
                      </DetailRow>
                    )}
                    {book.publisher && (
                      <DetailRow label="Botuesi">{book.publisher}</DetailRow>
                    )}
                    {editionValue(book) && (
                      <DetailRow label={EDITION_LABEL}>{editionValue(book)}</DetailRow>
                    )}
                    {book.original_title?.trim() && (
                      <DetailRow label={ORIGINAL_TITLE_LABEL}>{book.original_title}</DetailRow>
                    )}
                    {book.original_publication_date && (
                      <DetailRow label="Botuar për herë të parë">
                        {/* BD15 P6 (D2 a): a classic edition shows only the year
                            (the stored day and month are not real). */}
                        {book.pd_work_id
                          ? book.original_publication_date.slice(0, 4)
                          : formatDateOnly(book.original_publication_date)}
                      </DetailRow>
                    )}
                    {publishedOnLibrum && (
                      <DetailRow label="Botuar në Librum">{publishedOnLibrum}</DetailRow>
                    )}
                    {releaseLabel && (
                      <DetailRow label="Parapublikim">{releaseLabel}</DetailRow>
                    )}
                    {book.language && (
                      <DetailRow label="Gjuha">{getLanguageLabel(book.language)}</DetailRow>
                    )}
                    {pagesText && (
                      <DetailRow label={PAGE_ESTIMATE_LABEL}>{pagesText}</DetailRow>
                    )}
                    <DetailRow label="Formati">
                      <Acronym>EPUB</Acronym>, pa <Acronym>DRM</Acronym>
                    </DetailRow>
                    {book.isbn && (
                      <DetailRow label="ISBN">{book.isbn}</DetailRow>
                    )}
                    {/* LBN (lbnq8 a): every book's Librum Book Number. */}
                    {book.lbn && (
                      <DetailRow label="LBN">{book.lbn}</DetailRow>
                    )}
                    {/* Amazon page P4 (item 7): "Nr. 14 në Librari · Nr. 1 në
                        Romancë", each place a link to that list in Libraria. */}
                    {rankLine.length > 0 && (
                      <DetailRow label={RANK_DETAIL_LABEL}>
                        <span data-rank-line="">
                          {rankLine.map((part, index) => (
                            <Fragment key={part.category ?? ""}>
                              {index > 0 && " · "}
                              {rankNumberText(part.rank)} në{" "}
                              <Link href={part.href} className={INLINE_LINK_CLASSES}>
                                {part.label}
                              </Link>
                            </Fragment>
                          ))}
                        </span>
                      </DetailRow>
                    )}
                    {reviewCount > 0 && (
                      <DetailRow label="Vlerësimet">
                        <a href="#vleresimet" className="focus-ring inline-flex items-center gap-2 rounded-sm">
                          <StarRating rating={averageRating} />
                          <span>
                            {ratingText} <span className="underline underline-offset-2">({reviewCount})</span>
                          </span>
                        </a>
                      </DetailRow>
                    )}
                  </dl>
                </section>
              </>
            ),
          },
        ]}
      />
    </main>
    {stickyAction && (
      <StickyBuyBar targetId="blerja" title={book.title} price={sale ? <SalePriceCompact sale={sale} percent={false} /> : formattedPrice}>
        {stickyAction}
      </StickyBuyBar>
    )}
    </div>
  );
}

// REDESIGN STEP 3 -> P1 (design B, 2026-11-10): shared classes for this
// page. Plain section headings with a thin rule above each section; links
// inside sentences underlined at rest (C1).
// DR1 fix 4: the serif section heading, as the dashboard h2.
// fs1 a (Amazon sizes): headings 21px bold, one sans font.
// BOOK PAGE (2026-12-11): the site's serif again -- the page reads as part
// of the editorial site, not a generic shop. BOOK TABS: the headings inside
// a tab (what is bought with it, the series, the shelf); the tab names the
// rest.
const SECTION_HEADING = "font-serif text-[1.5rem] leading-tight font-normal text-foreground md:text-[1.75rem]";
const ADD_BOTH_BTN =
  "focus-ring inline-flex min-h-12 w-full items-center justify-center rounded-control bg-accent px-6 text-base font-semibold text-accent-foreground transition-[filter] hover:brightness-95 md:w-auto";

// Amazon page P5 (item 10): one book of "Blihen shpesh bashkë" -- cover,
// a tick, the label ("Ky libër" or the title) and the price. This book
// is not a link (the reader is on it); the other opens its page.
function TogetherItem({
  href,
  title,
  coverUrl,
  authorName,
  label,
  price,
}: {
  href: string | null;
  title: string;
  coverUrl: string | null;
  authorName: string | null;
  label: string;
  price: string;
}) {
  const cover = coverUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={coverUrl}
      alt=""
      loading="lazy"
      decoding="async"
      className="aspect-[5/8] w-full rounded-[3px] object-contain object-bottom drop-shadow-[0_2px_6px_rgba(0,0,0,0.18)]"
    />
  ) : (
    <CoverPlaceholder title={title} authorName={authorName} className="aspect-[5/8] w-full rounded-[3px] shadow-[0_2px_6px_rgba(0,0,0,0.18)]" />
  );
  const text = (
    <span className="mt-1.5 flex items-start gap-1 text-[0.8125rem] leading-snug text-foreground">
      <span aria-hidden="true" className="mt-px inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] bg-primary text-[0.6875rem] leading-none text-primary-foreground">
        ✓
      </span>
      <span>
        {href ? label : <b>{label}</b>}
        <br />
        {price}
      </span>
    </span>
  );
  return (
    <div data-together-item="" className="w-[6.25rem] md:w-[8.125rem]">
      {href ? (
        <Link href={href} className="focus-ring block rounded-[3px] hover:underline">
          {cover}
          {text}
        </Link>
      ) : (
        <>
          {cover}
          {text}
        </>
      )}
    </div>
  );
}
// Item 11 heading (bp16 a, Renato 11-28): today's honest heading
// until patch 5 brings real "readers also bought" data.
const DETAIL_LINK_CLASSES =
  "focus-ring rounded-sm text-foreground underline underline-offset-2 hover:text-primary hover:decoration-2";
const INLINE_LINK_CLASSES =
  "focus-ring rounded-sm font-semibold text-primary underline underline-offset-2 hover:decoration-2";
const BREADCRUMB_LINK_CLASSES =
  "focus-ring inline-flex min-h-11 items-center rounded-sm underline underline-offset-2 hover:text-primary hover:decoration-2";
const NOTICE_CLASSES = "mt-4 max-w-[40rem] rounded-card px-4 py-3 text-sm";
// cv1 b (2026-12-02): the cover is at most 1.6 times as tall as its
// column is wide. BOOK PAGE (2026-12-11): a centred cover up to 15rem
// wide on phones, then 15rem / 19rem hero columns, x 1.6. page.test.ts
// checks the two stay in step.
const COVER_MAX_HEIGHT_CLASSES = "max-h-[24rem] md:max-h-[24rem] lg:max-h-[30.4rem]";
const BOX_NOTE_CLASSES = "text-[0.8125rem] text-muted";
const TILE_ICON_CLASSES = "size-[1.375rem]";
// BD3 patch 4 -> P1: the role after the translator's name.
const TRANSLATOR_ROLE = "(Përkthyes)";

// P1 (Renato 12:47): "EPUB" and "DRM" stay capitals, a little smaller.
// Inside an inline-flex button, wrap "Shkarkoni <Acronym>" in one
// <span>: a bare text node is its own flex item and loses its trailing
// space ("ShkarkoniEPUB").
function Acronym({ children }: { children: string }) {
  return <span className="text-[0.82em] tracking-[0.03em]">{children}</span>;
}

// Item 5: one quick-fact tile -- label, picture, value, left-aligned,
// no frame; five fit across on a computer, the rest behind the arrow.
// BOOK PAGE (2026-12-11): as a book store's facts row -- the label in
// small capitals, the picture, the value -- centred, a hairline between.
function DetailTile({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div
      data-tile=""
      className="flex w-[7.5rem] flex-none snap-start flex-col items-center border-r border-border px-3 text-center last:border-r-0 md:w-auto md:min-w-[6.5rem] md:flex-1"
    >
      <dt className="text-[0.6875rem] font-semibold tracking-[0.1em] text-muted uppercase">{label}</dt>
      <dd className="flex flex-col items-center">
        <span aria-hidden="true" className="my-2 text-accent">
          {icon}
        </span>
        <span className="text-[0.9375rem] leading-snug font-semibold text-foreground">{children}</span>
      </dd>
    </div>
  );
}

// Item 6: one "Label: value" line in the full-width details list (two
// columns: the labels, then the values in line with the title).
// BOOK PAGE (2026-12-11): one row of the details card -- the label left,
// muted; the value right; a hairline under each row.
function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border py-3 last:border-b-0 md:[&:nth-last-child(2):nth-child(odd)]:border-b-0">
      <dt className="shrink-0 text-muted">{label}:</dt>{" "}
      <dd className="min-w-0 text-right font-medium text-foreground">{children}</dd>
    </div>
  );
}

// P1 (design B): the author's own links as icons (Instagram, Facebook,
// else a globe), named for screen readers.
function penNameLinkName(link: string): string {
  const kind = penNameLinkKind(link);
  if (kind === "instagram") return `Instagram: ${penNameLinkLabel(link)}`;
  if (kind === "facebook") return `Facebook: ${penNameLinkLabel(link)}`;
  return penNameLinkLabel(link);
}

function PenNameLinkIcon({ link }: { link: string }) {
  const kind = penNameLinkKind(link);
  const className = "size-5";
  return (
    <span aria-hidden="true">
      {kind === "instagram" ? (
        <IconInstagram className={className} />
      ) : kind === "facebook" ? (
        <IconFacebook className={className} />
      ) : (
        <IconGlobe className={className} />
      )}
    </span>
  );
}

// REDESIGN STEP 3 (B5): the author page's own follow/unfollow actions,
// unchanged, plus a refresh of this book page so the button shows the
// new state at once (those actions only refresh the author's page).
// Only rendered for a signed-in reader who is not the author.
// PEN-NAMES-1: the id is the book's pen name id.
async function followAuthorFromBook(penNameId: string, bookId: string) {
  "use server";
  await followPenName(penNameId);
  revalidatePath(`/libra/${bookId}`);
}

async function unfollowAuthorFromBook(penNameId: string, bookId: string) {
  "use server";
  await unfollowPenName(penNameId);
  revalidatePath(`/libra/${bookId}`);
}

// PAID-CHECKOUT-SURFACE-1: the one reader-facing sentence for a paid book
// while paid checkout is closed. Deliberately says nothing about why.

// REDESIGN STEP 3 (P2) -> P1 (design B): full-width pills inside the
// price box -- the main one filled, the secondary one outlined under it,
// save for later as a quiet text button. DR1 fix 3 (Q1 a): the main one
// is dark green, as gold stays for dark green areas only.
// fs1 a (Amazon sizes): box buttons 32px tall on a computer, 44px on
// phones.
// BOOK PAGE (2026-12-11): one size on every screen -- 48px, the main one
// semibold vermilion, the second outlined in ink.
const PRIMARY_ACTION_CLASSES =
  "focus-ring inline-flex min-h-12 w-full items-center justify-center rounded-control bg-accent px-5 py-2.5 text-center text-base font-semibold text-accent-foreground transition-[filter] hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50";
const SECONDARY_ACTION_CLASSES =
  "focus-ring inline-flex min-h-12 w-full items-center justify-center rounded-control border border-foreground/80 bg-surface px-4 py-2.5 text-center text-base font-medium text-foreground transition-colors hover:bg-foreground hover:text-background";
// Item 28: the sample button under the cover (175px on a computer,
// full width on phones).
// BOOK PAGE (2026-12-11): a pill under the cover.
const UNDER_COVER_SAMPLE_CLASSES =
  "focus-ring inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-full border border-foreground/70 bg-surface/85 px-6 text-center text-sm font-semibold text-foreground backdrop-blur transition-colors hover:bg-foreground hover:text-background";
// Item 29: the round share / heart buttons on the cover.
// P1 audit note 1: on phones the 30px circle gets an invisible 44px tap
// area around it (nothing changes on screen).
const COVER_ICON_CLASSES =
  "focus-ring relative flex size-[1.875rem] items-center justify-center rounded-full bg-surface text-foreground shadow-[0_1px_4px_rgba(0,0,0,0.25)] before:absolute before:-inset-[0.4375rem] before:rounded-full before:content-[''] hover:bg-surface-hover md:size-[2.625rem] md:before:hidden";
const COVER_ICON_SVG_CLASSES = "size-[0.9375rem] md:size-5";
const WISHLIST_ADD_LABEL = "Ruaje për më vonë";
const WISHLIST_REMOVE_LABEL = "Hiqe nga Lista e dëshirave";
// Item 4: Follow under the cover (99px pill) and on phones.
const FOLLOW_BOX_CLASSES =
  "focus-ring inline-flex min-h-8 w-[6.1875rem] items-center justify-center rounded-full border border-foreground bg-surface text-sm font-medium text-foreground transition-colors hover:bg-surface-hover";
const FOLLOW_SMALL_CLASSES =
  "focus-ring inline-flex min-h-11 items-center justify-center rounded-control border border-foreground bg-surface px-3.5 text-[0.8125rem] font-medium text-foreground transition-colors hover:bg-surface-hover";
// DR1 fix 3 (Q2 a): dark green fill, still unlike the outlined "Po e ndiqni".
const FOLLOW_PILL_CLASSES =
  "focus-ring inline-flex items-center justify-center rounded-control bg-primary px-5 py-1.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover";
const FOLLOWING_PILL_CLASSES =
  "focus-ring inline-flex items-center justify-center rounded-control border border-primary px-4 py-1.5 text-sm font-semibold text-primary transition-colors hover:bg-surface-hover";
// P3 (design r7): the outlined pills in the reviews block, 32px tall
// (44px on phones), like the box's buttons.
const REVIEW_PILL_CLASSES =
  "focus-ring inline-flex min-h-11 items-center justify-center rounded-control border border-foreground/80 bg-surface px-5 text-sm font-semibold text-foreground transition-colors hover:bg-foreground hover:text-background";
const STATUS_PILL_CLASSES = "rounded-[8px] bg-surface-hover px-3 py-2.5 text-center text-sm font-medium";
const PREORDER_BADGE_CLASSES =
  "inline-block rounded-[3px] border border-accent bg-accent-tint px-2.5 py-1 text-sm font-semibold text-[#9a2a16]";

// BD16 P4 ("Më njofto", plan §1 and D8): a pre-order's panel for readers.
// No buy, free or wishlist form; a signed-out visitor is asked to sign in
// and comes back to this page.
function PreorderPanel({
  bookId,
  signedIn,
  notifyOn,
}: {
  bookId: string;
  signedIn: boolean;
  notifyOn: boolean;
}) {
  if (!signedIn) {
    return (
      <div className="flex flex-col gap-2.5">
        <Link href={`/login?next=/libra/${bookId}`} className={PRIMARY_ACTION_CLASSES}>
          {NOTIFY_SIGN_IN_LABEL}
        </Link>
        <p className="text-xs text-muted">{NOTIFY_HELP}</p>
      </div>
    );
  }
  if (notifyOn) {
    return (
      <div className="flex flex-col gap-2.5">
        <span className={STATUS_PILL_CLASSES}>{NOTIFY_ON_NOTICE}</span>
        <form action={removePreorderNotice.bind(null, bookId, "book")}>
          <button type="submit" className={SECONDARY_ACTION_CLASSES}>
            {NOTIFY_REMOVE_LABEL}
          </button>
        </form>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2.5">
      <form action={notifyMeWhenOut.bind(null, bookId)}>
        <button type="submit" className={PRIMARY_ACTION_CLASSES}>
          {NOTIFY_ME_LABEL}
        </button>
      </form>
      <p className="text-xs text-muted">{NOTIFY_HELP}</p>
    </div>
  );
}

// ============================================================
// Purchase / ownership action, by state -- see resolveBookPurchaseState
// (src/lib/book-purchase.ts) for the pure classification this switches
// on. Every form/link below binds the exact same server actions that
// existed before this pass (buyBook, getFreeBook) -- no purchase
// business logic changes here, only which of these five branches
// renders and how it's styled. REDESIGN STEP 3: Read sample moved out
// of this panel to under the cover (shown by the same showSample rule).
// ============================================================

function PurchasePanel({
  state,
  bookId,
  inCart,
  downloadNote,
  readSlot,
  saleOn,
  linkCode,
}: {
  readSlot: React.ReactNode;
  // X4: the code from a ?kodi= link, already cleaned (or null).
  linkCode: string | null;
  // P7 bp13 a: no promo code while a sale is on.
  saleOn: boolean;
  state: BookPurchaseState;
  bookId: string;
  inCart: boolean;
  // DOWNLOADS-1: the buyer's line under Download EPUB ("owned" only).
  downloadNote: string | null;
  // Amazon page (items 28, 29): the sample now sits under the cover and
  // save-for-later is the heart on the cover, so neither is in here.
}) {

  if (state === "author") {
    return (
      <div className="flex flex-col gap-2.5">
        <span className="text-sm text-muted">Ky është libri juaj</span>
        <Link href={editorPath(bookId, "details")} className={PRIMARY_ACTION_CLASSES}>
          Menaxho librin
        </Link>
        <a href={`/api/books/${bookId}/download`} className={SECONDARY_ACTION_CLASSES}>
          <span>
            Shkarko <Acronym>EPUB</Acronym>
          </span>
        </a>
      </div>
    );
  }

  if (state === "owned") {
    return (
      <div className="flex flex-col gap-2.5">
        <span className={STATUS_PILL_CLASSES}>Ky libër është i juaji</span>
        {readSlot}
        <a href={`/api/books/${bookId}/download`} className={SECONDARY_ACTION_CLASSES}>
          <span>
            Shkarko <Acronym>EPUB</Acronym>
          </span>
        </a>
        {downloadNote && <p className="text-xs text-muted">{downloadNote}</p>}
        {/* D13 2a / BD4: the sharing reminder next to Download. */}
        <p className="text-xs text-muted">{SHARING_REMINDER}</p>
        {/* TRUST PACK (item 5, 1. a): the reader help page, next to Download. */}
        <Link href="/ndihme/leximi" className="w-fit text-xs text-muted underline underline-offset-2 hover:text-foreground">
          Si ta lexoni librin
        </Link>
      </div>
    );
  }

  // ALL-WIRING-2: a book with no authored ALL price renders NEITHER
  // acquisition form -- no buy form, no free-acquisition form, and not
  // the logged-out "Log in to buy" / "Log in to get this book" links
  // either, since both are promises the page cannot keep. Placed before
  // every other unowned branch so no later ternary can fall through to
  // a purchase control. Read Sample still shows (under the cover), and
  // so does the heart on the cover for a signed-in reader: saving a book
  // for later is exactly the right thing to offer when it is not yet
  // obtainable.
  if (state === "anonymous-unavailable") {
    return (
      <div className="flex flex-col gap-2.5">
        <span className={`${STATUS_PILL_CLASSES} text-muted`}>Nuk mund të blihet tani</span>
      </div>
    );
  }

  if (state === "unavailable-unowned") {
    return (
      <div className="flex flex-col gap-2.5">
        <span className={`${STATUS_PILL_CLASSES} text-muted`}>Nuk mund të blihet tani</span>
      </div>
    );
  }

  // PAID-CHECKOUT-SURFACE-1: a paid book while paid checkout is closed.
  // The price stays visible above; here there is one neutral notice that
  // is not a control and names no provider, variable or reason, and none
  // of "Log in to buy", the promo field, the Buy form or any resume
  // surface. Save-for-later (signed-in only, as before) and the sample
  // remain.
  if (state === "anonymous-paid-checkout-closed" || state === "paid-unowned-checkout-closed") {
    return (
      <div className="flex flex-col gap-2.5">
        {/* CART (c1 a): the cart replaces the "can't be bought yet"
            notice; card payment itself opens later. */}
        {<CartButtons state={state} bookId={bookId} inCart={inCart} primary />}
        <p data-checkout-unavailable-notice="" className="text-center text-[0.8125rem] text-muted">
          {CARD_PAYMENT_SOON_LINE}
        </p>
      </div>
    );
  }

  if (state === "anonymous-paid" || state === "anonymous-free") {
    // X4 (x4s2 a): sign-in brings a code link's visitor back with the
    // code still in the address, so the box opens filled.
    const codeForLogin = state === "anonymous-paid" ? linkCode : null;
    return (
      <div className="flex flex-col gap-2.5">
        <Link href={codeForLogin ? `/login?next=${encodeURIComponent(discountLinkPath(bookId, codeForLogin))}` : `/login?next=/libra/${bookId}`} className={PRIMARY_ACTION_CLASSES}>
          {state === "anonymous-free" ? "Merre falas" : "Blej librin"}
        </Link>
        {codeForLogin && (
          <p data-discount-link-note="" className="text-center text-[0.8125rem] text-muted">
            {saleOn ? discountLinkSaleLine(codeForLogin) : discountLinkSignedOutLine(codeForLogin)}
          </p>
        )}
        {state === "anonymous-paid" && <CartButtons state={state} bookId={bookId} inCart={inCart} primary={false} />}
      </div>
    );
  }

  // free-unowned / paid-unowned: a real reader, not the author, doesn't
  // already own it -- the only two states where a purchase/acquisition
  // form applies (save-for-later is the heart on the cover).
  return (
    <div className="flex flex-col gap-2.5">
      {state === "free-unowned" ? (
        <form action={getFreeBook.bind(null, bookId)}>
          <button type="submit" className={PRIMARY_ACTION_CLASSES}>
            Merre falas
          </button>
        </form>
      ) : (
        <form action={buyBook.bind(null, bookId)} className="flex flex-col gap-2">
          <button type="submit" className={PRIMARY_ACTION_CLASSES}>
            Blej librin
          </button>
          {/* X4 (x4s1 a): a code link during a sale gets one line;
              the box stays hidden (P7 bp13 a). */}
          {saleOn && linkCode && (
            <p data-discount-link-note="" className="text-center text-[0.8125rem] text-muted">
              {discountLinkSaleLine(linkCode)}
            </p>
          )}
          {!saleOn && <details className="group text-left text-[0.8125rem]" open={linkCode ? true : undefined}>
            <summary className="focus-ring inline-flex min-h-11 cursor-pointer items-center rounded-sm text-muted underline underline-offset-2">
              Keni një kod promocional?
            </summary>
            <input
              name="code"
              type="text"
              defaultValue={linkCode ?? undefined}
              aria-label="Kodi promocional (opsional)"
              placeholder="Kodi promocional"
              className="focus-ring mt-1 w-full rounded-[8px] border border-control bg-surface px-3 py-2 text-sm"
            />
          </details>}
        </form>
      )}
      {state === "paid-unowned" && <CartButtons state={state} bookId={bookId} inCart={inCart} primary={false} />}

    </div>
  );
}

// CART (Renato 2026-11-25, item 32; c2 a, g1 a, g4 a; pictures r2):
// Add to cart and Gift, on a paid book for anyone but its author (the
// panel never renders these for the author, an owner, a free, unpriced
// or pre-order book). A signed-out visitor is sent to sign in first.
function CartButtons({
  state,
  bookId,
  inCart,
  primary,
}: {
  state: BookPurchaseState;
  bookId: string;
  inCart: boolean;
  primary: boolean;
}) {
  const signedOut = state === "anonymous-paid" || state === "anonymous-paid-checkout-closed";
  const loginHref = `/login?next=/libra/${bookId}`;
  const mainClasses = primary ? PRIMARY_ACTION_CLASSES : SECONDARY_ACTION_CLASSES;
  return (
    <>
      {signedOut ? (
        <Link href={loginHref} className={mainClasses}>
          {ADD_TO_CART_LABEL}
        </Link>
      ) : inCart ? (
        <Link href="/shporta" className={mainClasses}>
          {IN_CART_LABEL}
        </Link>
      ) : (
        <form action={addToCart.bind(null, bookId)}>
          <button type="submit" className={mainClasses}>
            {ADD_TO_CART_LABEL}
          </button>
        </form>
      )}
      <Link href={signedOut ? loginHref : `/libra/${bookId}/dhurate`} className={SECONDARY_ACTION_CLASSES}>
        {GIFT_LABEL}
      </Link>
    </>
  );
}
