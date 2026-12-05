"use server";

import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { LIBRUM_AUTHOR_SALES_PATH, normalizeLibrumAuthorEmail } from "@/lib/librum-authors";
import { sendLibrumAuthorSalesLinkEmail } from "@/lib/librum-author-emails";

// PUB build 2 (pf1 a): an author asks for a new sales link. The reply
// is the same whether or not the email belongs to an author, and the
// same when the database's limit (a few links an hour per author) is
// reached, so the page never tells anyone who Librum's authors are.
export async function requestLibrumAuthorLinkAction(formData: FormData) {
  const email = normalizeLibrumAuthorEmail(formData.get("email"));
  if (!email) redirect(`${LIBRUM_AUTHOR_SALES_PATH}?gabim=email`);

  try {
    const { data, error } = await createAdminClient()
      .rpc("librum_author_request_link", { p_email: email })
      .maybeSingle<{ code: string; email: string; name: string; expires_at: string }>();
    if (error) {
      console.error("requestLibrumAuthorLinkAction: request failed", { code: error.code ?? null });
    } else if (data) {
      await sendLibrumAuthorSalesLinkEmail(data.email, {
        name: data.name,
        code: data.code,
        expiresAt: data.expires_at,
      });
    }
  } catch {
    console.error("requestLibrumAuthorLinkAction: request failed");
  }
  redirect(`${LIBRUM_AUTHOR_SALES_PATH}?derguar=1`);
}
