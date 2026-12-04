import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff";
import { AUTHOR_BOOKS_BASE, LIBRUM_BOOKS_BASE, type EditorBase } from "@/lib/book-editor-copy";
import { readLibrumAccount, recordLibrumStaffAction, type LibrumStaffAction } from "@/lib/librum-publisher";
import {
  readAuthorPaymentDetailsReadinessAsStaff,
  readPaymentDetailsReadiness,
  type PaymentDetailsReadiness,
} from "@/lib/author-tax-readiness";
import type { RightsActingFor } from "@/lib/book-rights";

// PUB build 1 part 1 (lp1 a): the book editor's actions run for one of
// two callers.
//
//   * "author": the signed-in author, on their own books -- exactly as
//     before: the author's own session (RLS) for reads and the review
//     functions, auth.uid() in the database.
//   * "librum": an Owner or Admin (books.review) in Admin, on the Librum
//     account's books. The staff member is checked first, then the
//     Librum account is read; reads and writes of its rows go through the
//     service-role client, always bound to the Librum account's id, and
//     the review functions are the service-role-only _for versions,
//     which refuse any author but the Librum account.
//
// In both, uploads the browser stages before a save stay under the
// SIGNED-IN user's own "<uid>/tmp/..." keys (the Storage policies allow
// nothing else), so sessionUserId is what proves a temporary key, and
// authorId is whose book and whose final keys.

type SessionClient = Awaited<ReturnType<typeof createClient>>;

export type BookActorMode = "author" | "librum";

export type BookActor = {
  mode: BookActorMode;
  // The signed-in user's own session client and id.
  session: SessionClient;
  sessionUserId: string;
  // Whose book: the author, or the Librum account.
  authorId: string;
  // The client for the author's own rows (books, pen_names, series,
  // book_contributors, review functions): the session for an author,
  // the service-role client for Librum (every query names authorId).
  db: SessionClient;
  // Set for Librum only: the review functions' author argument.
  reviewFor: string | null;
  rightsFor: RightsActingFor | undefined;
  // The staff member, for Librum only.
  staffId: string | null;
  base: EditorBase;
  // Where a book that is not this caller's goes, and the new-book page.
  home: string;
  newBookPath: string;
  readPaymentDetails(): Promise<PaymentDetailsReadiness>;
  // One audit row for a Librum change; nothing for an author.
  record(action: LibrumStaffAction, targetId: string, metadata?: Record<string, string | number | boolean | null>): Promise<void>;
};

export async function authorBookActor(loginPath = "/login"): Promise<BookActor> {
  const session = await createClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  if (!user) {
    redirect(loginPath);
  }
  return {
    mode: "author",
    session,
    sessionUserId: user.id,
    authorId: user.id,
    db: session,
    reviewFor: null,
    rightsFor: undefined,
    staffId: null,
    base: AUTHOR_BOOKS_BASE,
    home: "/dashboard",
    newBookPath: "/dashboard/books/new",
    readPaymentDetails: () => readPaymentDetailsReadiness(session),
    record: async () => {},
  };
}

export const LIBRUM_HOME = "/admin/librum";
// lq1 a: that page's name, as Admin's menu shows it.
export const LIBRUM_HOME_LABEL = "Librum's books";

export async function librumBookActor(): Promise<BookActor> {
  const staff = await requireStaff("books.review");
  const session = await createClient();
  const admin = createAdminClient();
  const account = await readLibrumAccount(admin);
  if (account.kind !== "present") {
    redirect(LIBRUM_HOME);
  }
  const librumId = account.profileId;
  // The same client shape as the session's: both are supabase-js clients
  // on the same (untyped) schema.
  const db = admin as unknown as SessionClient;
  return {
    mode: "librum",
    session,
    sessionUserId: staff.userId,
    authorId: librumId,
    db,
    reviewFor: librumId,
    rightsFor: { db: admin, authorId: librumId },
    staffId: staff.userId,
    base: LIBRUM_BOOKS_BASE,
    home: LIBRUM_HOME,
    newBookPath: `${LIBRUM_BOOKS_BASE}/new`,
    readPaymentDetails: () => readAuthorPaymentDetailsReadinessAsStaff(admin, librumId),
    record: (action, targetId, metadata) =>
      recordLibrumStaffAction(admin, { actorId: staff.userId, action, targetId, metadata }),
  };
}

export function bookActorFor(mode: BookActorMode): Promise<BookActor> {
  return mode === "librum" ? librumBookActor() : authorBookActor();
}
