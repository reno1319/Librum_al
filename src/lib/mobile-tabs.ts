// APP FEEL (2026-12-10): the bottom tab bar on phones and tablets (under
// 1024px, where the header's links are folded into the ☰ menu), like a
// native app's. Four tabs for visitors, five once signed in. Pure, so it
// is tested without rendering; drawn by src/components/mobile-tab-bar.tsx.

export type MobileTabIcon = "home" | "store" | "blog" | "library" | "dashboard" | "cart" | "account";

export type MobileTab = {
  href: string;
  label: string;
  icon: MobileTabIcon;
  // The paths this tab is "on" for: "/" only for itself, any other entry
  // for itself and everything under it.
  match: string[];
  // The cart's count bubble; null when there is no count to show.
  badge?: number | null;
};

export function buildMobileTabs(params: {
  signedIn: boolean;
  role: string | null;
  cartCount: number | null;
}): MobileTab[] {
  const { signedIn, role, cartCount } = params;
  const tabs: MobileTab[] = [
    { href: "/", label: "Kreu", icon: "home", match: ["/"] },
    // Every book, bundle, series, author and classic page belongs to the shop.
    {
      href: "/librari",
      label: "Libraria",
      icon: "store",
      match: ["/librari", "/libra", "/paketa", "/seri", "/autore", "/klasiket", "/lbn"],
    },
  ];
  if (!signedIn) {
    tabs.push(
      { href: "/blog", label: "Blog", icon: "blog", match: ["/blog"] },
      { href: "/login", label: "Hyr", icon: "account", match: ["/login", "/signup", "/forgot-password"] },
    );
    return tabs;
  }
  tabs.push(
    role === "author"
      ? { href: "/dashboard", label: "Paneli", icon: "dashboard", match: ["/dashboard"] }
      : { href: "/library", label: "Biblioteka", icon: "library", match: ["/library"] },
    { href: "/shporta", label: "Shporta", icon: "cart", match: ["/shporta"], badge: cartCount },
    { href: "/account", label: "Llogaria", icon: "account", match: ["/account", "/wishlist", "/following"] },
  );
  return tabs;
}

/** The index of the tab the path belongs to, or -1 when none does. */
export function activeMobileTab(tabs: MobileTab[], pathname: string | null): number {
  if (!pathname) return -1;
  return tabs.findIndex((tab) =>
    tab.match.some((m) => (m === "/" ? pathname === "/" : pathname === m || pathname.startsWith(`${m}/`))),
  );
}

/**
 * MORE NATIVE (2026-12-10): whether the cart toast shows -- the count
 * went up. Not when the cart tab first appears (null before: signing in)
 * nor when it goes (null after: signing out), nor when it goes down.
 */
export function cartGrew(previous: number | null, next: number | null): boolean {
  return previous !== null && next !== null && next > previous;
}

/** "3", "99+" or null: the cart bubble's text. */
export function tabBadgeText(count: number | null | undefined): string | null {
  if (count == null || count <= 0) return null;
  return count > 99 ? "99+" : String(count);
}

// NATIVE SKIN (2026-12-10): the back chevron in the phone's top bar, as
// in a native app's navigation stack. The tab screens themselves have
// none; every other page has one. It goes back through the app's own
// history; opened straight from a link, it goes up to the section's root.
const TAB_ROOTS = new Set(["/", "/librari", "/blog", "/library", "/dashboard", "/shporta", "/account", "/login", "/signup"]);

// Pages that sit under a tab without sharing its path.
const PARENTS: Record<string, string> = {
  "/wishlist": "/account",
  "/following": "/account",
  "/forgot-password": "/login",
  "/reset-password": "/login",
};

const SECTION_ROOTS: [prefix: string, root: string][] = [
  ["/libra/", "/librari"],
  ["/librari/", "/librari"],
  ["/paketa/", "/librari"],
  ["/seri/", "/librari"],
  ["/autore/", "/librari"],
  ["/klasiket/", "/librari"],
  ["/lbn/", "/librari"],
  ["/blog/", "/blog"],
  ["/dashboard/", "/dashboard"],
  ["/account/", "/account"],
  ["/library/", "/library"],
  ["/shporta/", "/shporta"],
  ["/ndihme/", "/ndihme"],
  ["/signup/", "/signup"],
];

/** Where the back chevron leads without in-app history; null on a tab screen (no chevron). */
export function backFallback(pathname: string | null): string | null {
  if (!pathname || TAB_ROOTS.has(pathname)) return null;
  if (PARENTS[pathname]) return PARENTS[pathname];
  for (const [prefix, root] of SECTION_ROOTS) {
    if (pathname.startsWith(prefix)) return root;
  }
  return "/";
}
