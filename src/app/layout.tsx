import type { Metadata, Viewport } from "next";
import { siteOriginOrNull } from "@/lib/seo";
import { Libre_Franklin, Geist_Mono, Newsreader } from "next/font/google";
import "./globals.css";

// REDESIGN STEP 1: Libre Franklin (body, variable font, so every
// weight 400-700 comes from one file). latin-ext is required for
// Albanian (ë, ç).
const libreFranklin = Libre_Franklin({
  variable: "--font-libre-franklin",
  subsets: ["latin", "latin-ext"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// EDITORIAL (2026-12-07): Newsreader replaces Libre Caslon Text for the
// headings -- a variable font with its optical-size axis, so large
// headings get the fine display cut and small ones the sturdier text cut.
const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin", "latin-ext"],
  style: ["normal", "italic"],
  axes: ["opsz"],
});

// LIBRUM 2.0 SEO-1: a title TEMPLATE, not a fixed string -- every route's
// own `metadata.title` (a plain string) automatically becomes
// "<that string> | Librum" via this template, so each page only ever
// sets its own short title, never the "| Librum" suffix itself. `default`
// is what still renders for the rare page with no metadata export of its
// own. The one deliberate exception is the homepage, which uses
// `title: { absolute: "..." }` to keep its own full brand title exactly
// as-is without the template appending a redundant second "| Librum".
//
// S2 (Renato 11-27, fix all): `default` matches the homepage's own title.
// S1 (fx3 b): metadataBase makes the site-wide share card
// (src/app/opengraph-image.png) a full librum.al address; left out when
// the origin can't be resolved, like every canonical link.
const siteOrigin = siteOriginOrNull();

export const metadata: Metadata = {
  ...(siteOrigin ? { metadataBase: new URL(siteOrigin) } : {}),
  title: {
    default: "Librum — Vetëbotim për libra elektronikë",
    template: "%s | Librum",
  },
  description: "Platformë shqiptare për botimin dhe shitjen e librave elektronikë.",
  // ALBANIAN-2: the whole public site is Albanian (Renato 10-28).
  openGraph: { locale: "sq_AL" },
  // K9 (Renato 11-14): the home-screen icon on iPhone ("Shto në ekranin
  // kryesor") and the app name under it. The Android icon comes from
  // src/app/manifest.ts.
  icons: { apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Librum", statusBarStyle: "default" },
};

// APP FEEL (2026-12-10): edge to edge on phones, like an app -- the page
// may run under the home indicator and the notch (viewport-fit=cover);
// the tab bar, the buy bar and page-container keep their content clear of
// them with env(safe-area-inset-*). The browser's bar takes the paper.
// Pinch zoom stays on.
export const viewport: Viewport = {
  themeColor: "#faf8f3",
  viewportFit: "cover",
};

// ADMIN-1A.5 FINAL PRE-COMMIT ADMIN LAYOUT CORRECTION: SiteHeader/
// SiteFooter used to render directly here, unconditionally, for every
// route in the app -- including /admin/*. They now live one level
// down, in src/app/(public)/layout.tsx, which only every existing
// public/product route is nested under; src/app/admin/layout.tsx sits
// outside that group and never inherits them. This file stays the
// single, unmoved root layout (still the only one defining <html>/
// <body> -- there is no second root layout, so error.tsx/global-error.tsx/
// not-found.tsx all keep behaving exactly as Next.js's own single-root-
// layout model already documents, and every route in the app still
// gets a full page reload only on an actual server navigation, never
// on client-side transitions within either the public or admin tree).
// The "#main-content" skip-link target and its wrapping div moved into
// (public)/layout.tsx along with SiteHeader/SiteFooter, since the
// skip-link is specifically for jumping past a site header that only
// exists there now; src/app/admin/admin-shell.tsx's own header/content
// structure doesn't need it (no comparable long nav to skip past yet).
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="sq"
      data-scroll-behavior="smooth"
      className={`${libreFranklin.variable} ${geistMono.variable} ${newsreader.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
