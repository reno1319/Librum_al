"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { createLibrumAccount } from "@/lib/librum-publisher";
import { LIBRUM_HOME } from "@/lib/book-actor";

// PUB build 1 part 1: "Create the Librum account" on Admin > Librum's
// books. Owner only (create_librum_publisher_account checks it again).
// Done once; a second press is told the account exists.
const LIBRUM_ACCOUNT_CREATED_MESSAGE = "The Librum account is made.";
const LIBRUM_ACCOUNT_EXISTS_MESSAGE = "The Librum account already exists.";
const LIBRUM_ACCOUNT_EMAIL_TAKEN_MESSAGE =
  "botime@librum.al already has an account on Librum, so it can’t become the Librum account. Nothing was changed.";
const LIBRUM_ACCOUNT_FAILED_MESSAGE = "Couldn’t make the Librum account. Nothing was changed. Please try again.";

export async function createLibrumAccountAction() {
  const staff = await requireStaff("books.review");
  if (staff.role !== "owner") redirect(LIBRUM_HOME);

  const result = await createLibrumAccount(createAdminClient(), staff.userId);
  revalidatePath(LIBRUM_HOME);
  if (!result.ok) {
    const errorMessage =
      result.reason === "email_taken" ? LIBRUM_ACCOUNT_EMAIL_TAKEN_MESSAGE : LIBRUM_ACCOUNT_FAILED_MESSAGE;
    redirect(`${LIBRUM_HOME}?error=${encodeURIComponent(errorMessage)}`);
  }
  const successMessage = result.created ? LIBRUM_ACCOUNT_CREATED_MESSAGE : LIBRUM_ACCOUNT_EXISTS_MESSAGE;
  redirect(`${LIBRUM_HOME}?success=${encodeURIComponent(successMessage)}`);
}
