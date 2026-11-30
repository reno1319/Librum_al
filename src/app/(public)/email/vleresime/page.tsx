import type { Metadata } from "next";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/page-header";
import { SurfaceCard } from "@/components/ui/surface-card";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { resolveMaintenanceMode } from "@/lib/maintenance-mode";
import { MaintenanceNotice } from "@/components/maintenance-notice";
import {
  REVIEW_EMAILS_TEXT as T,
  offColumn,
  parseOffToken,
  parseReviewEmailKind,
} from "@/lib/review-email-settings";
import { setReviewEmails } from "./actions";

export const metadata: Metadata = {
  title: T.title,
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type PreferenceRow = {
  reader_review_emails_off_at: string | null;
  author_review_emails_off_at: string | null;
};

// REVIEW-EMAILS (rq3 a / rq7 a): the page behind the footer link of
// both review emails. What it shows comes from the database row, so a
// reload after the press shows the new state.
export default async function ReviewEmailsPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string; p?: string; gabim?: string }>;
}) {
  if (resolveMaintenanceMode(process.env.ALL_CUTOVER_MAINTENANCE_MODE)) {
    return <MaintenanceNotice />;
  }
  const { t, p, gabim } = await searchParams;
  const token = parseOffToken(t);
  const kind = parseReviewEmailKind(p);

  let row: PreferenceRow | null = null;
  if (token && kind) {
    const { data, error } = await createAdminClient()
      .from("email_preferences")
      .select("reader_review_emails_off_at, author_review_emails_off_at")
      .eq("off_token", token)
      .maybeSingle<PreferenceRow>();
    if (error) throw new Error("The email settings could not be read.");
    row = data;
  }

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 pt-5 pb-10 sm:px-6 sm:pt-10">
      <PageHeader title={T.title} />
      <SurfaceCard className="mt-8">
        {!row || !kind || !token ? (
          <p className="text-sm text-foreground/90">{T.invalid}</p>
        ) : (
          <>
            {gabim && (
              <Alert variant="error" className="mb-3">
                Diçka shkoi keq. Provoni përsëri.
              </Alert>
            )}
            {row[offColumn(kind)] ? (
              <p className="text-sm text-foreground/90">
                <strong>{T.doneLead}</strong> {T.done}
              </p>
            ) : (
              <p className="text-sm text-foreground/90">{T.question[kind]}</p>
            )}
            <form action={setReviewEmails} className="mt-5">
              <input type="hidden" name="t" value={token} />
              <input type="hidden" name="p" value={kind} />
              <input type="hidden" name="off" value={row[offColumn(kind)] ? "0" : "1"} />
              <button
                type="submit"
                className={buttonClasses(row[offColumn(kind)] ? "secondary" : "primary", "md")}
              >
                {row[offColumn(kind)] ? T.turnOn : T.turnOff}
              </button>
            </form>
          </>
        )}
      </SurfaceCard>
    </main>
  );
}
