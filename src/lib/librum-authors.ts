import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { isSupportedTransactionCurrency, type TransactionCurrency } from "@/lib/transaction-money";

// PUB build 2 (Renato 2026-12-05, "nx1 a"; design PUB-DESIGN-r3 pf1-pf4,
// b2q1-b2q5): the authors Librum publishes under contract. One author
// is a real person (name + email) with one or more of the Librum
// account's author names, and a share: a fixed percent of the price the
// reader paid (b2q1 a), set per author by an Owner only (pf4, b2q2 a),
// changed any time for later sales only (pf3 a). Each author sees their
// own sales on a private page reached by an emailed link that works for
// 30 days (pf1 a, address /botime/shitjet, b2q4 a).
//
// Every read and write here uses the service-role client the caller
// made after its own staff check, or (the author's page) after the
// database matched the link: all four librum_author* tables and their
// functions are service role only (migration 20261205100000).

type ServiceClient = ReturnType<typeof createAdminClient>;

export const LIBRUM_AUTHOR_SALES_PATH = "/botime/shitjet";
export const LIBRUM_AUTHOR_LINK_DAYS = 30;
// A link code from the database: 64 hex characters (like the gift links).
export const LIBRUM_AUTHOR_LINK_CODE = /^[0-9a-f]{64}$/;
export const LIBRUM_AUTHOR_NAME_MAX = 120;
export const LIBRUM_AUTHOR_EMAIL_MAX = 254;
// The request page never answers faster than this (audit L3): the
// database work for an author's email is a little longer than for
// anyone else's, and the email itself is sent after the answer.
export const LIBRUM_AUTHOR_REQUEST_MIN_MS = 1200;

// Waits until `minMs` have passed since `startedAt` (no wait if they
// already have).
export async function waitUntilElapsed(startedAt: number, minMs: number): Promise<void> {
  const left = startedAt + minMs - Date.now();
  if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
}

export type LibrumAuthor = {
  id: string;
  name: string;
  email: string;
  created_at: string;
};

export type LibrumAuthorShare = {
  share_bps: number;
  effective_from: string;
  set_by_name: string | null;
};

// One row per book and currency (currency null: free copies only).
export type LibrumAuthorSalesRow = {
  book_id: string;
  title: string;
  currency: string | null;
  copies_sold: number;
  free_copies: number;
  sales_minor: number;
  share_minor: number;
};

export type LibrumAuthorBookSales = {
  bookId: string;
  title: string;
  copiesSold: number;
  freeCopies: number;
  // Per currency, never added across currencies.
  sales: { currency: TransactionCurrency; amountMinor: number }[];
  share: { currency: TransactionCurrency; amountMinor: number }[];
};

export type LibrumAuthorSalesTotals = {
  books: LibrumAuthorBookSales[];
  copiesSold: number;
  freeCopies: number;
  sales: { currency: TransactionCurrency; amountMinor: number }[];
  share: { currency: TransactionCurrency; amountMinor: number }[];
};

function addTo(list: { currency: TransactionCurrency; amountMinor: number }[], currency: TransactionCurrency, amount: number) {
  const found = list.find((entry) => entry.currency === currency);
  if (found) found.amountMinor += amount;
  else list.push({ currency, amountMinor: amount });
}

// Shapes the database rows into one line per book plus totals. The
// money itself (which sales count, the percent on each sale's day,
// rounding) is the database's job: this only adds up what it returned,
// per currency.
export function summarizeLibrumAuthorSales(rows: LibrumAuthorSalesRow[]): LibrumAuthorSalesTotals {
  const byBook = new Map<string, LibrumAuthorBookSales>();
  const totals: LibrumAuthorSalesTotals = { books: [], copiesSold: 0, freeCopies: 0, sales: [], share: [] };
  for (const row of rows) {
    let book = byBook.get(row.book_id);
    if (!book) {
      book = { bookId: row.book_id, title: row.title, copiesSold: 0, freeCopies: 0, sales: [], share: [] };
      byBook.set(row.book_id, book);
      totals.books.push(book);
    }
    book.copiesSold += row.copies_sold;
    book.freeCopies += row.free_copies;
    totals.copiesSold += row.copies_sold;
    totals.freeCopies += row.free_copies;
    if (row.currency !== null && isSupportedTransactionCurrency(row.currency)) {
      addTo(book.sales, row.currency, row.sales_minor);
      addTo(book.share, row.currency, row.share_minor);
      addTo(totals.sales, row.currency, row.sales_minor);
      addTo(totals.share, row.currency, row.share_minor);
    }
  }
  return totals;
}

// "40%" / "37,5%" (Albanian decimal comma; basis points to percent).
// The share in force now: shares come newest first, so the first one that
// has already started. A share set for later is not the current one yet.
export function currentLibrumAuthorShare<T extends { effective_from: string }>(
  sharesNewestFirst: readonly T[],
  at: Date = new Date(),
): T | null {
  const now = at.getTime();
  return sharesNewestFirst.find((s) => new Date(s.effective_from).getTime() <= now) ?? null;
}

// A sent link still opens the sales page: not stopped by a newer link and
// not past its 30 days.
export function librumAuthorLinkWorks(
  link: { revoked_at: string | null; expires_at: string },
  at: Date = new Date(),
): boolean {
  return link.revoked_at === null && new Date(link.expires_at).getTime() > at.getTime();
}

export function formatSharePercent(shareBps: number): string {
  const whole = Math.trunc(shareBps / 100);
  const rest = shareBps % 100;
  if (rest === 0) return `${whole}%`;
  const fraction = String(rest).padStart(2, "0").replace(/0$/, "");
  return `${whole},${fraction}%`;
}

// The Owner types a percent such as "40" or "37,5" / "37.5": up to two
// decimals, 0 to 100. Returns basis points, or null if it isn't one.
export function parseSharePercent(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().replace(/%$/, "").trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > 10000) return null;
  return bps;
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeLibrumAuthorEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length === 0 || email.length > LIBRUM_AUTHOR_EMAIL_MAX || !EMAIL_SHAPE.test(email)) return null;
  return email;
}

export function normalizeLibrumAuthorName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length === 0 || name.length > LIBRUM_AUTHOR_NAME_MAX) return null;
  return name;
}

export type LibrumAuthorSalesRead = { ok: true; totals: LibrumAuthorSalesTotals } | { ok: false };

// The author's sales, read by the database for one author (Admin) or
// for one link code (the author's page). A failed read is never shown as
// "no sales".
export async function readLibrumAuthorSales(admin: ServiceClient, librumAuthorId: string): Promise<LibrumAuthorSalesRead> {
  const { data, error } = await admin.rpc("librum_author_sales", { p_librum_author_id: librumAuthorId });
  if (error) {
    console.error("readLibrumAuthorSales: read failed", { code: error.code ?? null });
    return { ok: false };
  }
  return { ok: true, totals: summarizeLibrumAuthorSales((data ?? []) as LibrumAuthorSalesRow[]) };
}

export type LibrumAuthorLinkView = {
  author: { id: string; name: string };
  share: LibrumAuthorShare | null;
  expiresAt: string;
};

// The author's page: the database matches the code (never stored, only
// its hash), checks it hasn't run out, and returns whose page it is.
export async function readLibrumAuthorLink(admin: ServiceClient, code: string): Promise<LibrumAuthorLinkView | null | "failed"> {
  if (!LIBRUM_AUTHOR_LINK_CODE.test(code)) return null;
  const { data, error } = await admin
    .rpc("librum_author_link_open", { p_code: code })
    .maybeSingle<{ librum_author_id: string; name: string; share_bps: number | null; share_from: string | null; expires_at: string }>();
  if (error) {
    console.error("readLibrumAuthorLink: read failed", { code: error.code ?? null });
    return "failed";
  }
  if (!data) return null;
  return {
    author: { id: data.librum_author_id, name: data.name },
    share:
      data.share_bps === null || data.share_from === null
        ? null
        : { share_bps: data.share_bps, effective_from: data.share_from, set_by_name: null },
    expiresAt: data.expires_at,
  };
}
