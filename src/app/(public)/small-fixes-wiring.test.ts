import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { chartDayLabels } from "@/lib/chart-day-labels";
import { CoverPlaceholder } from "@/components/cover-placeholder";
import { RIGHTS_STATEMENTS } from "@/lib/rights-statements";

// AUTHOR PAGES REDESIGN: How it works reads the visitor (closing band),
// so it is async and renders against a signed-out Supabase client.
vi.mock("next/font/google", () => ({
  Playfair_Display: () => ({ className: "font-hero-letter" }),
  Ultra: () => ({ className: "font-hero-heavy" }),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => Promise.resolve({ auth: { getUser: () => Promise.resolve({ data: { user: null } }) } }),
}));

const { default: HowItWorksPage } = await import("./si-funksionon/page");
const renderHowItWorks = async () => renderToStaticMarkup(await HowItWorksPage());

// FIX1: source-level guards for the small fixes that have no page-level
// render harness, in the same style as upload-wizard.wiring.test.ts.
const root = path.join(__dirname, "..", "..", "..");
const read = (relative: string) => readFileSync(path.join(root, relative), "utf8");

describe("FIX1 X2: every header Sign up preselects Author", () => {
  it("desktop header and phone menu link to /signup?role=author", () => {
    for (const file of ["src/components/site-header.tsx", "src/components/mobile-nav.tsx"]) {
      // LR1: Libraria's own header (StoreHeaderRow, below the default
      // header) is a reader's shop, so its "Regjistrohu" goes to the
      // plain sign-up, Reader chosen; checked separately below.
      const full = read(file);
      const cut = full.indexOf("function StoreHeaderRow(");
      const source = cut === -1 ? full : full.slice(0, cut);
      expect(source).toContain('href="/signup?role=author"');
      expect(source).not.toContain('href="/signup"');
    }
  });

  it("LR1: Libraria's own header and closing box send a visitor to the reader sign-up", () => {
    const header = read("src/components/site-header.tsx");
    const store = header.slice(header.indexOf("function StoreHeaderRow("));
    expect(store).toContain('href="/signup"');
    expect(store).not.toContain("role=author");
    const page = read("src/app/(public)/librari/page.tsx");
    expect(page).toContain('href="/signup"');
    expect(page).not.toContain("role=author");
  });

  // AUTHOR PAGES REDESIGN: How it works' sign-up link is now the shared
  // closing band's button (signed out: the home page's).
  it("How it works, signed out, links to /signup?role=author", async () => {
    const html = await renderHowItWorks();
    expect(html).toContain('href="/signup?role=author"');
    expect(html).not.toContain('href="/signup"');
  });
});

describe("FIX1 X3: How it works numbers each step once", () => {
  // K5 (Renato 11-14) then fx2 a (11-27): four steps, "Hapi 1:" to
  // "Hapi 4:", each once, under a heading that says four, like the homepage.
  it("the four step titles are numbered once each", async () => {
    const html = await renderHowItWorks();
    const steps = [...html.matchAll(/>Hapi (\d):<\/span>/g)].map((m) => m[1]);
    expect(steps).toEqual(["1", "2", "3", "4"]);
    expect(html).toContain(">Botoni në katër hapa</h2>");
    expect(html).not.toContain("tre hapa");
    expect(html).toContain("</span> Krijoni librin</h3>");
    expect(html).toContain("</span> Vendosni çmimin dhe botojeni</h3>");
    expect(html).not.toContain("Gjashtë hapa");
    expect(html).not.toContain("list-decimal");
  });

  // K5 (his pick): one rights line, no list of the statements.
  it("step 3 has one rights line and does not list the statements", async () => {
    const html = await renderHowItWorks();
    expect(html).toContain("Zgjidhni deklaratën e të drejtave që i korrespondon librit tuaj.");
    for (const { text } of Object.values(RIGHTS_STATEMENTS)) {
      expect(html).not.toContain(text.replace("'", "&#x27;"));
    }
  });
});

describe("FIX1 X12: header on one row, Log out easy to find, one word for it", () => {
  const header = read("src/components/site-header.tsx");

  it("does not wrap from 1024px up", () => {
    expect(header).toContain("lg:flex-nowrap");
  });

  // PROFILE (2026-12-10): the owner asked for Log out to stand out, so it
  // is no longer FIX1's quiet text link: both headers draw a small
  // vermilion button with the log-out icon -- still the one word "Dil".
  it("draws Log out as the highlighted log-out button, saying Dil", () => {
    const logouts = [...header.matchAll(/<button type="submit" data-logout-header="" className=\{(\w+)\}>[\s\S]*?<span>Dil<\/span>/g)];
    expect(logouts.map((m) => m[1])).toEqual(["LOGOUT_BUTTON_CLASSES", "LOGOUT_BUTTON_CLASSES"]);
  });

  it('says "Log out" everywhere, never "Sign out"', () => {
    for (const file of [
      "src/app/admin/admin-shell.tsx",
      "src/app/admin/admin-mobile-nav.tsx",
      "src/app/admin/login/page.tsx",
    ]) {
      const source = read(file);
      expect(source).toContain("Log out");
      expect(source).not.toMatch(/>\s*Sign out\s*</);
    }
    // ALBANIAN-7: the reader's Account page says "Dil", like the header.
    const account = read("src/app/(public)/account/page.tsx");
    expect(account).toMatch(/>\s*Dil\s*</);
    expect(account).not.toMatch(/>\s*(Log out|Sign out)\s*</);
  });
});

describe("FIX1 X13: chart labels carry the month", () => {
  it("the first bar names its month", () => {
    expect(chartDayLabels([new Date(Date.UTC(2026, 9, 12))])[0]).toEqual({ day: "12", month: "tet" });
  });
});

describe("FIX1 X14: the cover placeholder", () => {
  it("is a green cover with the title in serif and the author under it, hidden from screen readers", () => {
    const html = renderToStaticMarkup(
      CoverPlaceholder({ title: "Era e Veriut", authorName: "Arta", className: "w-16" }),
    );
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("bg-primary");
    expect(html).toContain("text-primary-foreground");
    expect(html.indexOf("Era e Veriut")).toBeLessThan(html.indexOf("Arta"));
    expect(html).toMatch(/font-serif[^"]*">Era e Veriut/);
  });

  it("leaves out an empty title or author rather than drawing a blank line", () => {
    const html = renderToStaticMarkup(CoverPlaceholder({ title: " ", authorName: null }));
    expect(html).not.toContain("<span");
  });

  it("replaces every no-cover block on reader and dashboard surfaces", () => {
    for (const file of [
      "src/components/book-card.tsx",
      "src/components/library-book-card.tsx",
      "src/components/author-book-row.tsx",
      "src/app/(public)/libra/[id]/page.tsx",
      // LR1 patch 3: the Libraria no-cover block is now the banner's.
      "src/components/libraria-banner.tsx",
      "src/app/(public)/autore/[id]/page.tsx",
    ]) {
      const source = read(file);
      expect(source).toContain("<CoverPlaceholder");
      expect(source).not.toMatch(/aspect-\[2\/3\] w-full rounded[^"]*bg-border/);
    }
  });
});

describe("FIX1 X15: one heading style", () => {
  it("no serif heading on a public or dashboard page is bold", () => {
    const files = [
      "src/components/ui/page-header.tsx",
      "src/app/(public)/si-funksionon/page.tsx",
      "src/app/(public)/dashboard/books/[id]/edit/page.tsx",
      "src/app/(public)/dashboard/balance/page.tsx",
      "src/app/(public)/kushtet/page.tsx",
      "src/app/(public)/account/page.tsx",
      "src/components/page-bands.tsx",
      "src/app/(public)/rreth-nesh/page.tsx",
      "src/app/(public)/ndihme/page.tsx",
      "src/app/(public)/fitimet/page.tsx",
      "src/app/(public)/privatesia/page.tsx",
      "src/app/(public)/rimbursimet/page.tsx",
    ];
    for (const file of files) {
      const headings = read(file).match(/<h[1-4]\b[^>]*font-serif[^>]*>/g) ?? [];
      for (const tag of headings) {
        expect(tag).not.toMatch(/font-(semibold|bold|medium)/);
      }
    }
  });
});

describe("AUTHOR PAGES REDESIGN: the Terms contents box", () => {
  it("lists every numbered section heading, in order, by its anchor", () => {
    const source = read("src/app/(public)/kushtet/page.tsx");
    const list = source.match(/const SECTION_TITLES = \[([\s\S]*?)\];/)![1];
    const titles = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1].replace("'", "&apos;"));
    const headings = [...source.matchAll(/<section id="section-(\d+)"[^>]*>\s*<h2[^>]*>\s*<span[^>]*>\1\.<\/span> ([^\n<]+)/g)];
    expect(headings.map((m) => m[1])).toEqual(titles.map((_, i) => String(i + 1)));
    expect(headings.map((m) => m[2].trim())).toEqual(titles);
    expect(titles).toHaveLength(18);
  });
});

describe("fx1 b + rg3 a: Regjistrohu and Hyr, one word each", () => {
  it("the sign-up page's tab title and submit button say Regjistrohu", () => {
    const source = read("src/app/(public)/signup/page.tsx");
    expect(source).toContain('title: "Regjistrohu",');
    expect(source).not.toContain("Krijo llogari");
  });
});

describe("site check-up P6: small accessibility fixes", () => {
  // EDITORIAL (2026-12-07): the numbers are vermilion now (5.0:1 on paper).
  it("Kushtet's section numbers are dark enough on paper (5.0:1, was 4.43)", () => {
    const source = read("src/app/(public)/kushtet/page.tsx");
    expect(source).not.toContain("#8a6d12");
    expect(source).toContain("text-accent");
  });

  it("Fitimet's sideways-scrolling table box is reachable by keyboard and named", () => {
    const source = read("src/app/(public)/fitimet/page.tsx");
    expect(source).toMatch(
      /role="region"\s+aria-label="Shembuj për një shitje"\s+tabIndex=\{0\}\s+className="focus-ring [^"]*overflow-x-auto/,
    );
  });

  it("the Libraria banner's slides are groups, not list items", () => {
    const source = read("src/components/libraria-banner.tsx");
    expect(source).not.toMatch(/<li[\s>]/);
    expect(source).not.toMatch(/<ul[\s>]/);
    expect(source).toMatch(/<div\s+key=\{slide\.id\}\s+role="group"\s+aria-roledescription="slide"/);
  });
});
