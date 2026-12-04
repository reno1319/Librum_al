import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/staff";
import { roleHasPermission } from "@/lib/staff-permissions";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatTimestampAsDate } from "@/lib/book-detail-dates";
import { loadStaffDisplayNames } from "@/lib/staff-display-names";
import { Alert } from "@/components/ui/alert";
import {
  readPurchaseDownloadStates,
  staffAmountLabel,
  staffCancelLabel,
  staffDownloadLabel,
  type PurchaseDownloadState,
} from "@/lib/book-downloads";
import type { Metadata } from "next";
import { bookListChip } from "../../books/book-admin-logic";
import {
  isUuid,
  personBankLabel,
  personSalesLabel,
  personStatusLabel,
  personTypeLabel,
  type PersonRow,
} from "../people-logic";
import { accessFixNeeded, type AccessFix } from "../suspension-logic";
import { liftSuspensionAsStaff, retryAccountAccessAsStaff, suspendAccountAsStaff } from "./actions";
import { setReviewNameAsStaff } from "../../reader-reviews/actions";
import { REVIEW_NAME_MAX } from "@/lib/reader-reviews";
import { SuspensionPanel } from "./suspension-panel";
import { tiranaToday } from "@/lib/preorders";
import { liftPreorderLine } from "@/lib/preorder-staff";
import { pageErrorMessage, pageSuccessMessage } from "@/lib/page-messages";
import { readLibrumAccount } from "@/lib/librum-publisher";

export const metadata: Metadata = {
  title: "Person",
};

// Reads the account's live state on every request.
export const dynamic = "force-dynamic";

// PEOPLE-1 (10a): one account -- email, type, joined, status, the
// mockup's counts, their pen names, their books (each opening its admin
// book page) and the suspension history, newest first, with the reason
// staff gave (6a: staff only, never shown to the person).
// requireStaff("people.view") is the gate; the summary comes from
// admin_list_people() on the staff member's own session (it checks
// people.view itself), and the pen names, books and history are read
// with the service-role client after that gate, because a staff session
// cannot see another author's drafts (as /admin/books/[id] does). The
// staff names in the history come from staff_profile_display_names, so
// no profiles row is read here.
// PEOPLE-2: people.manage holders also get the Suspend / Lift panel,
// except on a staff row or their own row. The panel compares the
// account_suspensions row with the Supabase Auth ban (read through the
// admin auth API) and offers "Try again" when they disagree.
// DOWNLOADS-1 (3a, 5): a Purchases box -- each book this account
// bought, its amount, when it was downloaded (the download log) and
// whether the 14-day cancel window is still open. purchase_download_
// states() is service-role only and runs after the people.view gate; the
// titles come from the same service-role client. There is no cancel
// button: cancelling ships with the live POK build.
// BD13 (Q2a): a Review name box -- the public name on this account's
// reviews, which only staff change or clear once chosen. Read with the
// service-role client after the people.view gate.

type PenNameRow = { id: string; name: string; is_default: boolean };
type BookRow = { id: string; title: string; status: string; pen: { name: string } | null };
type SuspensionRow = {
  id: string;
  reason: string;
  book_ids: string[];
  bundle_ids: string[];
  suspended_by: string | null;
  suspended_at: string;
  lifted_at: string | null;
  lifted_by: string | null;
  // BD16: the pre-orders the suspension paused (back on lift).
  preorder_book_ids: string[];
};

const BOOKS_SHOWN = 100;
const LOAD_ERROR = "Couldn't load everything about this person. Please try again.";
const SECTION_CLASSES = "rounded-card border border-border bg-surface p-5";
const SECTION_HEADING_CLASSES = "mb-2.5 font-serif text-[1.375rem] font-bold text-primary";

function unpublishedLabel(row: SuspensionRow): string {
  const books = row.book_ids.length;
  const bundles = row.bundle_ids.length;
  const parts = [books === 1 ? "1 book" : `${books} books`];
  if (bundles > 0) parts.push(bundles === 1 ? "1 bundle" : `${bundles} bundles`);
  return `Took ${parts.join(" and ")} out of the Bookstore`;
}

// A failed read shows no "Try again": the actions and the middleware
// check still work from the suspension row, and the next load retries.
async function readAccessFix(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  suspensions: SuspensionRow[],
): Promise<AccessFix> {
  try {
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error || !data?.user) {
      console.error("admin person: the auth user read failed", { code: error?.code ?? null });
      return null;
    }
    return accessFixNeeded({
      activeSuspension: suspensions.some((s) => s.lifted_at === null),
      bannedUntil: data.user.banned_until,
    });
  } catch (readError) {
    console.error("admin person: the auth user read threw", { error: readError });
    return null;
  }
}

export default async function AdminPersonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; success?: string }>;
}) {
  const viewer = await requireStaff("people.view");

  const { id } = await params;
  const { error: rawError, success: rawSuccess } = await searchParams;
  const errorMessage = pageErrorMessage(rawError);
  const success = pageSuccessMessage(rawSuccess);
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const { data: summaryData, error: summaryError } = await supabase.rpc("admin_list_people", {
    p_user_id: id,
    p_limit: 1,
  });
  if (summaryError) {
    console.error("admin person: summary read failed", { error: summaryError });
    return (
      <main className="mx-auto flex w-full min-w-0 max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-10 md:py-9">
        <Alert variant="error">{LOAD_ERROR}</Alert>
      </main>
    );
  }
  const person = ((summaryData ?? []) as PersonRow[])[0];
  if (!person) notFound();

  const admin = createAdminClient();
  const [pensResult, booksResult, suspensionsResult, reviewNameResult, librumAccount] = await Promise.all([
    admin
      .from("pen_names")
      .select("id, name, is_default")
      .eq("author_id", id)
      .order("is_default", { ascending: false })
      .order("name", { ascending: true })
      .returns<PenNameRow[]>(),
    admin
      .from("books")
      .select("id, title, status, pen:pen_names!books_pen_name_id_fkey(name)")
      .eq("author_id", id)
      .order("created_at", { ascending: false })
      .limit(BOOKS_SHOWN)
      .returns<BookRow[]>(),
    admin
      .from("account_suspensions")
      .select("id, reason, book_ids, bundle_ids, suspended_by, suspended_at, lifted_at, lifted_by, preorder_book_ids")
      .eq("user_id", id)
      .order("suspended_at", { ascending: false })
      .returns<SuspensionRow[]>(),
    admin.from("profiles").select("review_name").eq("id", id).returns<{ review_name: string | null }[]>(),
    // PUB audit r1 F1: the Librum account gets no Suspend / Lift / Try
    // again (its actions refuse it too); unreadable shows none for anyone.
    readLibrumAccount(admin),
  ]);
  const isLibrumAccount = librumAccount.kind === "present" && librumAccount.profileId === id;

  const books = booksResult.data ?? [];
  const bookIds = books.map((b) => b.id);
  const suspensions = suspensionsResult.data ?? [];
  const staffIds = Array.from(
    new Set(suspensions.flatMap((s) => [s.suspended_by, s.lifted_by]).filter((v): v is string => typeof v === "string")),
  );

  const canManage =
    roleHasPermission(viewer.role, "people.manage") &&
    !person.is_staff &&
    viewer.userId !== id &&
    librumAccount.kind !== "unavailable" &&
    !isLibrumAccount;

  const [reviewsResult, takedownsResult, staffNames, accessFix, purchaseStates] = await Promise.all([
    bookIds.length > 0
      ? admin.from("book_reviews").select("book_id").eq("status", "pending").in("book_id", bookIds).returns<{ book_id: string }[]>()
      : Promise.resolve({ data: [] as { book_id: string }[], error: null }),
    bookIds.length > 0
      ? admin.from("book_takedowns").select("book_id").is("lifted_at", null).in("book_id", bookIds).returns<{ book_id: string }[]>()
      : Promise.resolve({ data: [] as { book_id: string }[], error: null }),
    loadStaffDisplayNames(supabase, staffIds),
    canManage && !suspensionsResult.error ? readAccessFix(admin, id, suspensions) : Promise.resolve(null),
    readPurchaseDownloadStates(admin, id),
  ]);

  const purchases: PurchaseDownloadState[] = purchaseStates ?? [];
  const purchaseBookIds = Array.from(new Set(purchases.map((p) => p.bookId)));
  const purchaseTitlesResult =
    purchaseBookIds.length > 0
      ? await admin.from("books").select("id, title").in("id", purchaseBookIds).returns<{ id: string; title: string }[]>()
      : { data: [] as { id: string; title: string }[], error: null };
  const purchaseTitles = new Map((purchaseTitlesResult.data ?? []).map((b) => [b.id, b.title]));

  // BD16 P3 (Renato 11-06, a): the Lift box names each paused pre-order
  // and what the next daily run does to it; the dates stay.
  const activeSuspension = suspensions.find((s) => s.lifted_at === null) ?? null;
  const pausedIds = activeSuspension?.preorder_book_ids ?? [];
  const pausedResult =
    canManage && pausedIds.length > 0
      ? await admin
          .from("books")
          .select("id, title, file_path, release_date, preorder_slip_used")
          .in("id", pausedIds)
          .returns<{ id: string; title: string; file_path: string | null; release_date: string | null; preorder_slip_used: boolean }[]>()
      : { data: [] as { id: string; title: string; file_path: string | null; release_date: string | null; preorder_slip_used: boolean }[], error: null };
  if (pausedResult.error) console.error("person: the paused pre-orders read failed", { code: pausedResult.error.code ?? null });
  const today = tiranaToday();
  const pausedPreorderLines = pausedResult.error
    ? null
    : (pausedResult.data ?? []).map((b) =>
        liftPreorderLine(
          { title: b.title, releaseDate: b.release_date, slipUsed: b.preorder_slip_used, hasApprovedFile: b.file_path !== null },
          today,
        ),
      );

  const loadFailed = Boolean(
    pensResult.error ||
      booksResult.error ||
      suspensionsResult.error ||
      reviewNameResult.error ||
      reviewsResult.error ||
      takedownsResult.error ||
      librumAccount.kind === "unavailable" ||
      purchaseStates === null ||
      purchaseTitlesResult.error,
  );
  if (loadFailed) {
    console.error("admin person: detail read failed", {
      pens: pensResult.error,
      books: booksResult.error,
      suspensions: suspensionsResult.error,
      reviewName: reviewNameResult.error,
      reviews: reviewsResult.error,
      takedowns: takedownsResult.error,
      librumAccount: librumAccount.kind === "unavailable",
      purchases: purchaseStates === null,
      purchaseTitles: purchaseTitlesResult.error,
    });
  }

  const inReview = new Set((reviewsResult.data ?? []).map((r) => r.book_id));
  const takenDown = new Set((takedownsResult.data ?? []).map((t) => t.book_id));
  const staffName = (staffId: string | null) => (staffId ? (staffNames.get(staffId) ?? "A former staff member") : "A former staff member");
  const status = personStatusLabel(person, isLibrumAccount);
  const pens = pensResult.data ?? [];
  const reviewName = reviewNameResult.data?.[0]?.review_name ?? null;

  const facts: [string, string][] = [
    ["Email", person.email ?? "No email"],
    ["Type", personTypeLabel(person)],
    ["Joined", formatTimestampAsDate(person.joined_at)],
    ["Status", status],
    ["Paid sales", personSalesLabel(person)],
    ["Bank account", personBankLabel(person)],
    ["Books bought", String(person.owned_books)],
  ];

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-10 md:py-9">
      <div>
        <Link href="/admin/people" className="focus-ring inline-flex min-h-11 items-center text-sm underline">
          ← People
        </Link>
        <p className="mt-2 text-xs font-semibold tracking-[0.14em] text-[#806510] uppercase md:text-[0.8125rem]">
          {personTypeLabel(person)} · {status}
        </p>
        <h1 className="mt-1 font-serif text-[2rem] font-bold break-words text-primary md:text-[2.5rem]">{person.display_name}</h1>
      </div>

      {success && <Alert variant="success">{success}</Alert>}
      {errorMessage && <Alert variant="error">{errorMessage}</Alert>}
      {loadFailed && <Alert variant="error">{LOAD_ERROR}</Alert>}

      {person.is_staff && (
        <p className="rounded-card border border-border bg-surface p-4 text-sm text-muted">
          This is a staff account. Staff can&apos;t be suspended; remove them from Staff first.
        </p>
      )}

      {isLibrumAccount && (
        <p className="rounded-card border border-border bg-surface p-4 text-sm text-muted">
          This is the Librum account. Nobody signs in to it, so it can&apos;t be suspended here and its sign-in stays
          blocked. Its books are in{" "}
          <Link href="/admin/librum" className="focus-ring underline">
            Librum&rsquo;s books
          </Link>
          .
        </p>
      )}

      <section aria-labelledby="person-facts" className={SECTION_CLASSES}>
        <h2 id="person-facts" className={SECTION_HEADING_CLASSES}>
          Account
        </h2>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="font-semibold text-muted">{label}</dt>
              <dd className="break-all">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {canManage && (
        // B18 (D13 3a): the staff rule for a leaked copy, right above Suspend.
        <section aria-labelledby="person-leak-rule" className="rounded-card border border-border bg-surface p-4 text-sm text-muted">
          <h2 id="person-leak-rule" className="font-semibold text-foreground">
            Leaked copy?
          </h2>
          <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5">
            <li>Check Purchases below first.</li>
            <li>First time: get it taken down and warn them. Don&apos;t suspend.</li>
            <li>Suspend on a repeat, or if they sold or uploaded it on purpose.</li>
          </ol>
        </section>
      )}

      {canManage && !suspensionsResult.error && (
        <SuspensionPanel
          userId={id}
          suspended={suspensions.some((s) => s.lifted_at === null)}
          accessFix={accessFix}
          pausedPreorderLines={pausedIds.length > 0 ? pausedPreorderLines : []}
          suspendAction={suspendAccountAsStaff}
          liftAction={liftSuspensionAsStaff}
          retryAction={retryAccountAccessAsStaff}
        />
      )}

      <section aria-labelledby="person-pen-names" className={SECTION_CLASSES}>
        <h2 id="person-pen-names" className={SECTION_HEADING_CLASSES}>
          Pen names
        </h2>
        {pens.length === 0 ? (
          <p className="text-sm text-muted">No pen names.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {pens.map((pen) => (
              <li key={pen.id} className="break-words">
                {pen.name}
                {pen.is_default && <span className="text-muted"> (default)</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {!reviewNameResult.error && (
        <section aria-labelledby="person-review-name" className={SECTION_CLASSES}>
          <h2 id="person-review-name" className={SECTION_HEADING_CLASSES}>
            Review name
          </h2>
          <p className="text-sm">
            {reviewName ? (
              <>
                Shown on their reviews as <strong className="break-words">{reviewName}</strong>.
              </>
            ) : (
              "Not chosen yet. They choose it on their first review."
            )}
          </p>
          <p className="mt-1 text-sm text-muted">
            The reader can&apos;t change it themselves; they write to support. Leave the box empty to clear it, and they
            choose a new one on their next review.
          </p>
          <form action={setReviewNameAsStaff} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            <input type="hidden" name="user_id" value={id} />
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-semibold">
              New review name
              <input
                name="review_name"
                defaultValue={reviewName ?? ""}
                maxLength={REVIEW_NAME_MAX}
                className="min-h-11 rounded-control border border-control px-3 font-normal"
              />
            </label>
            <button
              type="submit"
              className="focus-ring min-h-11 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
            >
              Save review name
            </button>
          </form>
        </section>
      )}

      <section aria-labelledby="person-books" className={SECTION_CLASSES}>
        <h2 id="person-books" className={SECTION_HEADING_CLASSES}>
          Books
        </h2>
        {books.length === 0 ? (
          <p className="text-sm text-muted">No books.</p>
        ) : (
          <ul className="flex flex-col">
            {books.map((book) => (
              <li key={book.id} className="border-t border-border first:border-t-0">
                <Link
                  href={`/admin/books/${book.id}`}
                  className="focus-ring flex min-h-11 flex-col gap-1 py-2 hover:bg-surface-hover sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold break-words text-primary">{book.title}</span>
                    <span className="block text-sm text-muted">{book.pen?.name ?? "Unknown pen name"}</span>
                  </span>
                  <span className="text-sm">{bookListChip(book.status, takenDown.has(book.id), inReview.has(book.id)).label}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {books.length === BOOKS_SHOWN && <p className="mt-2 text-sm text-muted">Showing the newest {BOOKS_SHOWN} books.</p>}
      </section>

      <section aria-labelledby="person-purchases" className={SECTION_CLASSES}>
        <h2 id="person-purchases" className={SECTION_HEADING_CLASSES}>
          Purchases
        </h2>
        {purchases.length === 0 ? (
          <p className="text-sm text-muted">{purchaseStates === null ? "Couldn't load purchases." : "No purchases."}</p>
        ) : (
          <ul className="flex flex-col">
            {purchases.map((purchase) => (
              <li key={purchase.purchaseId} className="border-t border-border py-2 text-sm first:border-t-0">
                <p className="font-semibold break-words text-primary">
                  {purchaseTitles.get(purchase.bookId) ?? "Unknown book"}
                </p>
                <p className="text-muted">
                  Bought {formatTimestampAsDate(purchase.boughtAt)} · {staffAmountLabel(purchase)}
                </p>
                <p>{staffDownloadLabel(purchase)}</p>
                <p>{staffCancelLabel(purchase)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="person-history" className={SECTION_CLASSES}>
        <h2 id="person-history" className={SECTION_HEADING_CLASSES}>
          Suspension history
        </h2>
        {suspensions.length === 0 ? (
          <p className="text-sm text-muted">Never suspended.</p>
        ) : (
          <ol className="flex flex-col gap-4 text-sm">
            {suspensions.map((s) => (
              <li key={s.id} className="border-t border-border pt-3 first:border-t-0 first:pt-0">
                <p className="font-semibold">
                  Suspended {formatTimestampAsDate(s.suspended_at)} by {staffName(s.suspended_by)}
                </p>
                <p className="mt-1 break-words whitespace-pre-line">Reason: {s.reason}</p>
                <p className="mt-1 text-muted">{unpublishedLabel(s)}</p>
                <p className="mt-1 text-muted">
                  {s.lifted_at ? `Lifted ${formatTimestampAsDate(s.lifted_at)} by ${staffName(s.lifted_by)}` : "Still suspended"}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
