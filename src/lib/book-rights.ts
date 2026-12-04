import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolvePublicAuthorName } from "@/lib/author-name";
import { RIGHTS_STATEMENT_VERSION, RIGHTS_STATEMENTS, isRightsBasis } from "@/lib/rights-statements";
import { isSchemaFeatureOffError, logSchemaFeatureOffOnce } from "@/lib/schema-feature-off";
import { TERMS_VERSION } from "@/lib/agreement-records";
import { ACCEPT_TERMS_TEXT, WORLDWIDE_RIGHTS_TEXT } from "@/lib/book-pricing";
import type { BookRightsDeclaration } from "@/lib/types";

// BOOK-PEN-NAME-RIGHTS-CHOICE-1: recording and reading an author's rights
// declaration for a book (public.book_rights_declarations, migration
// 20261018091237). Server-only helpers, not Server Actions: F4 calls them
// from its own actions (Add a book, Edit, the publish gate), which run the
// maintenance and recovery gates first.
//
// The table is append-only and anon/authenticated hold no write on it, so
// the one insert goes through the service role, and only after the
// session client has proved the caller is signed in and owns the book.
// Every value in the row comes from the server: the book id and title
// from the owned row, the author id from auth.getUser(), the public name
// from the caller's own profile, and the sentence and its version from
// RIGHTS_STATEMENTS. The client supplies only the book id to look up and
// which of the two bases it chose.

const FEATURE = "book rights declarations";

// PUB build 1: a Librum book edited from Admin. The caller has already
// checked the staff member and that the book is the Librum account's;
// db is then the service-role client and authorId the Librum account,
// and every read below is bound to that author. The declaration is the
// Librum account's own (staff tick the boxes for it; the audit log says
// who). Without it, nothing changes: the signed-in author's session.
export type RightsActingFor = {
  db: Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createAdminClient>;
  authorId: string;
};

export type RecordRightsDeclarationRefusal =
  | "invalid_basis"
  | "unauthenticated"
  | "not_owner"
  | "no_author_name"
  | "feature_off"
  | "error";

export type RecordRightsDeclarationResult =
  | { ok: true; declaration: BookRightsDeclaration }
  | { ok: false; reason: RecordRightsDeclarationRefusal };

// BD15 P4 (Renato 11-04, Q2 a): "Send for review" records one more row
// with the book's current basis, carrying the two Pricing ticks the
// author gave for THIS send, so every send has its own dated proof. The
// version names the rights wording, this send wording and the Terms the
// tick points at; the text is the rights sentence followed by both ticks.
// D1: send-v2 = tick 2 reads "Pranoj Kushtet e Librum për autorët"
// (send-v1 rows: "Konfirmoj që kam të drejtat e këtij libri dhe pranoj
// Kushtet e Librum për autorët").
export const SEND_CONFIRMATION_VERSION = "send-v2";

export function sendConfirmationStatement(basis: keyof typeof RIGHTS_STATEMENTS): {
  version: string;
  text: string;
} {
  return {
    version: `${RIGHTS_STATEMENT_VERSION}+${SEND_CONFIRMATION_VERSION}+${TERMS_VERSION}`,
    text: `${RIGHTS_STATEMENTS[basis].text}. ${WORLDWIDE_RIGHTS_TEXT}. ${ACCEPT_TERMS_TEXT}`,
  };
}

export async function recordRightsDeclaration(
  bookId: string,
  basis: unknown,
  options: { atSend?: boolean; actingFor?: RightsActingFor } = {},
): Promise<RecordRightsDeclarationResult> {
  if (!isRightsBasis(basis)) return { ok: false, reason: "invalid_basis" };

  let supabase: RightsActingFor["db"];
  let user: { id: string } | null;
  if (options.actingFor) {
    supabase = options.actingFor.db;
    user = { id: options.actingFor.authorId };
  } else {
    const session = await createClient();
    supabase = session;
    user = (await session.auth.getUser()).data.user;
  }
  if (!user) return { ok: false, reason: "unauthenticated" };

  const { data: book, error: bookError } = await supabase
    .from("books")
    // PEN-NAMES-1 (16a): the book's pen name too, through the author's
    // own pen_names rows (RLS).
    .select("id, title, pen:pen_names!books_pen_name_id_fkey(name)")
    .eq("id", bookId)
    .eq("author_id", user.id)
    .maybeSingle<{ id: string; title: string; pen: { name: string } | null }>();
  if (bookError) {
    console.error("recordRightsDeclaration: book lookup failed:", bookError);
    return { ok: false, reason: "error" };
  }
  if (!book) return { ok: false, reason: "not_owner" };

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("display_name, public_author_name")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) {
    console.error("recordRightsDeclaration: profile lookup failed:", profileError);
    return { ok: false, reason: "error" };
  }
  // author_public_name is NOT NULL: refuse here instead of letting the
  // insert fail with 23502 when no profile row was loaded.
  const authorPublicName = resolvePublicAuthorName(profile);
  if (!authorPublicName || !authorPublicName.trim()) return { ok: false, reason: "no_author_name" };

  const statement = options.atSend
    ? sendConfirmationStatement(basis)
    : { version: RIGHTS_STATEMENT_VERSION, text: RIGHTS_STATEMENTS[basis].text };
  const { data: declaration, error: insertError } = await createAdminClient()
    .from("book_rights_declarations")
    .insert({
      book_id: book.id,
      book_title: book.title,
      author_id: user.id,
      author_public_name: authorPublicName,
      // 16a: the pen name the book is published under, beside the
      // account's author name (as today).
      pen_name: book.pen?.name ?? null,
      basis,
      statement_version: statement.version,
      statement_text: statement.text,
    })
    .select("*")
    .single();
  if (insertError) {
    if (isSchemaFeatureOffError(insertError)) {
      logSchemaFeatureOffOnce(FEATURE, insertError);
      return { ok: false, reason: "feature_off" };
    }
    console.error("recordRightsDeclaration: insert failed:", insertError);
    return { ok: false, reason: "error" };
  }
  if (!declaration) return { ok: false, reason: "error" };

  return { ok: true, declaration: declaration as BookRightsDeclaration };
}

// F4: the publish gate's three-way read of a book's current declaration
// (its newest row), with the caller's own session: RLS shows an author
// only their own declarations. `none` means the read worked and found
// nothing; `unavailable` means it could not be answered -- signed out,
// before the migration (feature off), or any read error. performPublish
// refuses on both, with different messages (missing_rights /
// rights_unavailable), so the gate fails closed and never mistakes "we
// couldn't tell" for "no choice yet".
export type RightsDeclarationState =
  | { kind: "present"; declaration: BookRightsDeclaration }
  | { kind: "none" }
  | { kind: "unavailable" };

export async function getRightsDeclarationState(
  bookId: string,
  actingFor?: RightsActingFor,
): Promise<RightsDeclarationState> {
  let query;
  if (actingFor) {
    query = actingFor.db
      .from("book_rights_declarations")
      .select("*")
      .eq("book_id", bookId)
      .eq("author_id", actingFor.authorId);
  } else {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { kind: "unavailable" };
    query = supabase.from("book_rights_declarations").select("*").eq("book_id", bookId);
  }

  const { data, error } = await query
    .order("declared_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    if (isSchemaFeatureOffError(error)) {
      logSchemaFeatureOffOnce(FEATURE, error);
    } else {
      console.error("getRightsDeclarationState: read failed:", error);
    }
    return { kind: "unavailable" };
  }
  if (!data) return { kind: "none" };
  return { kind: "present", declaration: data as BookRightsDeclaration };
}

// The book's current declaration (its newest row), or null when there is
// none, when the caller is signed out, before the migration, or on any
// error -- a caller gating on it therefore fails closed. The publish gate
// uses getRightsDeclarationState above, which tells those cases apart.
export async function getCurrentRightsDeclaration(bookId: string): Promise<BookRightsDeclaration | null> {
  const state = await getRightsDeclarationState(bookId);
  return state.kind === "present" ? state.declaration : null;
}
