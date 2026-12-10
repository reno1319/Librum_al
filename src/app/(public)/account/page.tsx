import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logout } from "@/app/(public)/auth/actions";
import { deleteAccount } from "./actions";
import { becomeAuthor } from "./become-author";
import { AUTHOR_AGE_FIELD, AUTHOR_AGE_STATEMENT } from "@/lib/author-age-statement";
import { PageHeader } from "@/components/ui/page-header";
import { SurfaceCard } from "@/components/ui/surface-card";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { formControlClasses } from "@/lib/form-styles";
import type { Metadata } from "next";
import { pageErrorMessage } from "@/lib/page-messages";
import { MY_NOTICES_PATH, MY_NOTICES_TITLE } from "@/lib/preorder-reader";
import {
  IconBag,
  IconBell,
  IconBookOpen,
  IconChart,
  IconChevronRight,
  IconHeart,
  IconLogout,
  IconReaders,
  IconReceipt,
} from "@/components/icons";
import { profileInitials, profileMemberSince } from "@/lib/profile-card";
import { LEAVE_NOTE_MAX_LENGTH, LEAVE_REASONS } from "@/lib/account-deletion-reasons";

export const metadata: Metadata = {
  title: "Llogaria",
  description: "Menaxhoni llogarinë tuaj në Librum.",
};

// LIBRUM 2.0 UI-9: Account is identity / security-adjacent actions /
// transaction history -- current ownership and download access stay on
// Library (see src/app/library/page.tsx). "Security-adjacent" is
// deliberately narrow today: there is no authenticated password-change
// or email-change flow to surface here (see AUTH-1, carried forward,
// and the UI-9 audit's own finding that no such flow exists) -- so this
// page has no empty "Security" section, only the sections that have a
// real action behind them.
export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error: rawError } = await searchParams;
  const error = pageErrorMessage(rawError);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/account");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name, role")
    .eq("id", user.id)
    .single();

  const isAuthor = profile?.role === "author";
  const roleLabel = isAuthor ? "Autor" : profile?.role === "reader" ? "Lexues" : null;
  const name = profile?.display_name?.trim() || user.email?.split("@")[0] || "";
  const memberSince = profileMemberSince(user.created_at);

  // PROFILE (2026-12-10): the places a signed-in reader (and author) goes
  // from here, each a row with its icon, a line about it and a chevron.
  const places = [
    ...(isAuthor
      ? [{ href: "/dashboard", label: "Paneli i autorit", note: "Librat, shitjet dhe pagesat tuaja", Icon: IconChart, tint: "bg-foreground text-background" }]
      : []),
    { href: "/library", label: "Biblioteka ime", note: "Librat që keni blerë", Icon: IconBookOpen, tint: "bg-accent/10 text-accent" },
    { href: "/wishlist", label: "Lista e dëshirave", note: "Librat që keni ruajtur për më vonë", Icon: IconHeart, tint: "bg-accent/10 text-accent" },
    { href: "/shporta", label: "Shporta", note: "Librat që jeni gati të blini", Icon: IconBag, tint: "bg-foreground/[0.06] text-foreground" },
    { href: "/following", label: "Autorët që ndiqni", note: "Ju njoftojmë kur botojnë libër të ri", Icon: IconReaders, tint: "bg-foreground/[0.06] text-foreground" },
    { href: "/account/purchases", label: "Blerjet dhe rimbursimet", note: "Blerjet tuaja dhe kërkesat për rimbursim", Icon: IconReceipt, tint: "bg-foreground/[0.06] text-foreground" },
    { href: MY_NOTICES_PATH, label: MY_NOTICES_TITLE, note: "Librat që prisni të dalin", Icon: IconBell, tint: "bg-foreground/[0.06] text-foreground" },
  ];

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 pt-5 pb-10 sm:px-6 sm:pt-10">
      <PageHeader
        title="Llogaria"
        description="Menaxhoni llogarinë tuaj në Librum dhe shikoni historikun e saj."
      />

      {/* PROFILE (2026-12-10): who is signed in, at a glance -- the
          initials, a welcome, the email, the role and since when. */}
      <section
        aria-labelledby="profile-name"
        data-profile-card=""
        className="lb-rise mt-8 overflow-hidden rounded-card border border-border bg-surface"
      >
        <div className="flex items-center gap-4 p-5 sm:gap-5 sm:p-6">
          <span
            aria-hidden="true"
            data-profile-avatar=""
            className="relative flex size-16 shrink-0 items-center justify-center rounded-full bg-accent font-serif text-[1.625rem] text-accent-foreground sm:size-[4.5rem] sm:text-[1.875rem]"
          >
            {profileInitials(name)}
          </span>
          <div className="min-w-0">
            <p className="text-sm text-muted">Mirë se vini,</p>
            <h2 id="profile-name" className="truncate font-serif text-2xl leading-tight font-normal text-foreground sm:text-[1.75rem]">
              {name}
            </h2>
            <p className="mt-0.5 truncate text-sm text-muted">
              <span className="sr-only">Adresa e emailit: </span>
              {user.email}
            </p>
            {(roleLabel || memberSince) && (
              <p className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                {roleLabel && (
                  <span className="rounded-full bg-accent/10 px-2.5 py-0.5 font-semibold text-accent">
                    <span className="sr-only">Roli: </span>
                    {roleLabel}
                  </span>
                )}
                {memberSince && <span className="text-muted">Anëtar që nga {memberSince}</span>}
              </p>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="places-title" className="mt-8">
        <h2 id="places-title" className="mb-2 px-1 text-xs font-semibold tracking-[0.12em] text-muted uppercase">
          Vendet tuaja
        </h2>
        <ul className="divide-y divide-border overflow-hidden rounded-card border border-border bg-surface">
          {places.map((place, i) => (
            <li key={place.href} className={`lb-rise ${PLACE_DELAYS[Math.min(i, PLACE_DELAYS.length - 1)]}`}>
              <Link
                href={place.href}
                className="group/place focus-ring flex min-h-16 items-center gap-4 px-4 py-3 transition-colors hover:bg-surface-hover active:bg-foreground/[0.05] sm:px-5"
              >
                <span aria-hidden="true" className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${place.tint}`}>
                  <place.Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-foreground">{place.label}</span>
                  <span className="block text-sm text-muted">{place.note}</span>
                </span>
                <span aria-hidden="true" className="shrink-0 text-muted transition-transform duration-200 group-hover/place:translate-x-1">
                  <IconChevronRight className="size-4" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {profile?.role === "reader" && (
        <div id="become-author">
          <SurfaceCard className="lb-rise mt-8">
            <h2 className="font-serif text-lg font-normal">Botoni librat tuaj</h2>
            <p className="mt-1 text-sm text-muted">
              Kaloni në llogari autori për të botuar dhe shitur libra elektronikë. Biblioteka
              dhe blerjet tuaja mbeten. Emri juaj publik i autorit do të jetë fillimisht{" "}
              <span className="font-medium text-foreground">{profile.display_name}</span>;
              mund ta ndryshoni te profili i autorit. Një llogari autori nuk mund të
              kthehet më në llogari lexuesi.
            </p>
            {/* AUTHOR-AGE-1: the Terms' 18+ rule; becomeAuthor checks the
                tick again and records it. SECURITY-9A adds the Terms tick. */}
            <form action={becomeAuthor} className="mt-3">
              <div className="mb-3 flex items-start gap-2 text-sm">
                <input
                  id={AUTHOR_AGE_FIELD}
                  name={AUTHOR_AGE_FIELD}
                  type="checkbox"
                  required
                  className="focus-ring mt-1 size-4"
                />
                <label htmlFor={AUTHOR_AGE_FIELD}>{AUTHOR_AGE_STATEMENT}</label>
              </div>
              {/* SECURITY-9A: the Terms tick, always (Renato, "2. a");
                  becomeAuthor checks it again and records it. */}
              <div className="mb-3 flex items-start gap-2 text-sm">
                <input
                  id="become_author_accept_terms"
                  name="accept_terms"
                  type="checkbox"
                  required
                  className="focus-ring mt-1 size-4"
                />
                <label htmlFor="become_author_accept_terms">
                  Pranoj{" "}
                  <Link href="/kushtet" className="focus-ring rounded-sm font-medium text-primary underline">
                    Kushtet e përdorimit
                  </Link>
                  .
                </label>
              </div>
              <button type="submit" className={buttonClasses("primary", "sm")}>
                Bëhuni autor
              </button>
            </form>
          </SurfaceCard>
        </div>
      )}

      {/* PROFILE (2026-12-10): log out, plainly -- who is signed in, then
          a large button that draws the eye once as the page opens
          (globals.css, data-logout). */}
      <section
        aria-label="Dalja nga llogaria"
        className="lb-rise mt-8 flex flex-col items-stretch gap-3 rounded-card border border-border bg-surface p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"
      >
        <p className="text-sm text-muted">
          Keni hyrë si <span className="font-medium break-all text-foreground">{user.email}</span>
        </p>
        <form action={logout}>
          <button
            type="submit"
            data-logout=""
            className="group/out focus-ring inline-flex min-h-12 w-full items-center justify-center gap-2.5 rounded-control border-2 border-accent bg-transparent px-6 font-semibold text-accent transition-colors hover:bg-accent hover:text-accent-foreground sm:w-auto"
          >
            <IconLogout className="size-5" />
            <span>Dil</span>
          </button>
        </form>
      </section>

      {/* DEL (del1 a .. del8 c): 30 days to change your mind; reviews stay. */}
      <section className="lb-rise mt-10 rounded-card border-l-4 border-red-600 bg-surface p-6">
        <h2 className="font-serif text-lg font-normal text-red-800">Zonë rreziku</h2>
        <p className="mt-2 text-sm text-foreground/90">
          Fshirja e llogarisë. Llogaria juaj fshihet përgjithmonë 30 ditë pasi ta
          kërkoni. Deri atëherë mund ta riktheni: hyni në llogari dhe shtypni
          «Riktheni llogarinë time». Ju dërgojmë një email me datën.
        </p>
        <p className="mt-2 text-sm text-foreground/90">
          {isAuthor
            ? "Gjatë këtyre 30 ditëve librat tuaj dhe emrat e autorit nuk shihen në Librum. Pas 30 ditësh fshihen përgjithmonë librat dhe skedarët e tyre."
            : "Pas 30 ditësh humbni aksesin te biblioteka juaj, përfshirë librat e blerë."}
        </p>
        <p className="mt-2 text-sm text-foreground/90">
          Vlerësimet që keni shkruar mbeten në Librum me emrin tuaj të vlerësimeve
          edhe pasi të fshihet llogaria, dhe nuk mund të hiqen.
          {!isAuthor && (
            <>
              {" "}
              Disa të dhëna transaksionesh mund të ruhen, të shkëputura nga llogaria
              juaj, kur nevojiten për kontabilitetin e pagesave, rimbursimet,
              mosmarrëveshjet ose detyrimet ligjore.
            </>
          )}
        </p>

        {error && (
          <Alert variant="error" className="mt-3">
            {error}
          </Alert>
        )}

        <form action={deleteAccount} className="mt-4 flex flex-col gap-3">
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className="mb-1">Pse po largoheni? (nuk është e detyrueshme)</legend>
            {LEAVE_REASONS.map((r) => (
              <label key={r.code} className="flex min-h-11 items-center gap-2">
                <input type="radio" name="reason" value={r.code} /> {r.label}
              </label>
            ))}
            <label className="mt-1 flex flex-col gap-1">
              Doni të na tregoni më shumë? (nuk është e detyrueshme)
              <textarea
                name="reason_note"
                rows={3}
                maxLength={LEAVE_NOTE_MAX_LENGTH}
                className={formControlClasses}
              />
            </label>
            <p className="text-muted">Përgjigjja ruhet pa emrin dhe emailin tuaj.</p>
          </fieldset>
          <label className="flex flex-col gap-1 text-sm">
            Shkruani FSHI për ta konfirmuar
            <input name="confirmation" type="text" required className={formControlClasses} />
          </label>
          <button type="submit" className={`w-fit ${buttonClasses("danger", "md")}`}>
            Fshini llogarinë time
          </button>
        </form>
      </section>
    </main>
  );
}

// The places' rows arrive one after another.
const PLACE_DELAYS = [
  "[--lb-delay:80ms]",
  "[--lb-delay:130ms]",
  "[--lb-delay:180ms]",
  "[--lb-delay:230ms]",
  "[--lb-delay:280ms]",
  "[--lb-delay:330ms]",
  "[--lb-delay:380ms]",
];
