"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  LIBRUM_AUTHOR_REQUEST_MIN_MS,
  LIBRUM_AUTHOR_SALES_PATH,
  normalizeLibrumAuthorEmail,
  waitUntilElapsed,
} from "@/lib/librum-authors";
import { sendLibrumAuthorSalesLinkEmail, settleLibrumAuthorLink } from "@/lib/librum-author-emails";

// PUB build 2 (pf1 a): an author asks for a new sales link. The reply
// is the same whether or not the email belongs to an author, and the
// same when the database's limits (3 an hour per author, 20 a day in
// total, fx3 a) are reached, so the page never tells anyone who Librum's
// authors are. It also takes the same time (audit L3): the email goes
// out after the reply (next/server after()), and the reply waits until
// LIBRUM_AUTHOR_REQUEST_MIN_MS have passed. Once the email is sent the
// author's older links stop; if it can't be sent they keep working
// (fx5 a).
export async function requestLibrumAuthorLinkAction(formData: FormData) {
  const startedAt = Date.now();
  const email = normalizeLibrumAuthorEmail(formData.get("email"));
  if (!email) redirect(`${LIBRUM_AUTHOR_SALES_PATH}?gabim=email`);

  try {
    const { data, error } = await createAdminClient()
      .rpc("librum_author_request_link", { p_email: email })
      .maybeSingle<{ code: string; email: string; name: string; expires_at: string }>();
    if (error) {
      console.error("requestLibrumAuthorLinkAction: request failed", { code: error.code ?? null });
    } else if (data) {
      after(async () => {
        let sent = false;
        try {
          sent = await sendLibrumAuthorSalesLinkEmail(data.email, {
            name: data.name,
            code: data.code,
            expiresAt: data.expires_at,
          });
        } catch {
          console.error("requestLibrumAuthorLinkAction: email failed");
        }
        await settleLibrumAuthorLink(data.code, sent);
      });
    }
  } catch {
    console.error("requestLibrumAuthorLinkAction: request failed");
  }
  await waitUntilElapsed(startedAt, LIBRUM_AUTHOR_REQUEST_MIN_MS);
  redirect(`${LIBRUM_AUTHOR_SALES_PATH}?derguar=1`);
}
