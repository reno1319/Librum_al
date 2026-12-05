import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireStaff } from "@/lib/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { loadStaffDisplayNames } from "@/lib/staff-display-names";
import { LIBRUM_HOME } from "@/lib/book-actor";
import { readLibrumAccount } from "@/lib/librum-publisher";
import {
  currentLibrumAuthorShare,
  librumAuthorLinkWorks,
  formatSharePercent,
  LIBRUM_AUTHOR_EMAIL_MAX,
  LIBRUM_AUTHOR_LINK_DAYS,
  LIBRUM_AUTHOR_NAME_MAX,
  readLibrumAuthorSales,
  type LibrumAuthor,
} from "@/lib/librum-authors";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { formControlClasses } from "@/lib/form-styles";
import { pageErrorMessage, pageSuccessMessage } from "@/lib/page-messages";
import { formatTimestampAsDate } from "@/lib/book-detail-dates";
import { LibrumAuthorSales, LIBRUM_AUTHOR_SALES_LABELS_EN } from "@/components/librum-author-sales";
import {
  linkLibrumAuthorNameAction,
  removeLibrumAuthorAction,
  saveLibrumAuthorAction,
  sendLibrumAuthorLinkAction,
  setLibrumAuthorShareAction,
  unlinkLibrumAuthorNameAction,
} from "../actions";

export const metadata: Metadata = {
  title: "Librum author",
};

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ShareRow = { id: string; share_bps: number; effective_from: string; set_by: string | null };
type NameRow = { id: string; name: string; is_default: boolean };
type LinkRow = { created_at: string; expires_at: string; sent_by: string | null; revoked_at: string | null };

const cardClass = "rounded-card border border-border bg-surface p-4 sm:p-5";

// PUB build 2 (pf1 a, pf3 a, pf4 a, b2q1 a, b2q2 a): one author Librum
// publishes. Owner and Admin see everything here and can fix the name and
// email, give names and send the sales link; only an Owner changes the
// share. The sales are the same numbers the author's own page shows.
export default async function LibrumContractPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; success?: string }>;
}) {
  const staff = await requireStaff("books.review");
  const { id } = await params;
  const { error: rawError, success: rawSuccess } = await searchParams;
  if (!UUID.test(id)) notFound();
  const admin = createAdminClient();

  const { data: author, error: authorError } = await admin
    .from("librum_authors")
    .select("id, name, email, created_at")
    .eq("id", id)
    .maybeSingle<LibrumAuthor>();
  if (!authorError && !author) notFound();

  const account = await readLibrumAccount(admin);
  const [sharesRead, linkedRead, namesRead, linkRead, sales] = await Promise.all([
    admin
      .from("librum_author_shares")
      .select("id, share_bps, effective_from, set_by")
      .eq("librum_author_id", id)
      .order("effective_from", { ascending: false })
      .returns<ShareRow[]>(),
    admin.from("librum_author_names").select("pen_name_id, librum_author_id").returns<{ pen_name_id: string; librum_author_id: string }[]>(),
    account.kind === "present"
      ? admin
          .from("pen_names")
          .select("id, name, is_default")
          .eq("author_id", account.profileId)
          .order("name")
          .returns<NameRow[]>()
      : Promise.resolve({ data: [] as NameRow[], error: null }),
    admin
      .from("librum_author_links")
      .select("created_at, expires_at, sent_by, revoked_at")
      .eq("librum_author_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .returns<LinkRow[]>(),
    readLibrumAuthorSales(admin, id),
  ]);
  const readFailed =
    authorError !== null ||
    account.kind === "unavailable" ||
    sharesRead.error !== null ||
    linkedRead.error !== null ||
    namesRead.error !== null ||
    linkRead.error !== null;

  const shares = sharesRead.data ?? [];
  const current = currentLibrumAuthorShare(shares);
  const allNames = (namesRead.data ?? []).filter((n) => !n.is_default);
  const owners = new Map((linkedRead.data ?? []).map((row) => [row.pen_name_id, row.librum_author_id]));
  const own = allNames.filter((n) => owners.get(n.id) === id);
  const free = allNames.filter((n) => !owners.has(n.id));
  const lastLink = linkRead.data?.[0] ?? null;

  const staffIds = [...shares.map((s) => s.set_by), lastLink?.sent_by ?? null].filter(
    (v): v is string => typeof v === "string",
  );
  // Staff names through the same function the other staff pages use
  // (staff ids only, never a profiles read).
  const staffName = await loadStaffDisplayNames(await createClient(), staffIds);

  const error = pageErrorMessage(rawError);
  const success = pageSuccessMessage(rawSuccess);
  const isOwner = staff.role === "owner";

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-10 md:py-9">
      <Link
        href={LIBRUM_HOME}
        className="focus-ring inline-flex min-h-11 items-center self-start rounded-sm text-sm text-primary underline underline-offset-2 hover:decoration-2"
      >
        &larr; Librum&rsquo;s books
      </Link>
      <div>
        <p className="text-xs font-semibold tracking-[0.14em] text-[#806510] uppercase md:text-[0.8125rem]">
          Author under contract
        </p>
        <h1 className="mt-1 break-words font-serif text-[2rem] font-bold text-primary md:text-[2.5rem]">
          {author?.name ?? "Author"}
        </h1>
        {author && <p className="mt-1 text-sm text-muted">Added {formatTimestampAsDate(author.created_at)}</p>}
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}
      {readFailed && <Alert variant="error">Couldn&rsquo;t read this author. Please reload the page.</Alert>}

      {author && !readFailed && (
        <>
          <section aria-labelledby="contract-sales">
            <h2 id="contract-sales" className="mb-3 font-serif text-xl text-primary">
              Sales
            </h2>
            {sales.ok ? (
              <LibrumAuthorSales totals={sales.totals} labels={LIBRUM_AUTHOR_SALES_LABELS_EN} />
            ) : (
              <Alert variant="error">Couldn&rsquo;t read this author&rsquo;s sales. Please reload the page.</Alert>
            )}
            <p className="mt-2 text-sm text-muted">
              The author sees these same numbers on their sales page. Each sale uses the share that applied on its day.
            </p>
          </section>

          <section aria-labelledby="contract-link" className={cardClass}>
            <h2 id="contract-link" className="font-serif text-xl text-primary">
              Sales link
            </h2>
            <p className="mt-1 text-sm text-muted">
              Emails <span className="break-all font-semibold text-foreground">{author.email}</span> a link to their
              private sales page. It works for {LIBRUM_AUTHOR_LINK_DAYS} days. A new link stops the older ones.
            </p>
            <p className="mt-2 text-sm">
              {lastLink === null
                ? "No link sent yet."
                : librumAuthorLinkWorks(lastLink)
                  ? `Last link: ${formatTimestampAsDate(lastLink.created_at)}${
                      lastLink.sent_by ? ` by ${staffName.get(lastLink.sent_by) ?? "a staff member"}` : " (the author asked for it)"
                    }. Works until ${formatTimestampAsDate(lastLink.expires_at)}.`
                  : `Last link: ${formatTimestampAsDate(lastLink.created_at)}. It no longer works.`}
            </p>
            <form action={sendLibrumAuthorLinkAction.bind(null, author.id)}>
              <button type="submit" className={buttonClasses("primary", "md", "mt-3 min-h-11 rounded-full")}>
                Send link
              </button>
            </form>
          </section>

          <section aria-labelledby="contract-share" className={cardClass}>
            <h2 id="contract-share" className="font-serif text-xl text-primary">
              Share
            </h2>
            <p className="mt-1 text-sm">
              {current ? (
                <>
                  <span className="font-semibold">{formatSharePercent(current.share_bps)}</span> of the price the reader
                  paid, since {formatTimestampAsDate(current.effective_from)}.
                </>
              ) : (
                <span className="font-semibold">Not set yet.</span>
              )}
            </p>
            {isOwner ? (
              <form
                action={setLibrumAuthorShareAction.bind(null, author.id)}
                className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
              >
                <label className="flex flex-col gap-1 text-sm">
                  New share (%)
                  <input
                    name="share"
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="40"
                    className={`${formControlClasses} sm:w-32`}
                  />
                </label>
                <button
                  type="submit"
                  className={buttonClasses("outline", "md", "min-h-11 self-start rounded-full sm:self-auto")}
                >
                  Save share
                </button>
              </form>
            ) : (
              <p className="mt-2 text-sm text-muted">Only an Owner can change the share.</p>
            )}
            {isOwner && (
              <p className="mt-2 text-sm text-muted">
                A new share applies to sales from the moment you save it. Earlier sales keep their share.
              </p>
            )}
            {shares.length > 0 && (
              <ul className="mt-3 flex flex-col border-t border-border text-sm">
                {shares.map((s) => (
                  <li key={s.id} className="flex flex-wrap justify-between gap-2 border-b border-border py-2">
                    <span>
                      <span className="font-semibold">{formatSharePercent(s.share_bps)}</span> from{" "}
                      {formatTimestampAsDate(s.effective_from)}
                    </span>
                    <span className="text-muted">set by {s.set_by ? (staffName.get(s.set_by) ?? "a staff member") : "—"}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="contract-names" className={cardClass}>
            <h2 id="contract-names" className="font-serif text-xl text-primary">
              Author names
            </h2>
            <p className="mt-1 text-sm text-muted">
              The names readers see on this author&rsquo;s books. Their books and sales count here.
            </p>
            {own.length > 0 ? (
              <ul className="mt-3 flex flex-col border-t border-border">
                {own.map((n) => (
                  <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2">
                    <Link
                      href={`${LIBRUM_HOME}/authors/${n.id}`}
                      className="focus-ring min-h-11 content-center rounded-sm font-semibold break-words text-primary underline-offset-2 hover:underline"
                    >
                      {n.name}
                    </Link>
                    <form action={unlinkLibrumAuthorNameAction.bind(null, author.id, n.id)}>
                      <button type="submit" className={buttonClasses("ghost", "sm", "min-h-11 rounded-full")}>
                        Take off
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm font-semibold">No author name yet.</p>
            )}
            {free.length > 0 ? (
              <form
                action={linkLibrumAuthorNameAction.bind(null, author.id)}
                className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
              >
                <label className="flex flex-1 flex-col gap-1 text-sm">
                  Give a name
                  <select name="pen_name_id" required className={formControlClasses}>
                    {free.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  className={buttonClasses("outline", "md", "min-h-11 self-start rounded-full sm:self-auto")}
                >
                  Give name
                </button>
              </form>
            ) : (
              <p className="mt-3 text-sm text-muted">
                Every author name already belongs to an author. Add a new name on{" "}
                <Link href={LIBRUM_HOME} className="text-primary underline underline-offset-2">
                  Librum&rsquo;s books
                </Link>
                .
              </p>
            )}
          </section>

          <section aria-labelledby="contract-details" className={cardClass}>
            <h2 id="contract-details" className="font-serif text-xl text-primary">
              Name and email
            </h2>
            <p className="mt-1 text-sm text-muted">Only staff see these. The sales link goes to this email.</p>
            <form action={saveLibrumAuthorAction.bind(null, author.id)} className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                Name
                <input
                  name="name"
                  type="text"
                  required
                  maxLength={LIBRUM_AUTHOR_NAME_MAX}
                  defaultValue={author.name}
                  className={formControlClasses}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Email
                <input
                  name="email"
                  type="email"
                  required
                  maxLength={LIBRUM_AUTHOR_EMAIL_MAX}
                  defaultValue={author.email}
                  className={formControlClasses}
                />
              </label>
              <button
                type="submit"
                className={buttonClasses("outline", "md", "min-h-11 justify-self-start rounded-full sm:col-span-2")}
              >
                Save
              </button>
            </form>
            {own.length === 0 && (
              <form action={removeLibrumAuthorAction.bind(null, author.id)} className="mt-4 border-t border-border pt-4">
                <button type="submit" className={buttonClasses("ghost", "sm", "min-h-11 rounded-full text-[#9b2c2c]")}>
                  Remove this author
                </button>
              </form>
            )}
          </section>
        </>
      )}
    </main>
  );
}
