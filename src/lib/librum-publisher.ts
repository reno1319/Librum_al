import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";

// PUB build 1 part 1 (Renato 2026-12-03, pe1 a, lp1-lp7): the Librum
// account. Librum publishes books for authors who do not self-publish;
// those books belong to this one account, which nobody signs in to.
// Owner and Admin staff edit its books from Admin with their own logins
// (src/lib/book-actor.ts) and every change is recorded with their id in
// admin_audit_log (record_librum_staff_action, migration
// 20261203210000).
//
// Every call here takes the service-role client the caller made after
// its own staff check: librum_publisher_account and the two functions
// are service role only.

type ServiceClient = ReturnType<typeof createAdminClient>;

// lp2 a: the account's address. Author emails for Librum's books (review
// results and the like) go here; Renato sets up its forwarding before
// the account is made on Production.
export const LIBRUM_ACCOUNT_EMAIL = "botime@librum.al";

// The account's own name, which is also its default pen name (the
// pen-name triggers make it). It is never offered as an author name for
// a book: every Librum book names the real author (lp6 a: the publisher,
// "Botuesi", is Librum).
export const LIBRUM_ACCOUNT_NAME = "Librum";

// About a hundred years: no sign-in of any kind (password, Google,
// "forgot password") while the account exists.
export const LIBRUM_ACCOUNT_BAN = "876000h";

export type LibrumAccountRead = { kind: "present"; profileId: string } | { kind: "none" } | { kind: "unavailable" };

export async function readLibrumAccount(admin: ServiceClient): Promise<LibrumAccountRead> {
  const { data, error } = await admin
    .from("librum_publisher_account")
    .select("profile_id")
    .maybeSingle<{ profile_id: string }>();
  if (error) {
    console.error("readLibrumAccount: read failed", { code: error.code ?? null });
    return { kind: "unavailable" };
  }
  if (!data || typeof data.profile_id !== "string") return { kind: "none" };
  return { kind: "present", profileId: data.profile_id };
}

export type LibrumStaffAction =
  | "librum.book_created"
  | "librum.book_details_saved"
  | "librum.book_content_saved"
  | "librum.book_pricing_saved"
  | "librum.book_sent_for_review"
  | "librum.book_review_cancelled"
  | "librum.book_published"
  | "librum.series_created"
  | "librum.author_name_added"
  | "librum.author_name_saved"
  // PUB part 2 (lp2-1 a).
  | "librum.book_changes_discarded"
  | "librum.book_unpublished"
  | "librum.book_deleted"
  | "librum.preorder_cancelled"
  | "librum.preorder_date_moved"
  | "librum.sale_saved"
  | "librum.sale_ended";

// One audit row for a staff change to a Librum book, series or author
// name. Recorded after the change is saved; a failed record is logged
// and never undoes the change (the same rule as every other admin audit
// write in the app).
export async function recordLibrumStaffAction(
  admin: ServiceClient,
  entry: { actorId: string; action: LibrumStaffAction; targetId: string; metadata?: Record<string, string | number | boolean | null> },
): Promise<void> {
  try {
    const { error } = await admin.rpc("record_librum_staff_action", {
      p_actor_id: entry.actorId,
      p_action: entry.action,
      p_target_id: entry.targetId,
      p_metadata: entry.metadata ?? {},
    });
    if (error) {
      console.error("recordLibrumStaffAction: not recorded", { action: entry.action, code: error.code ?? null });
    }
  } catch {
    console.error("recordLibrumStaffAction: not recorded", { action: entry.action });
  }
}

export type CreateLibrumAccountResult =
  | { ok: true; created: boolean }
  | { ok: false; reason: "email_taken" | "failed" };

// "Create the Librum account" (Owner only; the database checks it too).
// A new auth user for botime@librum.al, banned from the start, then
// create_librum_publisher_account makes it the Librum account. An
// address already in use is refused, never taken over. If the second
// step fails, the new auth user is removed again.
export async function createLibrumAccount(admin: ServiceClient, actorId: string): Promise<CreateLibrumAccountResult> {
  const existing = await readLibrumAccount(admin);
  if (existing.kind === "present") return { ok: true, created: false };
  if (existing.kind === "unavailable") return { ok: false, reason: "failed" };

  const { data: made, error: makeError } = await admin.auth.admin.createUser({
    email: LIBRUM_ACCOUNT_EMAIL,
    email_confirm: true,
    ban_duration: LIBRUM_ACCOUNT_BAN,
  });
  if (makeError || !made?.user) {
    const code = (makeError as { code?: string } | null)?.code ?? null;
    if (code === "email_exists" || code === "user_already_exists") return { ok: false, reason: "email_taken" };
    console.error("createLibrumAccount: auth user not made", { code });
    return { ok: false, reason: "failed" };
  }
  const userId = made.user.id;

  const removeNewUser = async () => {
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) console.error("createLibrumAccount: new auth user not removed after a failure", { code: error.code ?? null });
  };

  // The ban is checked, and set again if the create call did not keep it.
  if (!made.user.banned_until) {
    const { error: banError } = await admin.auth.admin.updateUserById(userId, { ban_duration: LIBRUM_ACCOUNT_BAN });
    if (banError) {
      console.error("createLibrumAccount: ban not set", { code: banError.code ?? null });
      await removeNewUser();
      return { ok: false, reason: "failed" };
    }
  }

  const { data: outcome, error: rpcError } = await admin.rpc("create_librum_publisher_account", {
    p_profile_id: userId,
    p_actor_id: actorId,
  });
  if (rpcError || (outcome !== "created" && outcome !== "exists")) {
    console.error("createLibrumAccount: account not made", { code: rpcError?.code ?? null });
    await removeNewUser();
    return { ok: false, reason: "failed" };
  }
  if (outcome === "exists") {
    // Another Owner made it at the same moment.
    await removeNewUser();
    return { ok: true, created: false };
  }
  return { ok: true, created: true };
}
