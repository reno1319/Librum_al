import Link from "next/link";
import type { ReactNode } from "react";
import type { HomepageCta } from "@/lib/homepage";

// AUTHOR PAGES REDESIGN: the home page's pieces, shared so the inner
// author pages (About, Help, Terms, Privacy, Refunds, Accessibility ...)
// use the same classes instead of copies.
// EDITORIAL (2026-12-07): the same pieces in the home page's editorial
// look -- paper, ink rules, Newsreader headings and one vermilion red.

// The red call-to-action button: white words on vermilion (5.3:1),
// darker red on hover (7.7:1). Square, like the editorial home page.
// PHONE PASS (D1): 48px tall on phones, as before from sm up.
// MORE NATIVE (2026-12-10): rounded-control, as the other buttons.
export const ACCENT_CTA_CLASSES =
  "focus-ring inline-flex min-h-12 items-center justify-center gap-2 rounded-control bg-accent px-7 py-2.5 text-base font-semibold sm:py-4 text-accent-foreground transition-colors hover:bg-[#9e2614]";

// Underlined at rest, thicker underline on hover (C1).
export const TEXT_LINK_CLASSES =
  "focus-ring rounded-sm text-sm font-medium text-primary underline underline-offset-2 hover:decoration-2";

// REDESIGN STEP 2: the section frame -- a wide container, generous
// vertical rhythm and left-aligned regular-weight serif headings in ink.
export const SECTION_CONTAINER = "page-container py-12 md:py-16";
export const SECTION_HEADING = "font-serif text-3xl font-normal text-primary sm:text-4xl lg:text-[2.75rem]";
// Italic vermilion numerals (5.0:1 on paper, 5.3:1 on white).
export const NUMERAL_CLASSES = "block font-serif text-[1.75rem] italic leading-none text-accent";

// The red rule and the red uppercase line above a page title.
export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="lb-draw block h-px w-10 bg-accent" />
      <p className="text-[0.8125rem] font-semibold uppercase tracking-[0.14em] text-accent">{children}</p>
    </div>
  );
}

// The title band of an inner page: eyebrow, serif h1, an optional lead
// sentence and optional extra content (Help's topic links), with an
// optional side column. No photo. EDITORIAL: a paper masthead closed by
// an ink rule; data-page-band turns its "primary" classes paper and ink
// (globals.css, paper bands), so content written for the old dark band
// reads right on paper.
export function PageBand({
  eyebrow,
  title,
  lead,
  children,
  aside,
}: {
  eyebrow: string;
  title: string;
  lead?: ReactNode;
  children?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section data-page-band="" className="bg-primary text-primary-foreground">
      <div
        className={`page-container py-10 lg:py-16 ${aside ? "grid gap-8 md:grid-cols-[1fr_auto] md:items-end md:gap-14" : ""}`}
      >
        <div className="max-w-3xl">
          <div className="lb-rise">
            <Eyebrow>{eyebrow}</Eyebrow>
          </div>
          <h1 className="lb-emerge mt-5 [--lb-delay:80ms] font-serif text-[2.75rem] leading-[1.02] font-normal tracking-[-0.02em] text-balance sm:text-6xl lg:text-7xl">
            {title}
          </h1>
          {lead && (
            <p className="lb-rise mt-5 max-w-xl text-base leading-relaxed text-primary-foreground/80 [--lb-delay:160ms] md:text-lg">{lead}</p>
          )}
          {children}
        </div>
        {aside}
      </div>
    </section>
  );
}

// The closing "Ready to publish your book?" words, here once for every
// page that closes with them.
export const CLOSING_CTA_TITLE = "Gati për të botuar librin tuaj?";
export const CLOSING_CTA_LEAD = "Krijoni librin tuaj të parë në Librum dhe botojeni me kushtet tuaja.";
export const CLOSING_CTA_NOTE = "Pa tarifë fillestare. Pa abonim mujor.";

// The closing band of the home page and the inner author pages: an ink
// band, the question in large paper serif on the left, the two lines and
// the red button on the right; the button is the caller's
// (resolveHomepageCta / resolveAuthorPageCta).
export function ClosingCtaBand({ cta }: { cta: HomepageCta }) {
  return (
    // MORE NATIVE (2026-12-10): a rounded card on phones (globals.css).
    <section data-cta-band="closing" className="bg-primary text-primary-foreground">
      <div className="page-container flex flex-wrap items-end justify-between gap-x-20 gap-y-10 py-20 md:py-28">
        <h2 className="max-w-[11em] flex-[1_1_30rem] font-serif text-5xl leading-[0.95] font-normal tracking-[-0.03em] text-balance sm:text-7xl lg:text-[6.75rem]">
          {CLOSING_CTA_TITLE}
        </h2>
        <div className="flex flex-[0_1_24rem] flex-col gap-4">
          <p className="text-lg leading-relaxed text-primary-foreground/85">{CLOSING_CTA_LEAD}</p>
          {/* REDESIGN STEP 2: both lines above the button. */}
          <p className="text-[0.9375rem] text-primary-foreground/70">{CLOSING_CTA_NOTE}</p>
          <Link href={cta.href} className={`${ACCENT_CTA_CLASSES} mt-3 self-start`}>
            {cta.label}
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-4 shrink-0"
            >
              <path d="M4 10h12M11 5l5 5-5 5" />
            </svg>
          </Link>
        </div>
      </div>
    </section>
  );
}
