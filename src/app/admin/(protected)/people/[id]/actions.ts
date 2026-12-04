"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/staff";
import { sendAccountSuspendedEmail, sendAccountSuspensionLiftedEmail } from "@/lib/email";
import { scheduleWaitingReaderEmails } from "@/lib/preorder-emails";
import { resolveMaintenanceMode } from "@/lib/maintenance-mode";
import { redirectForMaintenance } from "@/lib/maintenance-response";
import { readLibrumAccount, type LibrumAccountRead } from "@/lib/librum-publisher";
import {
  ACCESS_FIXED_SUCCESS_MESSAGE,
  ACCESS_RETRY_FAILED_MESSAGE,
  GENERIC_LIFT_ERROR_MESSAGE,
  LIBRUM_ACCOUNT_CHECK_FAILED_MESSAGE,
  LIBRUM_ACCOUNT_NOT_MANAGED_MESSAGE,
  LIFTED_SUCCESS_MESSAGE,
  LIFT_AUTH_STEP_FAILED_MESSAGE,
  LIFT_BAN_DURATION,
  RPC_NOT_AUTHENTICATED_MESSAGE,
  SUSPENDED_SUCCESS_MESSAGE,
  SUSPEND_AUTH_STEP_FAILED_MESSAGE,
  SUSPEND_BAN_DURATION,
  accessFixNeeded,
  mapLiftRpcError,
  mapSuspendRpcError,
  readUserId,
  validateSuspendForm,
} from "../suspension-logic";

// PEOPLE-2 (1a, 2a): Suspend, Lift, and "Try again" for the sign-in step.
// Same shape as the book takedown actions (books/actions.ts): the
// maintenance gate, then requireStaff("people.manage") as defense in
// depth, then the RPC through the staff member's OWN session client, so
// auth.uid() inside admin_suspend_account()/admin_lift_suspension() is
// that staff member and the RPC re-checks people.manage, staff, self and
// the reason itself. The account_suspensions row the RPC writes is the
// truth. The Supabase Auth ban follows it (service role, after the RPC
// committed); if that step fails the page says so and offers "Try
// again", and the middleware check still cuts the account off in the
// meantime because it also reads my_account_is_suspended(). The email is
// best effort, its address read only through the admin auth API, and
// never logged. redirect() stays outside every try/catch.

function personPath(userId: string): string {
  return `/admin/people/${userId}`;
}

function withQuery(path: string, key: "error" | "success", message: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(message)}`;
}

async function setBan(userId: string, banDuration: string): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: banDuration });
    if (error) {
      console.error("people: the auth ban step failed", { userId, banDuration, code: error.code ?? null });
      return false;
    }
    return true;
  } catch (banError) {
    console.error("people: the auth ban step threw", { userId, banDuration, error: banError });
    return false;
  }
}

// PUB audit r1 F1: the Librum account (src/lib/librum-publisher.ts) is
// banned from the start with no suspension row, and nobody signs in to
// it. Suspend, Lift and Try again refuse it before anything is written,
// and refuse when the Librum account can't be read (fails closed), so no
// click here can lift its ban.
async function refuseLibrumAccount(userId: string, backTo: string): Promise<void> {
  let account: LibrumAccountRead;
  try {
    account = await readLibrumAccount(createAdminClient());
  } catch (readError) {
    console.error("people: reading the Librum account threw", { error: readError });
    account = { kind: "unavailable" };
  }
  if (account.kind === "unavailable") {
    redirect(withQuery(backTo, "error", LIBRUM_ACCOUNT_CHECK_FAILED_MESSAGE));
  }
  if (account.kind === "present" && account.profileId === userId) {
    redirect(withQuery(backTo, "error", LIBRUM_ACCOUNT_NOT_MANAGED_MESSAGE));
  }
}

async function emailAccount(userId: string, send: (to: string) => Promise<void>, label: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data } = await admin.auth.admin.getUserById(userId);
    const email = data?.user?.email;
    if (email) await send(email);
  } catch (emailError) {
    console.error(`people: the ${label} email failed`, { userId, error: emailError });
  }
}

// The account's books, bundles, pen-name, series and author pages all
// change together, so the whole layout tree is revalidated.
function revalidateEverything(userId: string): void {
  for (const [path, type] of [
    ["/", "layout"],
    ["/admin/people", undefined],
    [personPath(userId), undefined],
  ] as const) {
    try {
      if (type) revalidatePath(path, type);
      else revalidatePath(path);
    } catch (revalidateError) {
      console.error("people: revalidatePath failed", { path, error: revalidateError });
    }
  }
}

export async function suspendAccountAsStaff(formData: FormData) {
  if (resolveMaintenanceMode(process.env.ALL_CUTOVER_MAINTENANCE_MODE)) {
    redirectForMaintenance("/admin/people");
  }

  await requireStaff("people.manage");

  const validation = validateSuspendForm(formData);
  if (!validation.ok) {
    const userId = readUserId(formData);
    redirect(withQuery(userId ? personPath(userId) : "/admin/people", "error", validation.error));
  }
  const backTo = personPath(validation.userId);
  await refuseLibrumAccount(validation.userId, backTo);

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_suspend_account", {
    p_user_id: validation.userId,
    p_reason: validation.reason,
  });

  if (error) {
    if (error.message === RPC_NOT_AUTHENTICATED_MESSAGE) {
      redirect(`/admin/login?next=${encodeURIComponent(backTo)}`);
    }
    if (error.code !== "40P01") {
      console.error("suspendAccountAsStaff: admin_suspend_account failed", { userId: validation.userId, code: error.code });
    }
    redirect(withQuery(backTo, "error", mapSuspendRpcError(error)));
  }

  const banned = await setBan(validation.userId, SUSPEND_BAN_DURATION);
  await emailAccount(validation.userId, sendAccountSuspendedEmail, "suspended");
  revalidateEverything(validation.userId);

  redirect(
    banned
      ? withQuery(backTo, "success", SUSPENDED_SUCCESS_MESSAGE)
      : withQuery(backTo, "error", SUSPEND_AUTH_STEP_FAILED_MESSAGE),
  );
}

export async function liftSuspensionAsStaff(formData: FormData) {
  if (resolveMaintenanceMode(process.env.ALL_CUTOVER_MAINTENANCE_MODE)) {
    redirectForMaintenance("/admin/people");
  }

  await requireStaff("people.manage");

  const userId = readUserId(formData);
  if (!userId) {
    redirect(withQuery("/admin/people", "error", GENERIC_LIFT_ERROR_MESSAGE));
  }
  const backTo = personPath(userId);
  await refuseLibrumAccount(userId, backTo);

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_lift_suspension", { p_user_id: userId });

  if (error) {
    if (error.message === RPC_NOT_AUTHENTICATED_MESSAGE) {
      redirect(`/admin/login?next=${encodeURIComponent(backTo)}`);
    }
    if (error.code !== "40P01") {
      console.error("liftSuspensionAsStaff: admin_lift_suspension failed", { userId, code: error.code });
    }
    redirect(withQuery(backTo, "error", mapLiftRpcError(error)));
  }

  const unbanned = await setBan(userId, LIFT_BAN_DURATION);
  await emailAccount(userId, sendAccountSuspensionLiftedEmail, "lifted");
  // BD16 P5 (Q4 a): a paused pre-order that couldn't come back ended as
  // cancelled; its waiting readers get the one "cancelled" email.
  scheduleWaitingReaderEmails("liftSuspensionAsStaff");
  revalidateEverything(userId);

  redirect(
    unbanned
      ? withQuery(backTo, "success", LIFTED_SUCCESS_MESSAGE)
      : withQuery(backTo, "error", LIFT_AUTH_STEP_FAILED_MESSAGE),
  );
}

// Brief check note 1: retries only the sign-in step, and only in the
// direction the account_suspensions row says. It bans only when an
// active suspension row exists for this id (which the RPC never writes
// for staff), and unbans only when none does, so it can never ban staff
// or unban a suspended account. Idempotent; no email.
export async function retryAccountAccessAsStaff(formData: FormData) {
  if (resolveMaintenanceMode(process.env.ALL_CUTOVER_MAINTENANCE_MODE)) {
    redirectForMaintenance("/admin/people");
  }

  await requireStaff("people.manage");

  const userId = readUserId(formData);
  if (!userId) {
    redirect(withQuery("/admin/people", "error", ACCESS_RETRY_FAILED_MESSAGE));
  }
  const backTo = personPath(userId);
  await refuseLibrumAccount(userId, backTo);

  let fix: ReturnType<typeof accessFixNeeded> | "failed";
  try {
    const admin = createAdminClient();
    const [suspension, authUser] = await Promise.all([
      admin
        .from("account_suspensions")
        .select("id")
        .eq("user_id", userId)
        .is("lifted_at", null)
        .maybeSingle<{ id: string }>(),
      admin.auth.admin.getUserById(userId),
    ]);
    if (suspension.error || authUser.error || !authUser.data?.user) {
      console.error("retryAccountAccessAsStaff: reading the account failed", {
        userId,
        suspension: suspension.error?.code ?? null,
        auth: authUser.error?.code ?? null,
      });
      fix = "failed";
    } else {
      fix = accessFixNeeded({
        activeSuspension: suspension.data !== null,
        bannedUntil: authUser.data.user.banned_until,
      });
    }
  } catch (readError) {
    console.error("retryAccountAccessAsStaff: reading the account threw", { userId, error: readError });
    fix = "failed";
  }

  if (fix === "failed") {
    redirect(withQuery(backTo, "error", ACCESS_RETRY_FAILED_MESSAGE));
  }
  if (fix === null) {
    redirect(withQuery(backTo, "success", ACCESS_FIXED_SUCCESS_MESSAGE));
  }

  const ok = await setBan(userId, fix === "ban" ? SUSPEND_BAN_DURATION : LIFT_BAN_DURATION);
  revalidateEverything(userId);
  redirect(withQuery(backTo, ok ? "success" : "error", ok ? ACCESS_FIXED_SUCCESS_MESSAGE : ACCESS_RETRY_FAILED_MESSAGE));
}
