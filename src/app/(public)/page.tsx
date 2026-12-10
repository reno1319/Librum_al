import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveCheckoutProvider } from "@/lib/checkout-regime";
import { ROYALTY_HEADLINE_CAPTION, ROYALTY_RULE_SENTENCE, STANDARD_ROYALTY_FROM_ALL } from "@/lib/royalty";
import { resolveHomepageCta, computeAuthorSharePercent, type HomepageCta } from "@/lib/homepage";
import { Alert } from "@/components/ui/alert";
import { resolveBookByline } from "@/lib/book-byline";
import type { PenNameRef } from "@/lib/pen-names";
import { getPublicHomeSlots } from "@/lib/home-picks";
import { HOME_SLOT_COUNT, resolveHomeFan, type FanCover } from "@/lib/home-picks-logic";
import { HomeCoverFan } from "@/components/home-cover-fan";
import { HomeBookRow } from "@/components/home-book-row";
import type { PublicBook } from "@/lib/types";
import { ClosingCtaBand } from "@/components/page-bands";
import type { Metadata } from "next";
import { canonicalMetadata } from "@/lib/seo";
import { isDayParam } from "@/lib/account-deletion-reasons";
import { formatDateOnly } from "@/lib/book-detail-dates";

// LIBRUM 2.0 UI-3: this page is the AUTHOR/self-publishing homepage --
// permanent product boundary, locked by this phase: HOMEPAGE = AUTHORS,
// BOOKSTORE = READERS. No prices, no Buy buttons, no reader
// merchandising, no reader CTA anywhere below. The Bookstore is
// mentioned exactly once, as an author benefit/proof, and once as a
// quiet text link under "Published with Librum" (never as a shopping
// destination from this page).
// HOME-ROWS-1 (Renato 2026-11-12, design C2): one approved exception --
// the "Published with Librum" row shows each book's price, but only
// while buying is on (resolveActiveCheckoutProvider is "pok").
//
// HOME 3.0 (2026-12-07) -- design A "Editorial", chosen from four
// directions on the Librum Home Directions canvas: the page redrawn as a
// publisher's catalogue, with the same data, product boundary and
// approved words. Warm paper, black ink and one vermilion red; a large
// Newsreader serif masthead; thin ink rules in place of boxes and
// shadows; the real covers as the only pictures. The palette, the serif
// and the paper header and footer are site-wide (src/app/globals.css,
// src/app/layout.tsx); the closing band is the shared ClosingCtaBand. No
// decoration and no motion beyond a cover's small lift under the pointer.

// LIBRUM 2.0 SEO-1: `absolute` deliberately opts this one page out of the
// root layout's "%s | Librum" title template -- the homepage's own title
// already IS the full brand title, so applying the template on top of it
// would produce "Librum — Self-Publish Your Ebook | Librum".
export const metadata: Metadata = {
  // M2 (Renato 11-27, fx5 a): the bare address as canonical link.
  ...canonicalMetadata("/"),
  title: { absolute: "Librum — Vetëbotim për libra elektronikë" },
  description:
    "Platforma e vetëbotimit e ndërtuar për autorët që shkruajnë shqip. Botoni në mënyrë të pavarur, vendosni vetë çmimin dhe arrini te lexuesit përmes Librum.",
};

// The main button: ink with paper words (17.4:1), vermilion on hover
// (white words, 5.3:1). 48px tall like every main button on phones;
// rounded-control (MORE NATIVE, 2026-12-10): the editorial 2px here, the
// platform's rounded button on phones.
const INK_BUTTON_CLASSES =
  "focus-ring group/cta inline-flex min-h-12 items-center justify-center gap-3 rounded-control bg-foreground px-6 py-3 text-base font-semibold text-background transition-colors hover:bg-accent hover:text-accent-foreground";

// A text link: underlined at rest (C1); red on hover, the arrow nudges.
const UNDERLINE_LINK_CLASSES =
  "focus-ring group/cta inline-flex items-center gap-2 self-start rounded-sm font-semibold text-foreground underline decoration-1 underline-offset-[6px] transition-colors hover:text-accent";

// The section headings: large regular-weight serif (FIX1 X15: no serif
// heading on the site is bold).
const SECTION_HEADING_CLASSES =
  "font-display text-[2.75rem] leading-none font-normal tracking-[-0.025em] sm:text-6xl lg:text-[4.75rem]";

// Small capitals over a heading or a figure.
const LABEL_CLASSES = "text-[0.8125rem] font-semibold tracking-[0.16em] uppercase";

function ArrowRight() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4 shrink-0 transition-transform duration-200 group-hover/cta:translate-x-0.5 motion-reduce:transition-none"
    >
      <path d="M4 10h12M11 5l5 5-5 5" />
    </svg>
  );
}

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

// LIBRUM 2.0 UI-3: fetches the covers "Published with Librum" shows as
// proof; `title` names each linked cover for screen readers (the image
// itself is decorative). HOME-ROWS-1 (Renato 2026-11-12, 1a): 15, the
// newest books the one sliding row holds. The hero's three picks fall
// back to the same list.
const MAX_HOMEPAGE_COVERS = 15;

// HOME-PICKS-1: one select and one mapping for the newest list and the
// staff-picked hero books, so both carry the same fields and byline.
// BD15 P8: is_adult for the showcase's 18+ tag (Q1 a).
// HOME-ROWS-1: price_all instead of description (the row shows no
// blurb; the price only while buying is on).
const COVER_SELECT =
  "id, title, cover_path, genre, price_all, original_author, is_adult, pen:public_pen_names(id, name)";
type CoverRow = Pick<PublicBook, "id" | "title" | "cover_path" | "genre" | "price_all" | "original_author"> &
  Required<Pick<PublicBook, "is_adult">> & {
  pen: PenNameRef | null;
};

function toCover(supabase: SupabaseClient, b: CoverRow): Cover {
  return {
    id: b.id,
    title: b.title,
    author: resolveBookByline(b),
    genre: b.genre,
    isAdult: b.is_adult === true,
    priceAll: b.price_all,
    url: supabase.storage.from("covers").getPublicUrl(b.cover_path!).data.publicUrl,
  };
}

// ALL-WIRING-2: `.not("price_all", "is", null)` joins the two filters
// already here. This section links each cover to its book's detail
// page, so it is a public listing of the storefront's catalog (the
// price shows only while buying is on) -- and a book with no authored ALL price
// is not part of that catalog until its author sets one. Consequence
// worth stating plainly rather than discovering later: while every
// published book is unpriced, this section renders nothing at all.
// K6 (Q2 a): the "Botuar me Librum" row leaves out public-domain
// editions (the free classics); the hero picks' fallback still uses
// every book, as before.
async function fetchPublishedCovers(
  supabase: SupabaseClient,
  { excludePdEditions = false }: { excludePdEditions?: boolean } = {},
): Promise<Cover[]> {
  let query = supabase
    // PEN-NAMES-2: public_books (no account columns).
    .from("public_books")
    // REDESIGN STEP 2 / PEN-NAMES-1: each book's pen name, embedded from
    // the public_pen_names view, as the bookstore does.
    // HOME-ROWS-1: genre, the 18+ flag and the price for the one sliding
    // row in "Botuar me Librum" (each book's own data, no site copy).
    .select(COVER_SELECT)
    .eq("status", "published")
    .not("price_all", "is", null)
    .not("cover_path", "is", null);
  if (excludePdEditions) query = query.is("pd_work_id", null);
  const { data } = await query
    .order("created_at", { ascending: false })
    .limit(MAX_HOMEPAGE_COVERS)
    .returns<CoverRow[]>();

  // F4 (P5): the hero picks and the row show each book's byline (its
  // pen name, embedded above).
  return (data ?? []).map((b) => toCover(supabase, b));
}

// HOME-PICKS-1: the books staff put in the home slots, by id, with the
// home page's own filter (published, priced -- free = 0 counts -- and
// with a cover). A pick that no longer passes is simply missing here,
// and its slot falls back to the newest book.
async function fetchPickedCovers(supabase: SupabaseClient, ids: string[]): Promise<Map<string, Cover>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase
    .from("public_books")
    .select(COVER_SELECT)
    .in("id", ids)
    .eq("status", "published")
    .not("price_all", "is", null)
    .not("cover_path", "is", null)
    .returns<CoverRow[]>();
  if (error) {
    console.error("Home: picked books read failed:", error);
    return new Map();
  }
  return new Map((data ?? []).map((b) => [b.id, toCover(supabase, b)]));
}

type Cover = {
  id: string;
  title: string;
  author: string | null;
  genre: string | null;
  isAdult: boolean;
  priceAll: number | null;
  url: string;
};

// HERO-ASSET-1: the approved production photograph, a wide overhead desk
// flat-lay with the typewriter and typing hands in the middle. The hero
// shows it only while fewer than three books are live (HeroPhotograph).
const HERO_IMAGE_SRC = "/images/author-hero.jpg";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ account?: string; until?: string }>;
}) {
  const { account, until } = await searchParams;
  const supabase = await createClient();

  const [newestCovers, rowCovers, slots, userResult] = await Promise.all([
    fetchPublishedCovers(supabase),
    fetchPublishedCovers(supabase, { excludePdEditions: true }),
    getPublicHomeSlots(),
    supabase.auth.getUser(),
  ]);
  const user = userResult.data.user;
  // HOME-PICKS-1 (Renato 2026-10-25): the hero shows the three staff
  // picks, each empty or no-longer-live slot filled by the newest book
  // not already shown. Librum's choice is no longer on the home page
  // (it stays on the Bookstore).
  // HOME-ROWS-1 (Renato 2026-11-12, 6a): the row below no longer skips
  // the hero's books, so it is the true newest list.
  const picked = await fetchPickedCovers(
    supabase,
    slots.map((slot) => slot.book_id),
  );
  const fan = resolveHomeFan(slots, picked, newestCovers);
  const showPrice =
    resolveActiveCheckoutProvider({
      newCheckoutRegime: process.env.NEW_CHECKOUT_REGIME,
      ledgerPaymentProvider: process.env.LEDGER_PAYMENT_PROVIDER,
    }) === "pok";

  // Same minimal, page-local user/profile resolution pattern already
  // used throughout this codebase (dashboard pages, account page, the
  // header itself) -- no shared "resolve current user+role" helper
  // exists to import, and this page's own CTA decision
  // (resolveHomepageCta) is intentionally a separate, homepage-local
  // boundary from the header's buildSiteHeaderNav(), per the UI-3
  // design.
  let role: string | null = null;
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    role = profile?.role ?? null;
  }

  const cta = resolveHomepageCta({ user: user ? { id: user.id } : null, role });

  return (
    <main className="flex-1">
      {/* DEL (del1 a): the account is hidden, deleted 30 days later. */}
      {account === "deletion_requested" && (
        <div className="page-container py-6">
          <Alert variant="success">
            {isDayParam(until)
              ? `Llogaria juaj do të fshihet përgjithmonë më ${formatDateOnly(until)}. Deri atëherë mund ta riktheni duke hyrë në llogari. Ju dërguam një email me këto të dhëna.`
              : "Llogaria juaj do të fshihet përgjithmonë pas 30 ditësh. Deri atëherë mund ta riktheni duke hyrë në llogari. Ju dërguam një email me këto të dhëna."}
          </Alert>
        </div>
      )}

      <HeroSection cta={cta.hero} fan={fan} />
      <WhyLibrumSection />
      <PublishInFourStepsSection />
      <EarningsSection />
      {rowCovers.length > 0 && <PublishedWithLibrumSection books={rowCovers} showPrice={showPrice} />}
      {cta.final && <ClosingCtaBand cta={cta.final} />}
    </main>
  );
}

// ============================================================
// Section 1 — Hero (author-only: one CTA, no reader path). A masthead:
// the red label, then the headline set large across the page, its
// second line in red italic; under an ink rule, the lead, the buttons and
// the four promises on the left. HOME-PICKS-1 (Renato 2026-10-25): on the
// right, three real front covers (HomeCoverFan), staff picks with the
// newest books as fallback. With fewer than three live books it shows
// the photograph instead (HeroPhotograph), so the live site never shows
// a half-empty row or invented books.
// ============================================================

// The four promises are numbered like a contents list.
const PROMISE_NUMERALS = ["i.", "ii.", "iii.", "iv."];

function HeroSection({ cta, fan }: { cta: HomepageCta | null; fan: FanCover<Cover>[] }) {
  const authorShare = computeAuthorSharePercent();
  const proofPoints = [
    // BD2 (4a): never a bare "70%" -- it holds from 199 lek.
    `${authorShare}% për autorin, nga ${STANDARD_ROYALTY_FROM_ALL} lekë`,
    "Çmimin e vendosni ju",
    "Pa tarifë fillestare",
    "Pa abonim mujor",
  ];
  const showFan = fan.length === HOME_SLOT_COUNT;

  return (
    <section>
      <div className="page-container pt-10 pb-16 sm:pt-14 md:pb-20 lg:pt-[4.5rem] lg:pb-24">
        <p className={`lb-rise ${LABEL_CLASSES} text-accent`}>Vetëbotim për autorët që shkruajnë shqip</p>
        {/* Sized so "Botoni librin tuaj." stays on one line at every
            width from 375px up. */}
        <h1 className="lb-emerge mt-6 font-display text-5xl leading-[0.92] font-normal tracking-[-0.035em] [--lb-delay:90ms] sm:text-[5.25rem] md:text-[6.25rem] lg:text-[8.5rem] xl:text-[10rem]">
          Botoni librin tuaj.
          <br />
          <span className="lb-emerge inline-block text-accent italic [--lb-delay:320ms]">Siç e doni ju.</span>
        </h1>

        <div className="lb-rise mt-10 grid gap-12 border-t border-foreground pt-9 [--lb-delay:360ms] md:mt-14 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:items-end lg:gap-16">
          <div className="flex flex-col gap-8">
            <p className="max-w-[32em] text-lg leading-relaxed text-pretty text-foreground/80 md:text-[1.3125rem]">
              Platforma e vetëbotimit e ndërtuar për autorët që shkruajnë
              shqip. Botoni në mënyrë të pavarur, vendosni vetë çmimin dhe
              arrini te lexuesit përmes Librum.
            </p>

            <div className="flex flex-wrap items-center gap-x-7 gap-y-3">
              {cta && (
                <Link href={cta.href} className={INK_BUTTON_CLASSES}>
                  {cta.label}
                  <ArrowRight />
                </Link>
              )}
              <Link href="/si-funksionon" className={UNDERLINE_LINK_CLASSES}>
                Lexoni udhëzuesin e plotë
              </Link>
            </div>

            {/* The first column is a little wider: it holds the longest
                promise, the royalty, which must stay on one line. */}
            <ul className="grid border-t border-border sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] sm:gap-x-8">
              {proofPoints.map((point, i) => (
                <li key={point} className="flex items-baseline gap-2.5 border-b border-border py-3.5 text-[0.9375rem]">
                  <span aria-hidden="true" className="w-6 shrink-0 font-display text-[1.0625rem] text-accent italic">
                    {PROMISE_NUMERALS[i]}
                  </span>
                  {point}
                </li>
              ))}
            </ul>
          </div>

          {showFan ? <HomeCoverFan covers={fan} /> : <HeroPhotograph />}
        </div>
      </div>
    </section>
  );
}

// The photograph, while fewer than three books are live: square-cut like
// a printed plate, centred on the typewriter and hands.
function HeroPhotograph() {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={HERO_IMAGE_SRC}
      alt=""
      loading="eager"
      fetchPriority="high"
      className="block aspect-[4/3] w-full object-cover object-center"
    />
  );
}

// ============================================================
// Section 2 — Why Librum (exactly three locked pillars), set as three
// newspaper columns, each under an ink rule with a red roman numeral.
// ============================================================

const WHY_LIBRUM_PILLARS: { heading: string; body: string }[] = [
  {
    heading: "Një rrugë e re drejt botimit",
    body: "Librum u jep shkrimtarëve që shkruajnë shqip një rrugë të drejtpërdrejtë për t'ua sjellë veprën lexuesve.",
  },
  {
    heading: "Kontrolli mbetet te ju",
    body: "Ju vendosni çmimin, kujdeseni për faqen e librit dhe vendosni kur botohet libri juaj.",
  },
  {
    heading: "Gjeni lexuesit tuaj",
    body: "Pasi botohet, libri juaj u del lexuesve në Librarinë e Librum.",
  },
];

const PILLAR_NUMERALS = ["I", "II", "III"];

function WhyLibrumSection() {
  return (
    <section className="border-t border-foreground">
      <div className="page-container py-16 md:py-24">
        <div className="grid gap-5 md:grid-cols-2 md:items-end md:gap-16">
          <h2 className={SECTION_HEADING_CLASSES}>Pse Librum</h2>
          <p className="max-w-[30em] text-lg leading-relaxed text-pretty text-muted">
            Një rrugë e drejtpërdrejtë që shkrimtarët që shkruajnë shqip të
            botojnë në mënyrë profesionale dhe të arrijnë te lexuesit.
          </p>
        </div>

        <ul className="mt-12 grid gap-10 md:mt-14 md:grid-cols-3 md:gap-12">
          {WHY_LIBRUM_PILLARS.map((pillar, i) => (
            <li key={pillar.heading} className="flex flex-col gap-3.5 border-t border-foreground pt-6">
              <span aria-hidden="true" className="font-display text-[2.75rem] leading-none text-accent italic">
                {PILLAR_NUMERALS[i]}
              </span>
              <h3 className="font-display text-[1.875rem] leading-tight font-normal">{pillar.heading}</h3>
              <p className="leading-relaxed text-muted">{pillar.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// ============================================================
// Section 3 — Publish in four steps, set like a book's contents page on
// a darker paper band: one ruled line per step, its red italic number,
// heading and text side by side from 768px (number and heading together
// on phones, the text under them).
// ============================================================

const PUBLISHING_STEPS: { title: string; body: string }[] = [
  {
    title: "Përgatitni dorëshkrimin",
    body: "Mbajeni gati librin e përfunduar si skedar EPUB, ose si skedar DOCX që Librum e kthen në EPUB për ju, bashkë me një imazh për ballinën.",
  },
  {
    title: "Krijoni librin",
    body: "Shtoni titullin, përshkrimin, zhanrin, ballinën dhe të dhënat e botimit.",
  },
  {
    title: "Vendosni çmimin dhe botojeni",
    body: "Zgjidhni çmimin, kontrolloni faqen e librit dhe botojeni kur të jeni gati.",
  },
  {
    title: "Shisni dhe fitoni",
    // BD2 (Renato 11-01, 7b): the "not started yet" sentence is gone.
    body: "Librum e shet librin tuaj dhe ju paguan honorar për çdo shitje. Shitjet i ndiqni te Paneli i autorit.",
  },
];

function PublishInFourStepsSection() {
  return (
    <section className="border-t border-foreground bg-surface-hover">
      <div className="page-container py-16 md:py-24">
        <h2 className={SECTION_HEADING_CLASSES}>Botoni në katër hapa</h2>
        <ol className="mt-10 border-t border-foreground md:mt-12">
          {PUBLISHING_STEPS.map((step, i) => (
            <li
              key={step.title}
              className="grid grid-cols-[3.75rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2 border-b border-foreground/15 py-7 md:grid-cols-[5.5rem_minmax(0,1fr)_minmax(0,1.4fr)] md:gap-x-10"
            >
              <span aria-hidden="true" className="font-display text-[2.5rem] leading-none text-accent italic md:text-[3.25rem]">
                {String(i + 1).padStart(2, "0")}
              </span>
              <h3 className="font-display text-[1.625rem] leading-tight font-normal md:text-[1.875rem]">{step.title}</h3>
              <p className="col-span-2 leading-relaxed text-foreground/75 md:col-span-1">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ============================================================
// Section 4 — Earnings: the author's share as a large red figure, its
// caption (the 199 lek rule, BD2 4a) right under it; the full rule
// beside it, past a vertical ink rule.
// ============================================================

function EarningsSection() {
  const authorShare = computeAuthorSharePercent();

  return (
    <section className="border-t border-foreground">
      <div className="page-container grid gap-12 py-16 md:grid-cols-[auto_minmax(0,1fr)] md:items-center md:gap-16 md:py-24 lg:gap-24">
        <div>
          <span className="block font-display text-[8.25rem] leading-[0.82] tracking-[-0.05em] text-accent sm:text-[11rem] lg:text-[15.5rem]">
            {authorShare}%
          </span>
          <p className={`mt-6 ${LABEL_CLASSES}`}>Pjesa e autorit</p>
          <p className="mt-1 text-sm text-muted">{ROYALTY_HEADLINE_CAPTION}</p>
        </div>
        <div className="flex max-w-xl flex-col gap-4 md:border-l md:border-foreground md:pl-12 lg:pl-14">
          <p className={`${LABEL_CLASSES} text-muted`}>Fitimet</p>
          <h2 className="font-display text-4xl leading-[1.08] font-normal tracking-[-0.02em] text-balance lg:text-[3.125rem]">
            Mbani më shumë nga çdo shitje që kualifikohet.
          </h2>
          <p className="leading-relaxed text-foreground/80">
            {ROYALTY_RULE_SENTENCE} Pa tarifë fillestare. Pa abonim mujor.
          </p>
          {/* r9: moved here from the deleted tools section ("Track your
              sales"), word for word. */}
          <p className="leading-relaxed text-foreground/80">
            Ndiqni kopjet e shitura dhe të ardhurat te Paneli i autorit.
          </p>
          <Link href="/fitimet" className={`${UNDERLINE_LINK_CLASSES} mt-2`}>
            Shikoni si funksionojnë fitimet
            <ArrowRight />
          </Link>
        </div>
      </div>
    </section>
  );
}

// ============================================================
// Section 5 — Published with Librum: real published covers as proof.
// HOME-ROWS-1 (Renato 2026-11-12, design C2 then "one row" 1a-6a): one
// sliding row of the 15 newest books (1a), with no row heading (2a) and
// one link under it (3a). Each card is cover, genre, title and author; no
// blurb; the price only while buying is on. Books link to /libra/{id};
// never Buy, wishlist or rating.
// ============================================================

function PublishedWithLibrumSection({ books, showPrice }: { books: Cover[]; showPrice: boolean }) {
  return (
    <section className="border-t border-foreground">
      <div className="page-container py-16 md:py-24">
        <HomeBookRow
          id="home-row-newest"
          label="Librat më të rinj në Librum"
          books={books}
          showPrice={showPrice}
          header={
            <>
              <h2 className={SECTION_HEADING_CLASSES}>Botuar me Librum</h2>
              <p className="mt-4 text-lg text-muted">Libra që autorë të pavarur të Librum ua sjellin lexuesve.</p>
            </>
          }
        />

        <div className="mt-10">
          <Link href="/librari" className={UNDERLINE_LINK_CLASSES}>
            Shikoni librat e botuar
            <ArrowRight />
          </Link>
        </div>
      </div>
    </section>
  );
}
