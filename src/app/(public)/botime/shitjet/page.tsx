import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { formControlClasses } from "@/lib/form-styles";
import { LIBRUM_AUTHOR_EMAIL_MAX, LIBRUM_AUTHOR_LINK_DAYS } from "@/lib/librum-authors";
import { requestLibrumAuthorLinkAction } from "./actions";

// PUB build 2 (pf1 a, b2q4 a): where an author whose books Librum
// publishes asks for a new link to their sales. An old or wrong link
// lands here too (?skaduar=1). Behind the site lock like every other
// page until Librum opens (b2q3 b).
export const metadata: Metadata = {
  title: "Shitjet e librave tuaj",
  robots: { index: false },
};

export default async function LibrumAuthorLinkRequestPage({
  searchParams,
}: {
  searchParams: Promise<{ derguar?: string; skaduar?: string; gabim?: string }>;
}) {
  const { derguar, skaduar, gabim } = await searchParams;
  return (
    <main className="page-container flex-1 pt-5 pb-10 sm:pt-10">
      <div className="mx-auto flex max-w-md flex-col">
        <p className="text-xs font-medium tracking-wide text-muted uppercase">Botime Librum</p>
        <h1 className="mt-2 font-serif text-2xl text-foreground md:text-4xl">Shitjet e librave tuaj</h1>
        <p className="mt-3 text-muted">
          Për autorët që i boton Librum. Shkruani email-in që i keni dhënë Librum-it dhe ju dërgojmë një lidhje për te
          shitjet tuaja. Lidhja vlen {LIBRUM_AUTHOR_LINK_DAYS} ditë.
        </p>
        {skaduar === "1" && (
          <Alert variant="info" className="mt-5">
            Kjo lidhje nuk vlen më. Kërkoni një të re më poshtë.
          </Alert>
        )}
        {gabim === "email" && (
          <Alert variant="error" className="mt-5">
            Shkruani një adresë email-i të saktë.
          </Alert>
        )}
        {derguar === "1" ? (
          <Alert variant="success" className="mt-5">
            Nëse ky email i përket një autori që boton Librum, lidhja u dërgua. Shikoni email-in, edhe te Spam.
          </Alert>
        ) : (
          <form action={requestLibrumAuthorLinkAction} className="mt-6 flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Email-i juaj
              <input
                name="email"
                type="email"
                required
                autoComplete="email"
                maxLength={LIBRUM_AUTHOR_EMAIL_MAX}
                className={formControlClasses}
              />
            </label>
            <button type="submit" className={buttonClasses("primary", "lg", "w-full")}>
              Më dërgo lidhjen
            </button>
          </form>
        )}
        <p className="mt-6 text-sm text-muted">
          Doni të botoni vetë? Kjo faqe është vetëm për autorët që i boton Librum.
        </p>
      </div>
    </main>
  );
}
