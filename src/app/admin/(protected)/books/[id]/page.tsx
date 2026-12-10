import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { earlierFileLine, readEarlierBookFiles } from "@/lib/book-file-versions";
import { roleHasPermission } from "@/lib/staff-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolvePublicAuthorName } from "@/lib/author-name";
import { formatTimestampAsDate } from "@/lib/book-detail-dates";
import { takedownReasonForReport, takedownReasonLabel } from "@/lib/takedown-reasons";
import {
  BUYER_FILE_ONLY_HISTORY_LABEL,
  GRANDFATHERED_HISTORY_LABEL,
  REVIEW_STATUS_LABELS,
  type BookReviewStatus,
} from "@/lib/book-review-copy";
import { Alert } from "@/components/ui/alert";
import { CoverPlaceholder } from "@/components/cover-placeholder";
import type { Metadata } from "next";
import { formatActivityTime, formatRelativeTime, formatTodayDate } from "../../../admin-landing-logic";
import {
  adminBookDetailRows,
  describeBookEyebrow,
  isUuid,
  resolveTakedownReport,
  reviewChecklistItems,
} from "../book-admin-logic";
import {
  allowBookAgainAsStaff,
  approveBookReviewAsStaff,
  countBookPagesAsStaff,
  sendBackBookReviewAsStaff,
  setPdEditionAsStaff,
  unpublishBookAsStaff,
} from "../actions";
import { PD_ALREADY_HAVE_NOTE, PD_PREPARED_BY } from "@/lib/pd-editions";
import { UnpublishForm } from "./unpublish-form";
import { SendBackForm } from "./send-back-form";
import { pageErrorMessage, pageSuccessMessage } from "@/lib/page-messages";
import { BookSaleForm } from "@/components/book-sale-form";
import { readSaleState, saleMessageFromAddress, todayInTirana } from "@/lib/book-sale-server";
import { staffEndBookSale, staffSaveBookSale } from "./sale-actions";
import { removeOnlyOnLibrum } from "./only-on-librum-actions";
import { readLibrumAccount } from "@/lib/librum-publisher";
import { editorPath } from "@/lib/book-editor-copy";
import { BOOK_FILE_WORDS_TABLE, pageEstimateFromWords } from "@/lib/page-estimate";
import { descriptionPlainText } from "@/lib/book-description";
import { preorderFinalFileState, preorderFileDueDate, tiranaToday } from "@/lib/preorders";
import {
  LISTING_INTRO,
  LISTING_TOO_LATE_MESSAGE,
  NO_FILE_CHECKLIST_NOTE,
  PREORDER_CHANGES_INTRO,
  PREORDER_UNPUBLISH_NOTE,
  finalFileIntro,
  finalFileReleasesNow,
  finalFileSendBackNote,
  formatStaffDay,
  isListingTooLate,
  listingDateLine,
  preorderCountLine,
  reviewKind,
  slipLine,
  staffFinalFileLine,
  waitingReadersStaffLine,
} from "@/lib/preorder-staff";

export const metadata: Metadata = {
  title: "Book",
};

// Reads the book's live state on every request.
export const dynamic = "force-dynamic";

// ADMIN-2-TAKEDOWN (C), per the mockup's "Book page with Unpublish": the
// book (cover, state, title, author, published date -- no sales count:
// free downloads create purchase rows too), its open reports, its rights
// history, and the Unpublish panel. requireStaff("reports.view") is the
// gate; every read then uses the service-role client, because a staff
// session cannot see drafts (M2). The panel, and both of its actions,
// need reports.resolve. Opened from a report (?report=<id>), the form
// carries that report only when it is an OPEN report of this book.
//
// ADMIN-3-REVIEW (H): when the book is waiting for review, the right
// column opens with "Review this book" -- the file link, the cover, the
// four checks, Approve and publish, and Send back -- for books.review
// staff only (owner, admin); other staff see that it is in review,
// read-only. The left column adds the review history (newest first).
//
// BD15 P5b-2: a LIVE book can be waiting for review too -- its changes
// (book_pending_changes), while it stays on sale. Staff see only what
// changed, the live version beside the new one (Renato 11-04, Q2 a), and
// Approve applies the changes ("Approve changes"). The review is
// approvable only while the waiting row is exactly what was sent.
//
// BD15 P7 (Renato 11-05, Q1-Q4 a): a public-domain book gets the
// "Public-domain edition" box: link it to a work (one from the list, or
// a new one), and the editor mention. Approving a linked draft picks it
// as the work's one public edition; the previous edition goes back to
// its uploader as a draft. A submission staff don't pick is sent back
// with the ready-made note. Staff with books.review only.
//
// BD16 P3 (pre-orders): a pre-order listing (a draft whose review asks
// for a release date) is reviewed like a draft, without the file box
// when it came without a file, and is not approvable once too late
// (LB506; Renato 11-06: no listing approval after the date). A live
// pre-order is reviewed like a live book; its final file comes as a
// waiting change, and approving it on or after the release day releases
// the book (BD15 Q3). The Pre-order box says the dates, the final file's
// state (after a lifted suspension: "send it again", Renato 11-06), the
// date move and the waiting readers' count.
type AdminBook = {
  id: string;
  // LR1 patch 2 (migration 20261125150000): the author's "only on
  // Librum" tick, and when staff took it off (lr2-1 a).
  only_on_librum: boolean;
  only_on_librum_removed_at: string | null;
  title: string;
  status: string;
  price_all: number | null;
  published_at: string | null;
  cover_path: string | null;
  file_path: string | null;
  author_id: string;
  pen_name_id: string | null;
  pen: { name: string } | null;
  // BD3 patch 4 (audit r1, M1): the "Autori origjinal", which readers
  // see as the book's byline. null = none.
  original_author: string | null;
  // X19: the translated work's own title. null = none.
  original_title: string | null;
  description: string;
  is_adult: boolean;
  pd_work_id: string | null;
  pd_editor_credit: boolean;
  // Walkthrough F2: the details staff check (read-only box).
  book_type: string | null;
  categories: string[] | null;
  genre: string | null;
  reading_age_min: number | null;
  edition_number: number | null;
  edition: string | null;
  series_id: string | null;
  series_position: number | null;
  keywords: string | null;
  publisher: string | null;
  isbn: string | null;
  // LBN (migration 20261124190000).
  lbn: string | null;
  // BD16: the pre-order columns (migration 20261106120000).
  release_date: string | null;
  preorder_count: number;
  preorder_slip_used: boolean;
};

type PdWork = { id: string; title: string; original_author: string; picked_book_id: string | null };
type PickedEdition = { id: string; title: string; status: string; pen: { name: string } | null };

type PendingChangeRow = {
  file_path: string | null;
  cover_path: string | null;
  description: string;
  is_adult: boolean;
  original_author: string | null;
};

type LiveChange =
  | { key: "cover"; label: string; before: string | null; after: string | null }
  | { key: "file"; label: string }
  | { key: "text"; label: string; before: string; after: string };

type OpenReport = { id: string; reason: string; details: string; created_at: string };

type RightsRow = {
  declared_at: string;
  basis: string;
  author_public_name: string;
  pen_name: string | null;
  statement_text: string;
};

type ReviewRow = {
  id: string;
  status: BookReviewStatus;
  grandfathered: boolean;
  buyer_file_only: boolean;
  submitted_at: string;
  decided_at: string | null;
  decided_by: string | null;
  reason: string | null;
  file_path: string | null;
  cover_path: string | null;
  original_author: string | null;
  // P5b-1: the snapshot binds these too (null on old rows).
  description: string | null;
  is_adult: boolean | null;
  // BD16: the release date a pre-order listing asks for (else null).
  release_date: string | null;
};

type ActiveTakedown = {
  reason: string;
  message_to_author: string;
  bundle_ids: string[];
  taken_down_by: string | null;
  taken_down_at: string;
};

const SECTION_CLASSES = "rounded-card border border-border bg-surface p-5";
const SECTION_HEADING_CLASSES = "mb-2.5 font-serif text-[1.375rem] font-bold text-primary";

export default async function AdminBookPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ report?: string | string[]; error?: string; success?: string; oferta?: string }>;
}) {
  const { role } = await requireStaff("reports.view");
  const canResolve = roleHasPermission(role, "reports.resolve");
  const canReview = roleHasPermission(role, "books.review");
  const canFeature = roleHasPermission(role, "catalog.feature");

  const { id } = await params;
  const { report: reportParam, error: rawError, success: rawSuccess, oferta: rawSale } = await searchParams;
  const error = pageErrorMessage(rawError);
  const success = pageSuccessMessage(rawSuccess);
  if (!isUuid(id)) notFound();

  const admin = createAdminClient();
  const { data: book } = await admin
    .from("books")
    .select("id, title, status, price_all, published_at, cover_path, file_path, author_id, pen_name_id, pen:pen_names!books_pen_name_id_fkey(name), original_author, original_title, description, is_adult, pd_work_id, pd_editor_credit, book_type, categories, genre, reading_age_min, edition_number, edition, series_id, series_position, keywords, publisher, isbn, lbn, release_date, preorder_count, preorder_slip_used, only_on_librum, only_on_librum_removed_at")
    .eq("id", id)
    .maybeSingle<AdminBook>();
  if (!book) notFound();
  // P7: read as the signed-in staff member (the function checks
  // catalog.feature itself); null shows no box.
  const saleShown = canFeature && book.status === "published" && typeof book.price_all === "number" && book.price_all > 0;
  // sp1 a (Renato 12-04): a Librum book's sale is set and ended only in
  // the Librum editor (Pricing tab), so this page shows a link there in
  // place of the staff sale box. If the Librum account can't be read,
  // neither shows (fails closed; staffSaveBookSale refuses too).
  const librumAccount = saleShown ? await readLibrumAccount(admin) : null;
  const librumBook = librumAccount?.kind === "present" && librumAccount.profileId === book.author_id;
  const saleState =
    saleShown && librumAccount?.kind !== "unavailable" && !librumBook
      ? await readSaleState(await createClient(), "staff_book_sale_state", book.id)
      : null;

  const [profileResult, reportsResult, rightsResult, takedownResult, bundlesResult, reviewsResult, suspensionResult, aiResult, seriesResult, contributorsResult] = await Promise.all([
    admin
      .from("profiles")
      .select("display_name, public_author_name")
      .eq("id", book.author_id)
      .maybeSingle<{ display_name: string | null; public_author_name: string | null }>(),
    admin
      .from("book_reports")
      .select("id, reason, details, created_at")
      .eq("book_id", book.id)
      .eq("status", "open")
      .order("created_at", { ascending: true })
      .returns<OpenReport[]>(),
    admin
      .from("book_rights_declarations")
      .select("declared_at, basis, author_public_name, pen_name, statement_text")
      .eq("book_id", book.id)
      .order("declared_at", { ascending: false })
      .returns<RightsRow[]>(),
    admin
      .from("book_takedowns")
      .select("reason, message_to_author, bundle_ids, taken_down_by, taken_down_at")
      .eq("book_id", book.id)
      .is("lifted_at", null)
      .maybeSingle<ActiveTakedown>(),
    admin
      .from("bundle_books")
      .select("bundle_id, bundles!inner(title, status)")
      .eq("book_id", book.id)
      .eq("bundles.status", "published")
      .returns<{ bundle_id: string; bundles: { title: string; status: string } }[]>(),
    admin
      .from("book_reviews")
      .select("id, status, grandfathered, buyer_file_only, submitted_at, decided_at, decided_by, reason, file_path, cover_path, original_author, description, is_adult, release_date")
      .eq("book_id", book.id)
      .order("submitted_at", { ascending: false })
      .returns<ReviewRow[]>(),
    // PEOPLE-2 (N3, Renato's 4b): the "Suspended" badge. Information
    // only: Approve is refused by the database (LB464) either way.
    admin
      .from("account_suspensions")
      .select("id")
      .eq("user_id", book.author_id)
      .is("lifted_at", null)
      .maybeSingle<{ id: string }>(),
    // Walkthrough F1: the author's AI answer (staff only, service role).
    admin
      .from("book_ai_disclosures")
      .select("ai_used")
      .eq("book_id", book.id)
      .maybeSingle<{ ai_used: boolean }>(),
    // Walkthrough F2: the series title and the contributors.
    book.series_id
      ? admin.from("series").select("title").eq("id", book.series_id).maybeSingle<{ title: string }>()
      : Promise.resolve({ data: null, error: null }),
    admin
      .from("book_contributors")
      .select("name, role")
      .eq("book_id", book.id)
      .order("created_at", { ascending: true })
      .returns<{ name: string; role: string }[]>(),
  ]);
  // FV1 (fv2 a): the files buyers got before the current one. null =
  // couldn't be read (the card says so); an empty list shows no card.
  const earlierFiles = await readEarlierBookFiles(admin, { id: book.id, authorId: book.author_id });
  // Upload notes D: the word count of the book's CURRENT file, if any.
  const wordsResult = book.file_path
    ? await admin
        .from(BOOK_FILE_WORDS_TABLE)
        .select("word_count")
        .eq("book_id", book.id)
        .eq("file_path", book.file_path)
        .maybeSingle<{ word_count: number }>()
    : { data: null, error: null };
  for (const [what, result] of [
    ["AI answer", aiResult],
    ["series", seriesResult],
    ["contributors", contributorsResult],
    ["word count", wordsResult],
  ] as const) {
    if (result.error) console.error(`admin book: the ${what} read failed`, { error: result.error });
  }
  const detailRows = adminBookDetailRows({
    book,
    aiUsed: aiResult.error ? undefined : (aiResult.data?.ai_used ?? null),
    // A series id with no row reads as "None" (on delete set null).
    seriesTitle: seriesResult.error ? undefined : (seriesResult.data?.title ?? null),
    contributors: contributorsResult.error ? undefined : (contributorsResult.data ?? []),
  });
  const detailDescription = descriptionPlainText(book.description ?? "").trim();
  if (suspensionResult.error) {
    console.error("admin book: the author suspension read failed", { error: suspensionResult.error });
  }
  const authorSuspended = Boolean(suspensionResult.data);

  const openReports = reportsResult.data ?? [];
  const rights = rightsResult.data ?? [];
  const takedown = takedownResult.data;
  // Fail closed: when the takedown state cannot be read, neither panel
  // is offered (the RPCs would decide on their own anyway).
  const takedownUnknown = Boolean(takedownResult.error);
  const publishedBundleTitles = (bundlesResult.data ?? []).map((row) => row.bundles.title);
  // BD15 F1 (Renato 11-05, D1 b): a book in a published bundle may change
  // like any live book; the review box names the bundle(s). Read live at
  // page load (not when the author sent), published only -- the query's
  // own filter, repeated here. An unreadable membership is said, never
  // shown as "no bundle".
  const reviewBundles = (bundlesResult.data ?? [])
    .filter((row) => row.bundles.status === "published")
    .map((row) => ({ id: row.bundle_id, title: row.bundles.title }));
  const reviewBundlesUnknown = Boolean(bundlesResult.error);
  if (bundlesResult.error) {
    console.error("admin book: the published bundles read failed", { error: bundlesResult.error });
  }
  const reviews = reviewsResult.data ?? [];
  // BD16: a live pre-order's changes are reviewed like a live book's.
  const isPreorder = book.status === "preorder";
  const liveUpdate = book.status === "published" || isPreorder;
  const pendingReview =
    book.status === "draft" || liveUpdate ? (reviews.find((r) => r.status === "pending") ?? null) : null;
  // P5b-2: a live book's waiting changes. Unreadable: not approvable.
  // BD16: a pre-order's too, with or without a review (a final file
  // saved but not sent, e.g. after a lifted suspension).
  let pendingChange: PendingChangeRow | null = null;
  let pendingChangeUnreadable = false;
  if (liveUpdate && (pendingReview || isPreorder)) {
    const { data, error: pendingChangeError } = await admin
      .from("book_pending_changes")
      .select("file_path, cover_path, description, is_adult, original_author")
      .eq("book_id", book.id)
      .maybeSingle<PendingChangeRow>();
    pendingChange = data ?? null;
    pendingChangeUnreadable = Boolean(pendingChangeError);
  }
  // S6 / 6: the pending snapshot must still be the book's current files
  // -- and (BD3 patch 4, 2b) its current original author, which the
  // approval binds to as well. P5b-2: for a live book, its waiting row
  // in all five values (admin_approve_book_review checks the same).
  const pendingIsCurrent =
    pendingReview !== null &&
    (liveUpdate
      ? pendingChange !== null &&
        !pendingChangeUnreadable &&
        pendingReview.file_path === pendingChange.file_path &&
        pendingReview.cover_path === pendingChange.cover_path &&
        (pendingReview.original_author ?? null) === (pendingChange.original_author ?? null) &&
        pendingReview.description === pendingChange.description &&
        pendingReview.is_adult === pendingChange.is_adult
      : pendingReview.file_path === book.file_path &&
        pendingReview.cover_path === book.cover_path &&
        (pendingReview.original_author ?? null) === (book.original_author ?? null) &&
        // BD16: a listing binds its release date too.
        (pendingReview.release_date ?? null) === (book.release_date ?? null));
  // BD16: what the waiting review asks, and the pre-order's dates.
  const today = tiranaToday();
  const kind = pendingReview
    ? reviewKind({
        bookStatus: book.status,
        bookFilePath: book.file_path,
        reviewFilePath: pendingReview.file_path,
        reviewReleaseDate: pendingReview.release_date,
      })
    : null;
  const reviewHasFile = pendingReview !== null && pendingReview.file_path !== null;
  const listingTooLate =
    kind === "listing" && pendingReview?.release_date
      ? isListingTooLate({ releaseDate: pendingReview.release_date, hasFile: reviewHasFile, today })
      : false;
  const finalFileState = isPreorder
    ? preorderFinalFileState({
        bookFilePath: book.file_path,
        pendingFilePath: pendingChange?.file_path ?? null,
        inReview: reviewHasFile,
      })
    : null;
  let waitingReaders: number | null = null;
  if (isPreorder) {
    const { count, error: waitingError } = await admin
      .from("preorder_notify_requests")
      .select("book_id", { count: "exact", head: true })
      .eq("book_id", book.id)
      .is("notified_at", null)
      .is("book_cancelled_at", null);
    if (waitingError) console.error("admin book: the waiting readers count failed", { code: waitingError.code ?? null });
    waitingReaders = waitingError ? null : (count ?? 0);
  }
  // Only what changed, live beside new (Q2 a).
  const coverUrlOf = (path: string | null) =>
    path ? admin.storage.from("covers").getPublicUrl(path).data.publicUrl : null;
  const liveChanges: LiveChange[] = [];
  if (liveUpdate && pendingReview) {
    if (pendingReview.cover_path !== book.cover_path) {
      liveChanges.push({
        key: "cover",
        label: "Cover",
        before: coverUrlOf(book.cover_path),
        after: coverUrlOf(pendingReview.cover_path),
      });
    }
    if (pendingReview.file_path !== book.file_path) {
      liveChanges.push({ key: "file", label: book.file_path === null ? "Final book file" : "Book file" });
    }
    if (pendingReview.description !== null && pendingReview.description !== book.description) {
      liveChanges.push({
        key: "text",
        label: "Description",
        before: descriptionPlainText(book.description),
        after: descriptionPlainText(pendingReview.description),
      });
    }
    if (pendingReview.is_adult !== null && pendingReview.is_adult !== book.is_adult) {
      liveChanges.push({
        key: "text",
        label: "18+ label",
        before: book.is_adult ? "Yes" : "No",
        after: pendingReview.is_adult ? "Yes" : "No",
      });
    }
    if ((pendingReview.original_author ?? null) !== (book.original_author ?? null)) {
      liveChanges.push({
        key: "text",
        label: "Original author",
        before: book.original_author ?? "None",
        after: pendingReview.original_author ?? "None",
      });
    }
  }
  // BD15 P7: the public-domain edition box. The latest rights choice says
  // whether the book is public domain; the work, its picked edition and
  // (for a draft) the works to link to are read only for such a book.
  const isPdBook = Boolean(book.pd_work_id) || (!rightsResult.error && rights[0]?.basis === "public_domain");
  let pdWork: PdWork | null = null;
  let pickedEdition: PickedEdition | null = null;
  let pdWorks: PdWork[] = [];
  let pdUnreadable = false;
  if (isPdBook) {
    const [workResult, worksResult] = await Promise.all([
      book.pd_work_id
        ? admin
            .from("pd_works")
            .select("id, title, original_author, picked_book_id")
            .eq("id", book.pd_work_id)
            .maybeSingle<PdWork>()
        : Promise.resolve({ data: null, error: null }),
      book.status === "draft"
        ? admin
            .from("pd_works")
            .select("id, title, original_author, picked_book_id")
            .order("title", { ascending: true })
            .limit(500)
            .returns<PdWork[]>()
        : Promise.resolve({ data: [] as PdWork[], error: null }),
    ]);
    pdWork = workResult.data ?? null;
    pdWorks = worksResult.data ?? [];
    pdUnreadable = Boolean(workResult.error || worksResult.error || (book.pd_work_id && !pdWork));
    if (pdWork?.picked_book_id && pdWork.picked_book_id !== book.id) {
      const { data, error: pickedError } = await admin
        .from("books")
        .select("id, title, status, pen:pen_names!books_pen_name_id_fkey(name)")
        .eq("id", pdWork.picked_book_id)
        .maybeSingle<PickedEdition>();
      pickedEdition = data ?? null;
      if (pickedError) pdUnreadable = true;
    }
  }
  const isPickedHere = pdWork !== null && pdWork.picked_book_id === book.id;
  // Q3 a: the work already has another live edition.
  const otherLiveEdition = pickedEdition !== null && pickedEdition.status === "published" ? pickedEdition : null;

  const deciderIds = Array.from(new Set(reviews.map((r) => r.decided_by).filter((v): v is string => !!v)));
  const decidersResult =
    deciderIds.length > 0
      ? await admin.from("profiles").select("id, display_name").in("id", deciderIds).returns<{ id: string; display_name: string | null }[]>()
      : { data: [] as { id: string; display_name: string | null }[] };
  const deciderName = new Map((decidersResult.data ?? []).map((p) => [p.id, p.display_name ?? "a staff member"]));

  const [takenByResult, takenDownBundlesResult] = takedown
    ? await Promise.all([
        takedown.taken_down_by
          ? admin
              .from("profiles")
              .select("display_name")
              .eq("id", takedown.taken_down_by)
              .maybeSingle<{ display_name: string | null }>()
          : Promise.resolve({ data: null }),
        takedown.bundle_ids.length > 0
          ? admin.from("bundles").select("id, title").in("id", takedown.bundle_ids).returns<{ id: string; title: string }[]>()
          : Promise.resolve({ data: [] as { id: string; title: string }[] }),
      ])
    : [null, null];
  const takenByName = takenByResult?.data?.display_name ?? "a former staff member";
  const takenDownBundleTitles = (() => {
    const titleById = new Map((takenDownBundlesResult?.data ?? []).map((b) => [b.id, b.title]));
    return (takedown?.bundle_ids ?? []).map((bundleId) => titleById.get(bundleId)).filter((t): t is string => !!t);
  })();

  // As reports/[id] does: the public name the book carries (its pen
  // name), and the account's own name when it differs.
  const profile = profileResult.data;
  const publicName = book.pen?.name ?? resolvePublicAuthorName(profile) ?? "Unknown author";
  const accountName = profile?.display_name ?? null;

  const formReport = resolveTakedownReport(reportParam, openReports);
  const coverUrl = book.cover_path ? admin.storage.from("covers").getPublicUrl(book.cover_path).data.publicUrl : null;
  const now = new Date();

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-wrap items-start gap-6 px-4 py-6 sm:px-6 md:px-10 md:py-9">
      <div className="flex min-w-0 flex-[3_1_420px] flex-col gap-5">
        <Link
          href="/admin/books"
          className="focus-ring inline-flex min-h-11 items-center self-start rounded-sm text-sm text-primary underline underline-offset-2 hover:decoration-2"
        >
          &larr; All books
        </Link>

        {error && <Alert variant="error">{error}</Alert>}
        {success && <Alert variant="success">{success}</Alert>}

        <div className="flex gap-4 sm:gap-5">
          {coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={coverUrl} alt="" className="aspect-[5/8] w-20 shrink-0 rounded-[3px] object-contain object-bottom sm:w-24" />
          ) : (
            <CoverPlaceholder title={book.title} authorName={publicName} className="aspect-[5/8] w-20 shrink-0 rounded-[3px] sm:w-24" />
          )}
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-[0.14em] text-accent uppercase md:text-[0.8125rem]">
              {describeBookEyebrow(book, Boolean(takedown), pendingReview !== null)}
            </p>
            {authorSuspended && (
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3">
                <span className="rounded-[3px] bg-[#f6e3df] px-2 py-1 text-xs font-bold tracking-wide text-[#8e2a1e] uppercase">
                  Suspended
                </span>
                <Link
                  href={`/admin/people/${book.author_id}`}
                  className="focus-ring inline-flex min-h-11 items-center text-sm underline underline-offset-2"
                >
                  Open the author&apos;s account
                </Link>
              </p>
            )}
            <h1 className="mt-1.5 mb-1 font-serif text-[1.75rem] leading-tight font-bold break-words text-primary md:text-[2.125rem]">
              {book.title}
            </h1>
            <p className="text-[0.9375rem]">
              by {publicName}
              {book.published_at && ` · published ${formatTimestampAsDate(book.published_at)}`}
            </p>
            {accountName && accountName !== publicName && (
              <p className="mt-0.5 text-sm text-muted">Account name: {accountName}</p>
            )}
            {/* BD3 patch 4 (audit r1, M1): readers see this name as the
                book's author, on every card and in every download. */}
            {book.original_author && (
              <p className="mt-0.5 text-sm">
                <span className="font-semibold">Original author (readers see this as the byline):</span>{" "}
                {book.original_author}
              </p>
            )}
            {/* X19 (x19s1 b): shows at once on a live book, so staff see
                the current one here (it never waits under What changed). */}
            {book.original_title && (
              <p className="mt-0.5 text-sm">
                <span className="font-semibold">Original title:</span> {book.original_title}
              </p>
            )}
            {(book.status === "published" || isPreorder) && (
              <Link href={`/libra/${book.id}`} className="mt-1 inline-flex min-h-11 items-center text-sm text-primary underline">
                View public book page
              </Link>
            )}
          </div>
        </div>

        {isPreorder && book.release_date && finalFileState && (
          <section aria-labelledby="book-preorder" className={SECTION_CLASSES}>
            <h2 id="book-preorder" className={SECTION_HEADING_CLASSES}>
              Pre-order
            </h2>
            <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
              <div className="contents">
                <dt className="font-semibold">Comes out</dt>
                <dd>{formatStaffDay(book.release_date)}, at about 08:00 Tirana time</dd>
              </div>
              <div className="contents">
                <dt className="font-semibold">Final file due</dt>
                <dd>{formatStaffDay(preorderFileDueDate(book.release_date))}</dd>
              </div>
              <div className="contents">
                <dt className="font-semibold">Final file</dt>
                <dd className={pendingChangeUnreadable ? "break-words text-red-700" : "break-words"}>
                  {pendingChangeUnreadable
                    ? "Couldn’t load the waiting changes."
                    : staffFinalFileLine(finalFileState, book.release_date, today)}
                </dd>
              </div>
              <div className="contents">
                <dt className="font-semibold">Date move</dt>
                <dd>{slipLine(book.preorder_slip_used)}</dd>
              </div>
              <div className="contents">
                <dt className="font-semibold">Readers waiting</dt>
                <dd className={waitingReaders === null ? "text-red-700" : undefined}>{waitingReadersStaffLine(waitingReaders)}</dd>
              </div>
            </dl>
            <p className="mt-2.5 text-sm text-muted">{preorderCountLine(book.preorder_count)}</p>
          </section>
        )}

        <section aria-labelledby="book-details" className={SECTION_CLASSES}>
          <h2 id="book-details" className={SECTION_HEADING_CLASSES}>
            Book details
          </h2>
          {liveUpdate && pendingReview && (
            <p className="mb-2.5 text-sm text-muted">
              What readers see now. The waiting changes are under What changed.
            </p>
          )}
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
            {detailRows.map((row) => (
              <div key={row.label} className="contents">
                <dt className="font-semibold">{row.label}</dt>
                <dd className={row.unreadable ? "break-words text-red-700" : "break-words"}>{row.value}</dd>
              </div>
            ))}
            <div className="contents">
              <dt className="font-semibold">Description</dt>
              <dd className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words">
                {detailDescription || "None"}
              </dd>
            </div>
          </dl>
        </section>

        {/* LR1 patch 2 (lr1-1 c, lr2-1 a): the author's "only on Librum"
            tick. Staff with catalog.feature take it off; the author can't
            tick it again. Never on a public-domain edition (a free classic
            never qualifies). */}
        {/* P7 (bp12 b, sp5 a, sp9 a): staff set or end a sale on a live
            paid book (catalog.feature: owner and admin). */}
        {saleState && (
          <BookSaleForm
            mode="staff"
            state={saleState}
            today={todayInTirana()}
            saveAction={staffSaveBookSale.bind(null, book.id)}
            endAction={staffEndBookSale.bind(null, book.id)}
            message={saleMessageFromAddress(rawSale, saleState, "en")}
          />
        )}
        {librumBook && (
          <section aria-labelledby="pricing-sale" className={SECTION_CLASSES}>
            <h2 id="pricing-sale" className={SECTION_HEADING_CLASSES}>
              Sale price
            </h2>
            <p className="text-sm text-foreground">
              Librum book: set or end its sale in the{" "}
              <Link
                href={editorPath(book.id, "pricing", "/admin/librum/books")}
                className="focus-ring rounded-sm font-medium text-primary underline underline-offset-2 hover:decoration-2"
              >
                Librum editor &gt; Pricing
              </Link>
              .
            </p>
          </section>
        )}

        {!book.pd_work_id && (
          <section aria-labelledby="book-only-on-librum" className={SECTION_CLASSES}>
            <h2 id="book-only-on-librum" className={SECTION_HEADING_CLASSES}>
              Only on Librum
            </h2>
            {book.only_on_librum ? (
              <div className="flex flex-col gap-3 text-[0.9375rem]">
                <p>The author ticked “Ky libër shitet ekskluzivisht në Librum”. While live, it shows on the Libraria shelf “Libra që i gjeni vetëm në Librum”.</p>
                {canFeature && (
                  <form action={removeOnlyOnLibrum.bind(null, book.id)} className="flex flex-col gap-1.5">
                    <button
                      type="submit"
                      className="focus-ring inline-flex min-h-11 w-fit items-center justify-center rounded-control border border-primary bg-surface px-[1.125rem] text-[0.9375rem] font-semibold text-primary hover:bg-surface-hover"
                    >
                      Remove from the shelf
                    </button>
                    <p className="text-[0.8125rem] text-muted">The author can’t tick it again. Saved in the Audit log.</p>
                  </form>
                )}
              </div>
            ) : book.only_on_librum_removed_at ? (
              <p className="text-[0.9375rem]">
                Removed by staff on {formatTodayDate(book.only_on_librum_removed_at)}. The author can’t tick it again.
              </p>
            ) : (
              <p className="text-[0.9375rem] text-muted">Not ticked by the author.</p>
            )}
          </section>
        )}

        {/* Upload notes D (Renato 11-07, Q2 a): count a file stored before
            the page estimate existed. Shown to reviewers, for a book with a file. */}
        {book.file_path && (
          <section aria-labelledby="book-page-estimate" className={SECTION_CLASSES}>
            <h2 id="book-page-estimate" className={SECTION_HEADING_CLASSES}>
              Page estimate
            </h2>
            <p className="text-sm">
              {wordsResult.error
                ? "Couldn't read the count."
                : wordsResult.data
                  ? `rreth ${pageEstimateFromWords(wordsResult.data.word_count) ?? 0} faqe (${wordsResult.data.word_count.toLocaleString("en-US")} words), shown on the book page.`
                  : "Not counted yet. The book page shows no page estimate."}
            </p>
            {canReview && (
              <form action={countBookPagesAsStaff.bind(null, book.id)} className="mt-3">
                <button
                  type="submit"
                  className="focus-ring inline-flex min-h-11 items-center justify-center rounded-control border border-primary bg-surface px-[1.125rem] text-[0.9375rem] font-semibold text-primary hover:bg-surface-hover"
                >
                  {wordsResult.data ? "Count pages again" : "Count pages"}
                </button>
              </form>
            )}
          </section>
        )}

        {(earlierFiles === null || earlierFiles.length > 0) && (
          <section aria-labelledby="book-earlier-files" className={SECTION_CLASSES}>
            <h2 id="book-earlier-files" className={SECTION_HEADING_CLASSES}>
              Earlier book files
            </h2>
            {earlierFiles === null ? (
              <p className="text-sm text-red-700">Couldn’t load the earlier files.</p>
            ) : (
              <>
                <p className="text-sm text-muted">Files buyers got before the current one. Buyers always get the current file.</p>
                <ul className="mt-3 flex flex-col divide-y divide-border rounded-[3px] border border-border text-sm">
                  {earlierFiles.map((file) => (
                    <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span>{earlierFileLine(file, "en")}</span>
                      {canReview && (
                        <a
                          href={`/admin/books/${book.id}/versions/${file.id}`}
                          className="focus-ring inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2"
                        >
                          Download
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        <section aria-labelledby="book-open-reports" className={SECTION_CLASSES}>
          <h2 id="book-open-reports" className={SECTION_HEADING_CLASSES}>
            {openReports.length === 1 ? "Open report" : "Open reports"}
          </h2>
          {reportsResult.error ? (
            <p className="text-sm text-red-700">Couldn’t load the reports.</p>
          ) : openReports.length === 0 ? (
            <p className="text-sm text-muted">No open reports.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {openReports.map((report) => (
                <li key={report.id} className="border-t border-border pt-3 first:border-t-0 first:pt-0">
                  <p className="text-[0.9375rem] break-words">
                    <strong>{report.reason}:</strong>{" "}
                    {report.details ? `“${report.details}”` : <span className="text-muted">No details given.</span>}
                  </p>
                  <p className="mt-1 text-sm text-muted">From a reader · {formatTodayDate(report.created_at)}</p>
                  <Link
                    href={`/admin/reports/${report.id}`}
                    className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-2"
                  >
                    Open report
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="book-rights-history" className={SECTION_CLASSES}>
          <h2 id="book-rights-history" className={SECTION_HEADING_CLASSES}>
            Rights history
          </h2>
          {rightsResult.error ? (
            <p className="text-sm text-red-700">Couldn’t load the rights history.</p>
          ) : rights.length === 0 ? (
            <p className="text-sm text-muted">No rights statement on record.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {rights.map((row, index) => (
                <li key={`${row.declared_at}-${index}`} className="break-words">
                  {formatActivityTime(row.declared_at)} · {row.pen_name ?? row.author_public_name} chose “{row.statement_text}”
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="book-review-history" className={SECTION_CLASSES}>
          <h2 id="book-review-history" className={SECTION_HEADING_CLASSES}>
            Review history
          </h2>
          {reviewsResult.error ? (
            <p className="text-sm text-red-700">Couldn’t load the review history.</p>
          ) : reviews.length === 0 ? (
            <p className="text-sm text-muted">Never sent for review.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {reviews.map((review) => (
                <li key={review.id} className="break-words">
                  {formatActivityTime(review.decided_at ?? review.submitted_at)} ·{" "}
                  {review.buyer_file_only
                    ? BUYER_FILE_ONLY_HISTORY_LABEL
                    : review.grandfathered
                      ? GRANDFATHERED_HISTORY_LABEL
                      : REVIEW_STATUS_LABELS[review.status]}
                  {review.reason && ` · ${takedownReasonLabel(review.reason)}`}
                  {review.decided_by && ` · by ${deciderName.get(review.decided_by) ?? "a former staff member"}`}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="flex min-w-0 flex-[2_1_340px] flex-col gap-5">
        {reviewsResult.error ? (
          <section aria-labelledby="book-review" className="flex flex-col gap-3 rounded-card border-2 border-primary bg-surface p-5 md:p-6">
            <h2 id="book-review" className="font-serif text-2xl font-bold text-primary">
              Review this book
            </h2>
            <p className="text-sm text-red-700">Couldn’t check whether this book is waiting for review. Please reload the page.</p>
          </section>
        ) : pendingReview ? (
          <section aria-labelledby="book-review" className="flex flex-col gap-4 rounded-card border-2 border-primary bg-surface p-5 md:p-6">
            <h2 id="book-review" className="font-serif text-2xl font-bold text-primary">
              {canReview ? "Review this book" : "In review"}
            </h2>
            <p className="text-[0.9375rem]">
              Sent {formatRelativeTime(pendingReview.submitted_at, now)} by {publicName}.
            </p>
            {kind === "live_changes" && (
              <p className="text-sm text-muted">
                This book is live. These are changes to it; readers keep the current version until you approve them.
              </p>
            )}
            {kind === "preorder_changes" && <p className="text-sm text-muted">{PREORDER_CHANGES_INTRO}</p>}
            {kind === "final_file" && book.release_date && (
              <p className="text-sm font-semibold">{finalFileIntro(book.release_date, today)}</p>
            )}
            {kind === "listing" && pendingReview.release_date && (
              <>
                <p className="text-sm text-muted">{LISTING_INTRO}</p>
                <p className="text-sm font-semibold">{listingDateLine(pendingReview.release_date, reviewHasFile)}</p>
              </>
            )}
            {reviewBundlesUnknown ? (
              <p className="text-sm text-red-700">
                Couldn’t check whether this book is in a published bundle. Please reload the page.
              </p>
            ) : reviewBundles.length > 0 ? (
              <p className="text-sm font-semibold">
                This book is in a published bundle:{" "}
                {reviewBundles.map((bundle, index) => (
                  <span key={bundle.id}>
                    {index > 0 && ", "}
                    <Link
                      href={`/paketa/${bundle.id}`}
                      className="focus-ring rounded-sm text-primary underline underline-offset-2 hover:decoration-2"
                    >
                      {bundle.title}
                    </Link>
                  </span>
                ))}
                . Approved changes reach its buyers too.
              </p>
            ) : null}
            {authorSuspended && (
              <p className="text-sm text-red-700">
                This author&apos;s account is suspended. Approving is refused until the suspension is lifted. Send back
                still works.
              </p>
            )}
            {!canReview ? (
              <p className="text-sm text-muted">Only owners and admins can approve or send back a book.</p>
            ) : !pendingIsCurrent ? (
              <p className="text-sm text-red-700">
                The author changed the file, cover or original author after sending it. They need to send it for review
                again.
              </p>
            ) : (
              <>
                {liveUpdate ? (
                  <div className="flex flex-col gap-3">
                    <h3 className="text-[0.9375rem] font-semibold">What changed</h3>
                    <ul className="flex flex-col gap-4">
                      {liveChanges.map((change) => (
                        <li key={change.label} className="flex flex-col gap-1.5">
                          <p className="text-sm font-semibold">{change.label}</p>
                          {change.key === "cover" ? (
                            <div className="flex flex-wrap gap-4 text-xs text-muted">
                              {[
                                { caption: "Live now", url: change.before },
                                { caption: "New", url: change.after },
                              ].map((side) => (
                                <figure key={side.caption} className="flex flex-col gap-1">
                                  {side.url ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={side.url} alt={`Cover: ${side.caption}`} className="aspect-[5/8] w-16 rounded-[3px] object-contain object-bottom" />
                                  ) : (
                                    <CoverPlaceholder title={book.title} authorName={publicName} className="aspect-[5/8] w-16 rounded-[3px]" />
                                  )}
                                  <figcaption>{side.caption}</figcaption>
                                </figure>
                              ))}
                            </div>
                          ) : change.key === "file" ? (
                            <a
                              href={`/admin/books/${book.id}/file?review=${pendingReview.id}`}
                              className="focus-ring inline-flex min-h-11 items-center self-start text-[0.9375rem] font-semibold text-primary underline underline-offset-2 hover:decoration-2"
                            >
                              Open the new book file
                            </a>
                          ) : (
                            <div className="grid gap-2 text-sm sm:grid-cols-2">
                              <div className="rounded-[3px] border border-border p-2">
                                <p className="text-xs text-muted">Live now</p>
                                <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words">{change.before}</p>
                              </div>
                              <div className="rounded-[3px] border-2 border-primary p-2">
                                <p className="text-xs text-muted">New</p>
                                <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words">{change.after}</p>
                              </div>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                <div className="flex items-start gap-4">
                  {coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={coverUrl} alt="The cover sent for review" className="aspect-[5/8] w-16 shrink-0 rounded-[3px] object-contain object-bottom" />
                  ) : (
                    <CoverPlaceholder title={book.title} authorName={publicName} className="aspect-[5/8] w-16 shrink-0 rounded-[3px]" />
                  )}
                  {reviewHasFile ? (
                    <a
                      href={`/admin/books/${book.id}/file?review=${pendingReview.id}`}
                      className="focus-ring inline-flex min-h-11 items-center text-[0.9375rem] font-semibold text-primary underline underline-offset-2 hover:decoration-2"
                    >
                      Open the book file
                    </a>
                  ) : (
                    <p className="text-sm text-muted">{NO_FILE_CHECKLIST_NOTE}</p>
                  )}
                </div>
                )}
                {listingTooLate ? (
                  <p className="text-sm font-semibold text-red-700">{LISTING_TOO_LATE_MESSAGE}</p>
                ) : (
                <form action={approveBookReviewAsStaff} className="flex flex-col gap-3">
                  <input type="hidden" name="bookId" value={book.id} />
                  <input type="hidden" name="reviewId" value={pendingReview.id} />
                  <input type="hidden" name="filePath" value={pendingReview.file_path ?? ""} />
                  <input type="hidden" name="coverPath" value={pendingReview.cover_path ?? ""} />
                  <fieldset className="flex flex-col gap-1">
                    <legend className="mb-1 text-[0.9375rem] font-semibold">Check before you approve</legend>
                    {reviewChecklistItems(reviewHasFile).map((item) => (
                      <label key={item.key} className="flex min-h-11 items-center gap-3 text-[0.9375rem]">
                        <input type="checkbox" name={item.key} required className="size-5 shrink-0 accent-primary" />
                        {item.label}
                      </label>
                    ))}
                  </fieldset>
                  {!liveUpdate && isPdBook && !book.pd_work_id && (
                    <p className="text-sm text-red-700">
                      This is a public-domain book. Link it to a work in the Public-domain edition box first.
                    </p>
                  )}
                  {!liveUpdate && book.pd_work_id && otherLiveEdition && (
                    <p className="text-sm">
                      Approving picks this book and replaces the current edition, “{otherLiveEdition.title}”. That
                      one goes back to its uploader as a draft, and its page sends readers here. Readers who already
                      have it keep it. To keep the current edition, send this one back instead.
                    </p>
                  )}
                  <button
                    type="submit"
                    className="focus-ring inline-flex min-h-11 items-center justify-center self-start rounded-control bg-primary px-[1.125rem] text-[0.9375rem] font-semibold text-primary-foreground hover:opacity-90"
                  >
                    {kind === "listing"
                      ? "Approve the pre-order"
                      : isPreorder && reviewHasFile && book.release_date && finalFileReleasesNow(book.release_date, today)
                        ? "Approve and release now"
                        : kind === "final_file"
                          ? "Approve the final file"
                          : liveUpdate
                            ? "Approve changes"
                            : book.pd_work_id
                              ? "Approve and pick this edition"
                              : "Approve and publish"}
                  </button>
                </form>
                )}
                {kind === "final_file" && book.release_date && (
                  <p className="text-sm text-muted">{finalFileSendBackNote(book.release_date, today)}</p>
                )}
                <SendBackForm
                  action={sendBackBookReviewAsStaff}
                  bookId={book.id}
                  reviewId={pendingReview.id}
                  defaultMessage={!liveUpdate && otherLiveEdition ? PD_ALREADY_HAVE_NOTE : null}
                />
                <p className="text-[0.8125rem] text-muted">Saved in the Audit log with your name, the time and the reason.</p>
              </>
            )}
          </section>
        ) : null}

        {isPdBook && (
          <section aria-labelledby="book-pd-edition" className={SECTION_CLASSES}>
            <h2 id="book-pd-edition" className={SECTION_HEADING_CLASSES}>
              Public-domain edition
            </h2>
            {pdUnreadable ? (
              <p className="text-sm text-red-700">Couldn’t load the public-domain work. Please reload the page.</p>
            ) : (
              <div className="flex flex-col gap-3 text-[0.9375rem]">
                <p>
                  {pdWork ? (
                    <>
                      Work: <strong>{pdWork.title}</strong>, by {pdWork.original_author}.{" "}
                      {isPickedHere
                        ? "This book is its picked edition."
                        : otherLiveEdition
                          ? `Its picked edition now: “${otherLiveEdition.title}”${otherLiveEdition.pen ? ` (uploaded as ${otherLiveEdition.pen.name})` : ""}.`
                          : "It has no live edition now."}
                    </>
                  ) : (
                    "Not linked to a work yet. Every public-domain work has one public edition, which you pick when you approve it."
                  )}
                </p>
                {isPickedHere && book.status === "published" && (
                  <p className="text-sm text-muted">
                    The author can&apos;t unpublish or delete it, and only the file, cover, description, 18+ label and
                    original author can still change (through review). Taking it down still works.
                  </p>
                )}
                <p className="text-sm text-muted">
                  Without the editor mention, readers never see who uploaded it. With it, the book page shows “
                  {PD_PREPARED_BY} {publicName}”. Give it only when the uploader added real work (notes, a foreword,
                  careful editing).
                </p>
                {!canReview ? (
                  <p className="text-sm text-muted">Only owners and admins can change this.</p>
                ) : book.status === "published" ? (
                  pdWork && (
                    <form action={setPdEditionAsStaff} className="flex flex-col gap-3">
                      <input type="hidden" name="bookId" value={book.id} />
                      <input type="hidden" name="mode" value="credit" />
                      <input type="hidden" name="workId" value={pdWork.id} />
                      <label className="flex min-h-11 items-center gap-3">
                        <input
                          type="checkbox"
                          name="editorCredit"
                          defaultChecked={book.pd_editor_credit}
                          className="size-5 shrink-0 accent-primary"
                        />
                        Editor mention: “{PD_PREPARED_BY} {publicName}”
                      </label>
                      <button
                        type="submit"
                        className="focus-ring inline-flex min-h-11 items-center justify-center self-start rounded-control border border-primary bg-surface px-[1.125rem] font-semibold text-primary hover:bg-surface-hover"
                      >
                        Save the mention
                      </button>
                    </form>
                  )
                ) : (
                  <form action={setPdEditionAsStaff} className="flex flex-col gap-3">
                    <input type="hidden" name="bookId" value={book.id} />
                    <fieldset className="flex flex-col gap-2">
                      <legend className="mb-1 font-semibold">Work</legend>
                      {pdWorks.length > 0 && (
                        <label className="flex flex-col gap-1.5">
                          <span className="flex min-h-11 items-center gap-3">
                            <input
                              type="radio"
                              name="mode"
                              value="existing"
                              defaultChecked={Boolean(book.pd_work_id)}
                              className="size-5 shrink-0 accent-primary"
                            />
                            An existing work
                          </span>
                          <select
                            name="workId"
                            defaultValue={book.pd_work_id ?? ""}
                            className="focus-ring min-h-11 w-full rounded-control border border-control bg-surface px-3 py-2 text-base"
                          >
                            <option value="">Choose a work</option>
                            {pdWorks.map((work) => (
                              <option key={work.id} value={work.id}>
                                {work.title} — {work.original_author}
                                {work.picked_book_id ? "" : " (no live edition)"}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label className="flex min-h-11 items-center gap-3">
                        <input
                          type="radio"
                          name="mode"
                          value="new"
                          defaultChecked={!book.pd_work_id}
                          className="size-5 shrink-0 accent-primary"
                        />
                        A new work
                      </label>
                      <label className="flex flex-col gap-1.5 text-sm">
                        Title of the work
                        <input
                          name="workTitle"
                          defaultValue={book.title}
                          maxLength={300}
                          className="focus-ring min-h-11 w-full rounded-control border border-control bg-surface px-3 py-2 text-base"
                        />
                      </label>
                      <label className="flex flex-col gap-1.5 text-sm">
                        Original author
                        <input
                          name="workOriginalAuthor"
                          defaultValue={book.original_author ?? ""}
                          maxLength={200}
                          className="focus-ring min-h-11 w-full rounded-control border border-control bg-surface px-3 py-2 text-base"
                        />
                      </label>
                      {book.pd_work_id && (
                        <label className="flex min-h-11 items-center gap-3">
                          <input type="radio" name="mode" value="unlink" className="size-5 shrink-0 accent-primary" />
                          Not a public-domain edition (unlink)
                        </label>
                      )}
                    </fieldset>
                    <label className="flex min-h-11 items-center gap-3">
                      <input
                        type="checkbox"
                        name="editorCredit"
                        defaultChecked={book.pd_editor_credit}
                        className="size-5 shrink-0 accent-primary"
                      />
                      Editor mention: “{PD_PREPARED_BY} {publicName}”
                    </label>
                    <button
                      type="submit"
                      className="focus-ring inline-flex min-h-11 items-center justify-center self-start rounded-control border border-primary bg-surface px-[1.125rem] font-semibold text-primary hover:bg-surface-hover"
                    >
                      Save
                    </button>
                  </form>
                )}
                <Link
                  href="/admin/books/public-domain"
                  className="focus-ring inline-flex min-h-11 items-center self-start text-sm text-primary underline underline-offset-2"
                >
                  All public-domain works
                </Link>
              </div>
            )}
          </section>
        )}

        <section
          aria-labelledby="book-unpublish"
          className="flex min-w-0 flex-col gap-4 rounded-card border-2 border-primary bg-surface p-5 md:p-6"
        >
          {takedownUnknown ? (
            <>
              <h2 id="book-unpublish" className="font-serif text-2xl font-bold text-primary">
                Unpublish this book
              </h2>
              <p className="text-sm text-red-700">Couldn’t check whether this book is taken down. Please reload the page.</p>
            </>
          ) : takedown ? (
            <>
              <h2 id="book-unpublish" className="font-serif text-2xl font-bold text-primary">
                Taken down
              </h2>
              <p className="text-[0.9375rem]">
                Taken down {formatRelativeTime(takedown.taken_down_at, now)} by {takenByName}.
              </p>
              <dl className="flex flex-col gap-3 text-sm">
                <div>
                  <dt className="font-semibold">Reason</dt>
                  <dd>{takedownReasonLabel(takedown.reason)}</dd>
                </div>
                <div>
                  <dt className="font-semibold">Message sent to the author</dt>
                  <dd className="whitespace-pre-wrap break-words">{takedown.message_to_author}</dd>
                </div>
                <div>
                  <dt className="font-semibold">Bundles unpublished</dt>
                  <dd>{takenDownBundleTitles.length > 0 ? takenDownBundleTitles.join(", ") : "None"}</dd>
                </div>
              </dl>
              <p className="text-sm text-muted">
                The author can&apos;t publish it again until you allow it. Readers who already bought it keep it.
              </p>
              {canResolve && (
                <form action={allowBookAgainAsStaff.bind(null, book.id)}>
                  <button
                    type="submit"
                    className="focus-ring inline-flex min-h-11 items-center justify-center rounded-control border border-primary bg-surface px-[1.125rem] text-[0.9375rem] font-semibold text-primary hover:bg-surface-hover"
                  >
                    Allow the author to publish again
                  </button>
                </form>
              )}
            </>
          ) : canResolve ? (
            <>
              <h2 id="book-unpublish" className="font-serif text-2xl font-bold text-primary">
                Unpublish this book
              </h2>
              {/* SMALL-FIXES-1 (2a, audit A5): a draft is not in the Bookstore,
                  so it can't "leave" it; a takedown also cancels a waiting review. */}
              {isPreorder ? (
                <p className="text-sm text-muted">
                  {PREORDER_UNPUBLISH_NOTE} The author can&apos;t list it again until you allow it.
                  {pendingReview && " This also cancels the waiting review."}
                </p>
              ) : book.status === "draft" ? (
                <p className="text-sm text-muted">
                  The book stays out of the Bookstore. The author can&apos;t publish it until you allow it. Readers who
                  already bought it keep it.
                  {pendingReview && " This also cancels the waiting review."}
                </p>
              ) : (
                <p className="text-sm text-muted">
                  The book leaves the Bookstore at once. The author can&apos;t publish it again until you allow it.
                  Readers who already bought it keep it.
                </p>
              )}
              {/* BD15 follow-up (F1 audit N3): an unreadable bundle list is
                  said, never shown as "no bundle". */}
              {reviewBundlesUnknown ? (
                <p className="text-sm font-semibold">
                  Couldn’t check which bundles this also unpublishes. Please reload the page.
                </p>
              ) : (
                publishedBundleTitles.length > 0 && (
                  <p className="text-sm font-semibold">This also unpublishes: {publishedBundleTitles.join(", ")}.</p>
                )
              )}
              <UnpublishForm
                action={unpublishBookAsStaff}
                bookId={book.id}
                reportId={formReport?.id ?? null}
                defaultReason={takedownReasonForReport(formReport?.reason)}
              />
              <p className="text-[0.8125rem] text-muted">Saved in the Audit log with your name, the time and the reason.</p>
            </>
          ) : (
            <>
              <h2 id="book-unpublish" className="font-serif text-2xl font-bold text-primary">
                Unpublish this book
              </h2>
              <p className="text-sm text-muted">Only staff who can resolve reports can unpublish a book.</p>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
