import "server-only";
import { escapeEmailHtml, sendEmailChecked } from "@/lib/email";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveSiteOrigin } from "@/lib/site-url";
import { formatTimestampAsDate } from "@/lib/book-detail-dates";
import { SUPPORT_EMAIL } from "@/lib/contact";
import { LIBRUM_AUTHOR_SALES_PATH } from "@/lib/librum-authors";

// PUB build 2 (pf1 a): the email with an author's private sales link.
// Sent when staff press "Send link" in Admin, or when the author asks
// for a new link on /botime/shitjet. The code is only in this email: the
// database keeps its hash.
export function librumAuthorSalesLinkEmail({
  name,
  code,
  expiresAt,
}: {
  name: string;
  code: string;
  expiresAt: string;
}): { subject: string; html: string } {
  const url = `${resolveSiteOrigin()}${LIBRUM_AUTHOR_SALES_PATH}/${encodeURIComponent(code)}`;
  return {
    subject: "Shitjet e librave tuaj në Librum",
    html: `<div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
        <p>Përshëndetje ${escapeEmailHtml(name)},</p>
        <p>Këtu mund të shihni sa kopje janë shitur nga librat tuaj që boton Librum dhe pjesën tuaj nga shitjet.</p>
        <p><a href="${url}" style="display: inline-block; background: #1f4d3a; color: #ffffff; padding: 12px 20px; border-radius: 999px; text-decoration: none;">Shikoni shitjet tuaja</a></p>
        <p>Lidhja vlen deri më ${escapeEmailHtml(formatTimestampAsDate(expiresAt))}. Mos ia jepni të tjerëve: kushdo që e ka mund t’i shohë këto shitje.</p>
        <p>Pas kësaj date, kërkoni një lidhje të re te ${escapeEmailHtml(resolveSiteOrigin().replace(/^https?:\/\//, ""))}${LIBRUM_AUTHOR_SALES_PATH}.</p>
        <p>Pyetje? Na shkruani te ${SUPPORT_EMAIL}.</p>
      </div>`,
  };
}

export async function sendLibrumAuthorSalesLinkEmail(
  to: string,
  details: { name: string; code: string; expiresAt: string },
): Promise<boolean> {
  const { subject, html } = librumAuthorSalesLinkEmail(details);
  return sendEmailChecked(to, subject, html);
}

// fx5 a (migration 20261205120000): after the email. Sent: the author's
// older links stop working. Not sent: the new link is deleted (nobody
// has it) and the older ones keep working. A failure here only leaves
// the older links working a little longer, so it is logged, not raised.
export async function settleLibrumAuthorLink(code: string, sent: boolean): Promise<void> {
  try {
    const { error } = await createAdminClient().rpc("librum_author_link_settle", { p_code: code, p_sent: sent });
    if (error) console.error("settleLibrumAuthorLink: failed", { code: error.code ?? null });
  } catch {
    console.error("settleLibrumAuthorLink: failed");
  }
}
