import Link from "next/link";
import type { Metadata } from "next";
import { requireStaff } from "@/lib/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { buttonClasses } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { formControlClasses } from "@/lib/form-styles";
import { pageErrorMessage, pageSuccessMessage } from "@/lib/page-messages";
import { formatTimestampAsDate } from "@/lib/book-detail-dates";
import { PEN_NAME_MAX_LENGTH } from "@/lib/pen-names";
import { LIBRUM_ACCOUNT_EMAIL, readLibrumAccount } from "@/lib/librum-publisher";
import { pendingReview, readReviewSnapshots } from "@/lib/book-reviews";
import { createLibrumAuthorName } from "@/app/(public)/dashboard/pen-names/actions";
import { createLibrumAccountAction } from "./actions";
import { addLibrumAuthorAction } from "./contracts/actions";
import { formatSharePercent, LIBRUM_AUTHOR_EMAIL_MAX, LIBRUM_AUTHOR_NAME_MAX } from "@/lib/librum-authors";

export const metadata: Metadata = {
  title: "Librum's books",
};

export const dynamic = "force-dynamic";

// PUB build 1 part 1 (Renato 2026-12-03, pictures pp1 a): the Librum
// account's books and author names, for Owner and Admin (books.review).
// Before the account exists: what it is, and (Owner only) the button
// that makes it. Everything is read with the service-role client after
// the staff check, always bound to the Librum account's id.

type LibrumBookRow = {
  id: string;
  title: string;
  status: string;
  published_at: string | null;
  pen_name_id: string;
};

type LibrumNameRow = { id: string; name: string; is_default: boolean };

// PUB build 2: the authors Librum publishes under contract.
type ContractRow = { id: string; name: string; email: string };
type ContractNameRow = { pen_name_id: string; librum_author_id: string };
type ContractShareRow = { librum_author_id: string; share_bps: number; effective_from: string };

const STATE_CHIP: Record<string, string> = {
  Draft: "bg-[#fbf0d8] text-[#806510]",
  "In review": "bg-[#fbf0d8] text-[#806510]",
  Live: "bg-[#e3efe6] text-[#1f5b3a]",
  "Pre-order": "bg-[#e3efe6] text-[#1f5b3a]",
};

function bookState(book: LibrumBookRow, inReview: boolean): string {
  if (inReview) return "In review";
  if (book.status === "published") return "Live";
  if (book.status === "preorder") return "Pre-order";
  return "Draft";
}

export default async function LibrumBooksPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; success?: string }>;
}) {
  const staff = await requireStaff("books.review");
  const { error: rawError, success: rawSuccess } = await searchParams;
  const error = pageErrorMessage(rawError);
  const success = pageSuccessMessage(rawSuccess);

  const admin = createAdminClient();
  const account = await readLibrumAccount(admin);

  let names: LibrumNameRow[] = [];
  let books: LibrumBookRow[] = [];
  let inReview = new Set<string>();
  let contracts: ContractRow[] = [];
  let contractNames: ContractNameRow[] = [];
  let contractShares: ContractShareRow[] = [];
  let readFailed = account.kind === "unavailable";
  if (account.kind === "present") {
    const [namesRead, booksRead, contractsRead, contractNamesRead, sharesRead] = await Promise.all([
      admin
        .from("pen_names")
        .select("id, name, is_default")
        .eq("author_id", account.profileId)
        .order("created_at")
        .returns<LibrumNameRow[]>(),
      admin
        .from("books")
        .select("id, title, status, published_at, pen_name_id")
        .eq("author_id", account.profileId)
        .order("created_at", { ascending: false })
        .returns<LibrumBookRow[]>(),
      admin.from("librum_authors").select("id, name, email").order("name").returns<ContractRow[]>(),
      admin.from("librum_author_names").select("pen_name_id, librum_author_id").returns<ContractNameRow[]>(),
      admin
        .from("librum_author_shares")
        .select("librum_author_id, share_bps, effective_from")
        .lte("effective_from", new Date().toISOString())
        .order("effective_from", { ascending: false })
        .returns<ContractShareRow[]>(),
    ]);
    if (namesRead.error || booksRead.error || contractsRead.error || contractNamesRead.error || sharesRead.error) {
      readFailed = true;
    } else {
      names = (namesRead.data ?? []).filter((n) => !n.is_default);
      books = booksRead.data ?? [];
      contracts = contractsRead.data ?? [];
      contractNames = contractNamesRead.data ?? [];
      contractShares = sharesRead.data ?? [];
      const reviews = await readReviewSnapshots(admin, books.map((b) => b.id));
      if (reviews.ok) {
        inReview = new Set(books.filter((b) => pendingReview(reviews.byBook.get(b.id) ?? []) !== null).map((b) => b.id));
      } else {
        readFailed = true;
      }
    }
  }
  const nameById = new Map(names.map((n) => [n.id, n.name]));
  const bookCount = new Map<string, number>();
  for (const b of books) bookCount.set(b.pen_name_id, (bookCount.get(b.pen_name_id) ?? 0) + 1);
  // Newest share already in force, per author (rows come newest first).
  const shareByContract = new Map<string, number>();
  for (const row of contractShares) {
    if (!shareByContract.has(row.librum_author_id)) shareByContract.set(row.librum_author_id, row.share_bps);
  }
  const namesByContract = new Map<string, string[]>();
  const contractByName = new Map<string, string>();
  for (const row of contractNames) {
    const name = nameById.get(row.pen_name_id);
    if (!name) continue;
    contractByName.set(row.pen_name_id, row.librum_author_id);
    namesByContract.set(row.librum_author_id, [...(namesByContract.get(row.librum_author_id) ?? []), name]);
  }
  const booksByContract = new Map<string, number>();
  for (const [penNameId, contractId] of contractByName) {
    booksByContract.set(contractId, (booksByContract.get(contractId) ?? 0) + (bookCount.get(penNameId) ?? 0));
  }
  const isOwner = staff.role === "owner";

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-10 md:py-9">
      <div>
        <p className="text-xs font-semibold tracking-[0.14em] text-[#806510] uppercase md:text-[0.8125rem]">Catalog</p>
        <h1 className="mt-1 font-serif text-[2rem] font-bold text-primary md:text-[2.5rem]">Librum&rsquo;s books</h1>
        <p className="mt-1 text-sm text-muted">
          Books Librum publishes for authors who don&rsquo;t self-publish. They belong to the Librum account. You edit
          them here with your own login, and every change is saved with your name in the Audit log.
        </p>
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}
      {readFailed && <Alert variant="error">Couldn&rsquo;t read Librum&rsquo;s books. Please reload the page.</Alert>}

      {account.kind === "none" && (
        <section className="rounded-card border border-border bg-surface p-4 sm:p-5">
          <h2 className="font-serif text-xl text-primary">The Librum account isn&rsquo;t made yet</h2>
          <p className="mt-2 text-sm text-muted">
            It owns Librum&rsquo;s books and receives their author emails at {LIBRUM_ACCOUNT_EMAIL}. Nobody can sign in
            to it: no password, no Google, no &ldquo;forgot password&rdquo;. This is done once.
          </p>
          {staff.role === "owner" ? (
            <form action={createLibrumAccountAction}>
              <button type="submit" className={buttonClasses("primary", "md", "mt-4 min-h-11 rounded-full")}>
                Create the Librum account
              </button>
            </form>
          ) : (
            <p className="mt-4 text-sm font-semibold text-foreground">Ask an Owner to create it.</p>
          )}
        </section>
      )}

      {account.kind === "present" && !readFailed && (
        <>
          <section aria-labelledby="librum-contracts" className="rounded-card border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 id="librum-contracts" className="font-serif text-xl text-primary">
                Authors under contract · {contracts.length}
              </h2>
              <p className="text-sm text-muted">
                The real people behind the author names: their email, their share of each sale, and their private
                sales page. Only an Owner sets or changes a share.
              </p>
            </div>
            {contracts.length > 0 && (
              <ul className="flex flex-col">
                {contracts.map((c) => {
                  const share = shareByContract.get(c.id);
                  const penNames = namesByContract.get(c.id) ?? [];
                  const count = booksByContract.get(c.id) ?? 0;
                  return (
                    <li key={c.id} className="border-t border-border first:border-t-0">
                      <Link
                        href={`/admin/librum/contracts/${c.id}`}
                        className="focus-ring flex min-h-11 flex-col gap-1 px-4 py-3 hover:bg-surface-hover sm:flex-row sm:items-center sm:gap-4"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block break-words font-semibold text-primary">{c.name}</span>
                          <span className="block break-all text-sm text-muted">{c.email}</span>
                        </span>
                        <span className="min-w-0 text-sm text-muted sm:w-56">
                          {penNames.length > 0 ? penNames.join(", ") : "No author name yet"}
                        </span>
                        <span className="flex items-center gap-3 text-sm sm:w-48 sm:justify-end">
                          <span className="font-semibold text-foreground">
                            {share === undefined ? "Share not set" : `${formatSharePercent(share)} share`}
                          </span>
                          <span className="text-muted">
                            {count} {count === 1 ? "book" : "books"}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            <form
              action={addLibrumAuthorAction}
              className="grid gap-2 border-t border-border px-4 py-3 sm:grid-cols-[1fr_1fr_8rem_auto] sm:items-end"
            >
              <label className="flex flex-col gap-1 text-sm">
                Name
                <input name="name" type="text" required maxLength={LIBRUM_AUTHOR_NAME_MAX} className={formControlClasses} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Email
                <input
                  name="email"
                  type="email"
                  required
                  maxLength={LIBRUM_AUTHOR_EMAIL_MAX}
                  className={formControlClasses}
                />
              </label>
              {isOwner ? (
                <label className="flex flex-col gap-1 text-sm">
                  Share (%)
                  <input name="share" type="text" inputMode="decimal" required placeholder="40" className={formControlClasses} />
                </label>
              ) : (
                <p className="text-sm text-muted sm:pb-3">An Owner sets the share.</p>
              )}
              <button
                type="submit"
                className={buttonClasses("outline", "md", "min-h-11 self-start rounded-full sm:self-auto")}
              >
                Add author
              </button>
            </form>
          </section>

          <section aria-labelledby="librum-names" className="rounded-card border border-border bg-surface">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-4 py-3">
              <div>
                <h2 id="librum-names" className="font-serif text-xl text-primary">
                  Author names
                </h2>
                <p className="text-sm text-muted">The names readers see on Librum&rsquo;s books. Each has its own author page.</p>
              </div>
            </div>
            {names.length > 0 && (
              <ul className="flex flex-col">
                {names.map((n) => {
                  const count = bookCount.get(n.id) ?? 0;
                  return (
                    <li key={n.id} className="border-t border-border first:border-t-0">
                      <Link
                        href={`/admin/librum/authors/${n.id}`}
                        className="focus-ring flex min-h-11 items-center justify-between gap-3 px-4 py-3 hover:bg-surface-hover"
                      >
                        <span className="min-w-0 break-words font-semibold text-primary">{n.name}</span>
                        <span className="shrink-0 text-sm text-muted">
                          {count} {count === 1 ? "book" : "books"} · Edit
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            <form
              action={createLibrumAuthorName}
              className="flex flex-col gap-2 border-t border-border px-4 py-3 sm:flex-row sm:items-end"
            >
              <label className="flex flex-1 flex-col gap-1 text-sm">
                New author name
                <input name="name" type="text" required maxLength={PEN_NAME_MAX_LENGTH} className={formControlClasses} />
              </label>
              <button
                type="submit"
                className={buttonClasses("outline", "md", "min-h-11 self-start rounded-full sm:self-auto")}
              >
                Add name
              </button>
            </form>
          </section>

          <section aria-labelledby="librum-books" className="rounded-card border border-border bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
              <h2 id="librum-books" className="font-serif text-xl text-primary">
                Books · {books.length}
              </h2>
              {names.length > 0 ? (
                <Link href="/admin/librum/books/new" className={buttonClasses("primary", "md", "min-h-11 rounded-full")}>
                  + New book
                </Link>
              ) : (
                <p className="text-sm text-muted">Add an author name first.</p>
              )}
            </div>
            {books.length > 0 && (
              <ul className="flex flex-col">
                {books.map((b) => {
                  const state = bookState(b, inReview.has(b.id));
                  return (
                    <li key={b.id} className="border-t border-border first:border-t-0">
                      <Link
                        href={`/admin/librum/books/${b.id}/editor`}
                        className="focus-ring flex min-h-11 flex-col gap-1 px-4 py-3 hover:bg-surface-hover sm:flex-row sm:items-center sm:gap-4"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block break-words font-semibold text-primary">{b.title}</span>
                          <span className="block text-sm text-muted">{nameById.get(b.pen_name_id) ?? "Librum"}</span>
                        </span>
                        <span className="flex flex-wrap items-center gap-3 text-sm">
                          <span
                            className={`rounded-[3px] px-2 py-1 text-xs font-bold tracking-wide uppercase ${STATE_CHIP[state]}`}
                          >
                            {state}
                          </span>
                          <span className="text-muted sm:w-44 sm:text-right">
                            {b.published_at ? `Published ${formatTimestampAsDate(b.published_at)}` : "Never published"}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
