import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { createAdminClient } from "@/lib/supabase/admin";
import { Alert } from "@/components/ui/alert";
import { formatTimestampAsDate } from "@/lib/book-detail-dates";
import {
  formatSharePercent,
  LIBRUM_AUTHOR_SALES_PATH,
  readLibrumAuthorLink,
  readLibrumAuthorSales,
} from "@/lib/librum-authors";
import { LibrumAuthorSales, LIBRUM_AUTHOR_SALES_LABELS_SQ } from "@/components/librum-author-sales";

// PUB build 2 (pf1 a, b2q1 a, b2q5 b): an author's private sales page,
// opened from the emailed link. No account and no sign-in: the database
// matches the link's code (it keeps only its hash) and refuses an old,
// replaced or made-up one, which lands on the request page instead.
// Never cached and never sent on to another site (no-referrer), so the
// code stays in the author's own browser.
export const metadata: Metadata = {
  title: "Shitjet e librave tuaj",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

export default async function LibrumAuthorSalesPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const admin = createAdminClient();
  const link = await readLibrumAuthorLink(admin, code);
  if (link === null) redirect(`${LIBRUM_AUTHOR_SALES_PATH}?skaduar=1`);
  const sales = link === "failed" ? null : await readLibrumAuthorSales(admin, link.author.id);

  return (
    <main className="page-container flex-1 pt-5 pb-10 sm:pt-10">
      <div className="mx-auto flex max-w-4xl flex-col gap-6">
        {link === "failed" || !sales?.ok ? (
          <Alert variant="error">Shitjet nuk u ngarkuan. Provoni përsëri pas pak.</Alert>
        ) : (
          <>
            <div>
              <p className="text-xs font-medium tracking-wide text-muted uppercase">Botime Librum</p>
              <h1 className="mt-2 font-serif text-2xl text-foreground md:text-4xl">Shitjet e librave tuaj</h1>
              <p className="mt-2 text-muted">Përshëndetje, {link.author.name}.</p>
            </div>
            <p className="rounded-card border border-border bg-surface px-4 py-3 text-sm">
              {link.share ? (
                <>
                  Pjesa juaj: <span className="font-semibold">{formatSharePercent(link.share.share_bps)}</span> e çmimit
                  që paguan lexuesi, që nga {formatTimestampAsDate(link.share.effective_from)}. Çdo shitje llogaritet me
                  përqindjen që vlente ditën e saj.
                </>
              ) : (
                <>Pjesa juaj nuk është vendosur ende. Na shkruani nëse keni pyetje.</>
              )}
            </p>
            <LibrumAuthorSales totals={sales.totals} labels={LIBRUM_AUTHOR_SALES_LABELS_SQ} />
            <p className="text-sm text-muted">
              Lidhja vlen deri më {formatTimestampAsDate(link.expiresAt)}. Mos ia jepni të tjerëve. Pyetje? Na shkruani te
              support@librum.al.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
