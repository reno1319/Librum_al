"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { notifyAuthorOfApprovedReview } from "@/lib/review-emails";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/staff";
import {
  READER_REVIEWS_PATH,
  REVIEW_APPROVED_MESSAGE,
  REVIEW_NAME_CLEARED_MESSAGE,
  REVIEW_NAME_SAVED_MESSAGE,
  REVIEW_REJECTED_MESSAGE,
  STAFF_GENERIC_ERROR_MESSAGE,
  approveFailure,
  isSeenTimestamp,
  isUuid,
  rejectFailure,
  setNameFailure,
  validateRejectForm,
  validateReviewName,
} from "./reader-review-logic";
import {
  BULK_PICK_FIELD,
  emptyReviewBulkCounts,
  encodeReviewBulk,
  parseReviewPicks,
  tallyReviewResult,
} from "../../bulk-select-logic";

// BD13: approve or reject a reader review, and change or clear a
// reader's public review name. requireStaff("reports.resolve") (owner,
// admin, moderator: Q3a) first; the database functions check the same
// permission themselves, lock the row, refuse a version the reader
// changed since the page was opened, and write the audit log. They run
// with the request client, so auth.uid() is the staff member.
// redirect() stays outside every try/catch.

function withQuery(path: string, key: "error" | "success", message: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(message)}`;
}

// X3 (rq5 a): after the response, tell each approved review's author,
// once (the database marks it before the send). Never blocks or fails
// the approval.
function notifyAuthorsAfterResponse(reviewIds: string[]): void {
  if (reviewIds.length === 0) return;
  after(async () => {
    try {
      const admin = createAdminClient();
      for (const reviewId of reviewIds) await notifyAuthorOfApprovedReview(admin, reviewId);
    } catch (error) {
      console.error("reader-reviews: the author email failed", error);
    }
  });
}

function revalidateBook(bookId: unknown): void {
  revalidatePath(READER_REVIEWS_PATH);
  revalidatePath("/admin");
  if (isUuid(bookId)) revalidatePath(`/libra/${bookId}`);
}

export async function approveReaderReviewAsStaff(formData: FormData): Promise<void> {
  await requireStaff("reports.resolve");

  const reviewId = formData.get("review_id");
  const seen = formData.get("seen");
  const bookId = formData.get("book_id");
  if (!isUuid(reviewId) || !isSeenTimestamp(seen)) {
    redirect(withQuery(READER_REVIEWS_PATH, "error", STAFF_GENERIC_ERROR_MESSAGE));
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_approve_reader_review", {
    p_review_id: reviewId,
    p_seen_updated_at: seen,
  });
  if (error) console.error("approveReaderReviewAsStaff: staff_approve_reader_review failed:", error.code);
  const failure = error ? STAFF_GENERIC_ERROR_MESSAGE : approveFailure(data);
  if (failure) {
    redirect(withQuery(READER_REVIEWS_PATH, "error", failure));
  }

  notifyAuthorsAfterResponse([reviewId as string]);
  revalidateBook(bookId);
  redirect(withQuery(READER_REVIEWS_PATH, "success", REVIEW_APPROVED_MESSAGE));
}

// G4 batch 3 (g4q11 a, b3e1 a, b3e2 a): "Approve selected". Acts at
// once; each review goes through the same database function as the
// single Approve, one at a time, with the version staff saw, so a
// review the reader changed meanwhile is refused and stays in the list.
// The others are still approved; the page shows both counts.
export async function approveSelectedReaderReviewsAsStaff(formData: FormData): Promise<void> {
  await requireStaff("reports.resolve");

  const picks = parseReviewPicks(formData.getAll(BULK_PICK_FIELD));
  if (!picks) {
    redirect(withQuery(READER_REVIEWS_PATH, "error", STAFF_GENERIC_ERROR_MESSAGE));
  }

  const supabase = await createClient();
  const counts = emptyReviewBulkCounts();
  const approvedBooks = new Set<string>();
  const approvedReviews: string[] = [];
  for (const pick of picks) {
    const { data, error } = await supabase.rpc("staff_approve_reader_review", {
      p_review_id: pick.reviewId,
      p_seen_updated_at: pick.seen,
    });
    if (error) console.error("approveSelectedReaderReviewsAsStaff: staff_approve_reader_review failed:", error.code);
    tallyReviewResult(counts, data, Boolean(error));
    if (!error && data === "approved") {
      approvedBooks.add(pick.bookId);
      approvedReviews.push(pick.reviewId);
    }
  }

  notifyAuthorsAfterResponse(approvedReviews);

  revalidatePath(READER_REVIEWS_PATH);
  revalidatePath("/admin");
  for (const bookId of approvedBooks) revalidatePath(`/libra/${bookId}`);
  redirect(`${READER_REVIEWS_PATH}?bulk=${encodeReviewBulk(counts)}`);
}

export async function rejectReaderReviewAsStaff(formData: FormData): Promise<void> {
  await requireStaff("reports.resolve");

  const reviewId = formData.get("review_id");
  const seen = formData.get("seen");
  const bookId = formData.get("book_id");
  const reason = formData.get("reason");
  const note = String(formData.get("note") ?? "").trim();
  if (!isUuid(reviewId) || !isSeenTimestamp(seen)) {
    redirect(withQuery(READER_REVIEWS_PATH, "error", STAFF_GENERIC_ERROR_MESSAGE));
  }
  const invalid = validateRejectForm(reason, note);
  if (invalid) {
    redirect(withQuery(READER_REVIEWS_PATH, "error", invalid));
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_reject_reader_review", {
    p_review_id: reviewId,
    p_seen_updated_at: seen,
    p_reason: reason,
    p_note: note === "" ? null : note,
  });
  if (error) console.error("rejectReaderReviewAsStaff: staff_reject_reader_review failed:", error.code);
  const failure = error ? STAFF_GENERIC_ERROR_MESSAGE : rejectFailure(data);
  if (failure) {
    redirect(withQuery(READER_REVIEWS_PATH, "error", failure));
  }

  revalidateBook(bookId);
  redirect(withQuery(READER_REVIEWS_PATH, "success", REVIEW_REJECTED_MESSAGE));
}

// The person's page (owner and admin reach it: people.view). Q2a: the
// reader asks support; staff type the new name, or leave it empty to
// clear it.
export async function setReviewNameAsStaff(formData: FormData): Promise<void> {
  await requireStaff("people.view");
  await requireStaff("reports.resolve");

  const userId = formData.get("user_id");
  if (!isUuid(userId)) {
    redirect(withQuery("/admin/people", "error", STAFF_GENERIC_ERROR_MESSAGE));
  }
  const back = `/admin/people/${userId}`;
  const name = String(formData.get("review_name") ?? "").trim();
  const invalid = validateReviewName(name);
  if (invalid) {
    redirect(withQuery(back, "error", invalid));
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_set_review_name", {
    p_user_id: userId,
    p_name: name === "" ? null : name,
  });
  if (error) console.error("setReviewNameAsStaff: staff_set_review_name failed:", error.code);
  const failure = error ? STAFF_GENERIC_ERROR_MESSAGE : setNameFailure(data);
  if (failure) {
    redirect(withQuery(back, "error", failure));
  }

  revalidatePath(back);
  redirect(withQuery(back, "success", name === "" ? REVIEW_NAME_CLEARED_MESSAGE : REVIEW_NAME_SAVED_MESSAGE));
}
