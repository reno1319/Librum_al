"use server";

import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  REVIEW_EMAILS_PATH,
  offColumn,
  parseOffToken,
  parseReviewEmailKind,
} from "@/lib/review-email-settings";

// REVIEW-EMAILS (rq3 a / rq7 a): the off/on button of the page. The
// token is the only key (no login): a well-formed token that matches no
// row changes nothing. Only the one column of the chosen kind changes.
export async function setReviewEmails(formData: FormData): Promise<void> {
  const token = parseOffToken(formData.get("t"));
  const kind = parseReviewEmailKind(formData.get("p"));
  const turnOff = formData.get("off") === "1";
  if (!token || !kind) redirect(REVIEW_EMAILS_PATH);

  const back = `${REVIEW_EMAILS_PATH}?t=${encodeURIComponent(token)}&p=${kind}`;
  const { error } = await createAdminClient()
    .from("email_preferences")
    .update({ [offColumn(kind)]: turnOff ? new Date().toISOString() : null })
    .eq("off_token", token);
  if (error) {
    console.error("setReviewEmails: update failed", { code: error.code ?? null });
    redirect(`${back}&gabim=1`);
  }
  redirect(back);
}
