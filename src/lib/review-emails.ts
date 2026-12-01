import type { createAdminClient } from "@/lib/supabase/admin";
import { resolveSiteOrigin } from "@/lib/site-url";
import { resolveBookByline } from "@/lib/book-byline";
import { SUPPORT_EMAIL } from "@/lib/contact";
import {
  authorNewReviewEmail,
  readerReviewRequestEmail,
  sendEmail,
  sendEmailBatch,
} from "@/lib/email";
import { reviewEmailsOffUrl } from "@/lib/review-email-settings";

type Admin = ReturnType<typeof createAdminClient>;

// REVIEW-EMAILS (idea 34 + X3, Renato 11-30). Both claims are made in
// the database BEFORE anything is sent (migration 20261130210000), so a
// reader or author gets each email at most once, never twice. No
// account id or address is ever logged.

// Resend's free plan allows 100 emails a day; the daily job sends at
// most this many review requests, so purchase and other emails always
// have room. The rest wait for the next day (oldest first).
export const REVIEW_REQUESTS_PER_DAY = 50;

type ClaimedRequest = {
  user_id: string;
  book_id: string;
  title: string;
  pen_name: string | null;
  original_author: string | null;
  off_token: string | null;
};

export type ReviewRequestRun =
  | { ok: true; counts: { claimed: number; sent: number; noAddress: number; retryTomorrow: number; unclear: number } }
  | { ok: false };

// Idea 34 (rq1 a, rq2 a, rq4 a): the daily run. Who is due is decided
// by claim_review_request_emails; this only builds and sends the emails.
// A row whose email Resend DEFINITELY refused (nothing sent: no key, a
// 4xx refusal such as the daily limit) is taken back, so that reader is
// asked the next day. An unclear outcome stays marked (never twice).
export async function runReviewRequestEmails(
  admin: Admin,
  { limit = REVIEW_REQUESTS_PER_DAY }: { limit?: number } = {},
): Promise<ReviewRequestRun> {
  const { data, error } = await admin.rpc("claim_review_request_emails", { p_limit: limit });
  if (error) {
    console.error("review-emails: the claim failed", { code: error.code ?? null });
    return { ok: false };
  }
  const claimed = (data ?? []) as ClaimedRequest[];
  const origin = resolveSiteOrigin();

  const ready: { row: ClaimedRequest; to: string }[] = [];
  let noAddress = 0;
  for (const row of claimed) {
    const { data: found } = await admin.auth.admin.getUserById(row.user_id);
    const to = found?.user?.email ?? null;
    if (!to || !row.off_token) {
      noAddress += 1;
      continue;
    }
    ready.push({ row, to });
  }

  const messages = ready.map(({ row, to }) => ({
    to,
    ...readerReviewRequestEmail({
      title: row.title,
      authorName: resolveBookByline({
        pen: row.pen_name ? { id: "", name: row.pen_name } : null,
        original_author: row.original_author,
      }),
      bookId: row.book_id,
      offUrl: reviewEmailsOffUrl(origin, row.off_token as string, "lexues"),
    }),
  }));

  const result = await sendEmailBatch(messages, { permissive: true });

  let retryTomorrow = 0;
  for (const index of result.notSent) {
    const { row } = ready[index];
    const { error: backError } = await admin
      .from("review_request_emails")
      .delete()
      .eq("user_id", row.user_id)
      .eq("book_id", row.book_id);
    if (backError) console.error("review-emails: taking a claim back failed", { code: backError.code ?? null });
    else retryTomorrow += 1;
  }

  const notSent = new Set([...result.notSent, ...result.invalid, ...result.unknown]);
  return {
    ok: true,
    counts: {
      claimed: claimed.length,
      sent: messages.length - notSent.size,
      noAddress,
      retryTomorrow,
      unclear: result.unknown.length,
    },
  };
}

type ClaimedAuthorEmail = {
  author_id: string;
  book_id: string;
  book_title: string;
  rating: number;
  review_title: string | null;
  review_body: string | null;
  reviewer_name: string | null;
  off_token: string | null;
  send: boolean;
};

// X3 (rq5 a, rq6 a): called after staff approve a review. The claim
// marks the review as told even when the author turned these emails off
// (send = false), so nothing old is sent if they turn them back on.
// Best effort: a failure is logged, never thrown.
export async function notifyAuthorOfApprovedReview(admin: Admin, reviewId: string): Promise<void> {
  const { data, error } = await admin.rpc("claim_review_author_email", { p_review_id: reviewId });
  if (error) {
    console.error("review-emails: the author claim failed", { code: error.code ?? null });
    return;
  }
  const row = ((data ?? []) as ClaimedAuthorEmail[])[0];
  if (!row || !row.send || !row.off_token) return;

  const { data: found } = await admin.auth.admin.getUserById(row.author_id);
  const to = found?.user?.email;
  if (!to) return;

  const { subject, html } = authorNewReviewEmail({
    bookTitle: row.book_title,
    bookId: row.book_id,
    rating: row.rating,
    reviewTitle: row.review_title,
    reviewBody: row.review_body,
    reviewerName: row.reviewer_name,
    offUrl: reviewEmailsOffUrl(resolveSiteOrigin(), row.off_token, "autor"),
  });
  await sendEmail(to, subject, html, { replyTo: SUPPORT_EMAIL });
}
