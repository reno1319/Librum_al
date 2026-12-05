"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { LIBRUM_HOME } from "@/lib/book-actor";
import {
  normalizeLibrumAuthorEmail,
  normalizeLibrumAuthorName,
  parseSharePercent,
} from "@/lib/librum-authors";
import { sendLibrumAuthorSalesLinkEmail, settleLibrumAuthorLink } from "@/lib/librum-author-emails";
import {
  LIBRUM_AUTHOR_ADDED,
  LIBRUM_AUTHOR_BAD_EMAIL,
  LIBRUM_AUTHOR_BAD_NAME,
  LIBRUM_AUTHOR_BAD_SHARE,
  LIBRUM_AUTHOR_EMAIL_TAKEN,
  LIBRUM_AUTHOR_FAILED,
  LIBRUM_AUTHOR_HAS_SALES,
  LIBRUM_AUTHOR_LINK_NOT_SENT,
  LIBRUM_AUTHOR_LINK_SENT,
  LIBRUM_AUTHOR_NAME_LINKED,
  LIBRUM_AUTHOR_NAME_TAKEN,
  LIBRUM_AUTHOR_NAME_UNLINKED,
  LIBRUM_AUTHOR_OWNER_ONLY,
  LIBRUM_AUTHOR_REMOVED,
  LIBRUM_AUTHOR_SAVED,
  LIBRUM_AUTHOR_SHARE_SAVED,
  LIBRUM_AUTHOR_STILL_HAS_NAMES,
} from "./messages";

// PUB build 2 (pf3 a, pf4 a, b2q1 a, b2q2 a): Owner and Admin (the
// books.review permission, like the rest of Librum's books) add authors,
// fix a name or email, give them author names and send their sales
// link. Only an Owner sets a share (the database checks it again). Every
// write is one database function that also writes the Audit log row
// with the staff member's id, so a change is never saved unrecorded.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function withQuery(path: string, key: "error" | "success", message: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(message)}`;
}

function contractPage(id: string) {
  return `${LIBRUM_HOME}/contracts/${id}`;
}

// Database refusals that mean something to staff; anything else is
// "couldn't save".
function refusalMessage(error: { message?: string } | null): string {
  const text = error?.message ?? "";
  if (text.includes("LBA01")) return LIBRUM_AUTHOR_EMAIL_TAKEN;
  if (text.includes("LBA02")) return LIBRUM_AUTHOR_OWNER_ONLY;
  if (text.includes("LBA03")) return LIBRUM_AUTHOR_NAME_TAKEN;
  if (text.includes("LBA04")) return LIBRUM_AUTHOR_STILL_HAS_NAMES;
  if (text.includes("LBA05")) return LIBRUM_AUTHOR_HAS_SALES;
  return LIBRUM_AUTHOR_FAILED;
}

export async function addLibrumAuthorAction(formData: FormData) {
  const staff = await requireStaff("books.review");
  const name = normalizeLibrumAuthorName(formData.get("name"));
  if (!name) redirect(withQuery(LIBRUM_HOME, "error", LIBRUM_AUTHOR_BAD_NAME));
  const email = normalizeLibrumAuthorEmail(formData.get("email"));
  if (!email) redirect(withQuery(LIBRUM_HOME, "error", LIBRUM_AUTHOR_BAD_EMAIL));
  let shareBps: number | null = null;
  if (staff.role === "owner") {
    shareBps = parseSharePercent(formData.get("share"));
    if (shareBps === null) redirect(withQuery(LIBRUM_HOME, "error", LIBRUM_AUTHOR_BAD_SHARE));
  }

  const { data, error } = await createAdminClient().rpc("librum_author_add", {
    p_actor_id: staff.userId,
    p_name: name,
    p_email: email,
    p_share_bps: shareBps,
  });
  if (error || typeof data !== "string") redirect(withQuery(LIBRUM_HOME, "error", refusalMessage(error)));
  revalidatePath(LIBRUM_HOME);
  redirect(withQuery(contractPage(data), "success", LIBRUM_AUTHOR_ADDED));
}

export async function saveLibrumAuthorAction(id: string, formData: FormData) {
  const staff = await requireStaff("books.review");
  if (!UUID.test(id)) redirect(withQuery(LIBRUM_HOME, "error", LIBRUM_AUTHOR_FAILED));
  const page = contractPage(id);
  const name = normalizeLibrumAuthorName(formData.get("name"));
  if (!name) redirect(withQuery(page, "error", LIBRUM_AUTHOR_BAD_NAME));
  const email = normalizeLibrumAuthorEmail(formData.get("email"));
  if (!email) redirect(withQuery(page, "error", LIBRUM_AUTHOR_BAD_EMAIL));

  const { error } = await createAdminClient().rpc("librum_author_save", {
    p_actor_id: staff.userId,
    p_librum_author_id: id,
    p_name: name,
    p_email: email,
  });
  if (error) redirect(withQuery(page, "error", refusalMessage(error)));
  revalidatePath(LIBRUM_HOME);
  redirect(withQuery(page, "success", LIBRUM_AUTHOR_SAVED));
}

export async function setLibrumAuthorShareAction(id: string, formData: FormData) {
  const staff = await requireStaff("books.review");
  if (!UUID.test(id)) redirect(withQuery(LIBRUM_HOME, "error", LIBRUM_AUTHOR_FAILED));
  const page = contractPage(id);
  if (staff.role !== "owner") redirect(withQuery(page, "error", LIBRUM_AUTHOR_OWNER_ONLY));
  const shareBps = parseSharePercent(formData.get("share"));
  if (shareBps === null) redirect(withQuery(page, "error", LIBRUM_AUTHOR_BAD_SHARE));

  const { error } = await createAdminClient().rpc("librum_author_set_share", {
    p_actor_id: staff.userId,
    p_librum_author_id: id,
    p_share_bps: shareBps,
  });
  if (error) redirect(withQuery(page, "error", refusalMessage(error)));
  revalidatePath(LIBRUM_HOME);
  redirect(withQuery(page, "success", LIBRUM_AUTHOR_SHARE_SAVED));
}

export async function linkLibrumAuthorNameAction(id: string, formData: FormData) {
  const staff = await requireStaff("books.review");
  if (!UUID.test(id)) redirect(withQuery(LIBRUM_HOME, "error", LIBRUM_AUTHOR_FAILED));
  const page = contractPage(id);
  const penNameId = formData.get("pen_name_id");
  if (typeof penNameId !== "string" || !UUID.test(penNameId)) redirect(withQuery(page, "error", LIBRUM_AUTHOR_FAILED));

  const { error } = await createAdminClient().rpc("librum_author_name_link", {
    p_actor_id: staff.userId,
    p_librum_author_id: id,
    p_pen_name_id: penNameId,
  });
  if (error) redirect(withQuery(page, "error", refusalMessage(error)));
  revalidatePath(LIBRUM_HOME);
  redirect(withQuery(page, "success", LIBRUM_AUTHOR_NAME_LINKED));
}

export async function unlinkLibrumAuthorNameAction(id: string, penNameId: string) {
  const staff = await requireStaff("books.review");
  if (!UUID.test(id) || !UUID.test(penNameId)) redirect(withQuery(LIBRUM_HOME, "error", LIBRUM_AUTHOR_FAILED));
  const page = contractPage(id);

  const { error } = await createAdminClient().rpc("librum_author_name_unlink", {
    p_actor_id: staff.userId,
    p_librum_author_id: id,
    p_pen_name_id: penNameId,
  });
  if (error) redirect(withQuery(page, "error", refusalMessage(error)));
  revalidatePath(LIBRUM_HOME);
  redirect(withQuery(page, "success", LIBRUM_AUTHOR_NAME_UNLINKED));
}

export async function removeLibrumAuthorAction(id: string) {
  const staff = await requireStaff("books.review");
  if (!UUID.test(id)) redirect(withQuery(LIBRUM_HOME, "error", LIBRUM_AUTHOR_FAILED));

  const { error } = await createAdminClient().rpc("librum_author_remove", {
    p_actor_id: staff.userId,
    p_librum_author_id: id,
  });
  if (error) redirect(withQuery(contractPage(id), "error", refusalMessage(error)));
  revalidatePath(LIBRUM_HOME);
  redirect(withQuery(LIBRUM_HOME, "success", LIBRUM_AUTHOR_REMOVED));
}

// pf1 a: "Send link". A new 30-day link. The email goes to the address on
// file, never to one typed here. fx5 a (migration 20261205120000): once
// it is sent, the author's older links stop working; if it could not be
// sent, the new link is deleted and the older ones keep working.
export async function sendLibrumAuthorLinkAction(id: string) {
  const staff = await requireStaff("books.review");
  if (!UUID.test(id)) redirect(withQuery(LIBRUM_HOME, "error", LIBRUM_AUTHOR_FAILED));
  const page = contractPage(id);

  const { data, error } = await createAdminClient()
    .rpc("librum_author_new_link", { p_actor_id: staff.userId, p_librum_author_id: id })
    .maybeSingle<{ code: string; email: string; name: string; expires_at: string }>();
  if (error || !data) redirect(withQuery(page, "error", refusalMessage(error)));
  const sent = await sendLibrumAuthorSalesLinkEmail(data.email, {
    name: data.name,
    code: data.code,
    expiresAt: data.expires_at,
  });
  await settleLibrumAuthorLink(data.code, sent);
  revalidatePath(page);
  if (!sent) redirect(withQuery(page, "error", LIBRUM_AUTHOR_LINK_NOT_SENT));
  redirect(withQuery(page, "success", LIBRUM_AUTHOR_LINK_SENT));
}
