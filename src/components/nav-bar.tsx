"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { backFallback } from "@/lib/mobile-tabs";
import { clearCoverFlight } from "@/components/cover-flight";

// NATIVE SKIN (2026-12-10): the two parts that make the header a native
// app's navigation bar on phones and tablets (under 1024px; hidden from
// there up).

type NavigationApi = { canGoBack?: boolean };
type ViewTransitionDocument = Document & { startViewTransition?: (update: () => Promise<void>) => unknown };

/**
 * One step back, with the native pop on a phone: the screen slides off to
 * the right, uncovering the one under it. React finishes a history step
 * at once, without a view transition, so the transition is started here
 * around the step -- the page as it is, then the page the router restores
 * (data-nav-dir="pop", globals.css). Anywhere else, just the step.
 */
function popBack() {
  const doc = document as ViewTransitionDocument;
  const phone = window.matchMedia("(width < 64rem) and (prefers-reduced-motion: no-preference)").matches;
  if (!doc.startViewTransition || !phone) {
    window.history.back();
    return;
  }
  const root = document.documentElement;
  // One name per transition: a cover still named from its flight in
  // would be lifted out of the page and left behind.
  clearCoverFlight();
  root.setAttribute("data-nav-dir", "pop");
  doc.startViewTransition(
    () =>
      new Promise<void>((resolve) => {
        window.addEventListener(
          "popstate",
          () => {
            // After the tab bar's own record of the step ("back").
            root.setAttribute("data-nav-dir", "pop");
            requestAnimationFrame(() => resolve());
          },
          { once: true },
        );
        window.setTimeout(resolve, 800);
        window.history.back();
      }),
  );
}

/**
 * The back chevron on every screen below a tab's first one. It steps back
 * through the app's own history (the Navigation API knows when the
 * previous page is ours); opened straight from a link, a search result or
 * another site, it goes up to the section's first screen instead. Either
 * way the page pops off to the right (data-nav-dir, nav-direction.ts).
 * A page that names its own parent (a [data-back-link], hidden on phones:
 * "Kthehuni te paneli", "Kthehuni te libri") is gone up to instead of the
 * section, by following that link.
 * No router hook: history.back() is what the router does, and the header
 * also renders outside one (its tests).
 */
export function NavBack() {
  const up = backFallback(usePathname());
  if (!up) return null;
  return (
    <Link
      href={up}
      data-nav-dir="back"
      aria-label="Kthehu"
      onClick={(event) => {
        const navigation = (window as Window & { navigation?: NavigationApi }).navigation;
        if (navigation?.canGoBack) {
          event.preventDefault();
          popBack();
          return;
        }
        const parent = document.querySelector<HTMLAnchorElement>("#main-content [data-back-link]");
        if (parent && parent.getAttribute("href") !== up) {
          event.preventDefault();
          parent.click();
        }
      }}
      className="focus-ring -ml-2.5 flex size-11 shrink-0 items-center justify-center rounded-full text-primary-foreground lg:hidden"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="lb-nudge-left size-[1.625rem]"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M15 4.5 7.5 12l7.5 7.5" />
      </svg>
    </Link>
  );
}

/**
 * The page's title, small and centred in the bar once its big title (the
 * page's h1) has scrolled up under it -- a native "large title". Found
 * again as each page streams in; hidden from screen readers, who have the
 * h1 itself. Not on the home page, whose title is the logo.
 */
export function NavTitle() {
  const pathname = usePathname();
  const [state, setState] = useState<{ path: string | null; title: string; on: boolean }>({
    path: null,
    title: "",
    on: false,
  });

  useEffect(() => {
    if (!pathname || pathname === "/") return;
    const bar = document.querySelector<HTMLElement>("[data-site-header]");
    const main = document.getElementById("main-content");
    let watched: Element | null = null;
    let observer: IntersectionObserver | null = null;

    function watchTitle() {
      const h1 = main?.querySelector("main h1") ?? null;
      if (h1 === watched) return;
      observer?.disconnect();
      watched = h1;
      if (!h1) return;
      const title = (h1.textContent ?? "").replace(/\s+/g, " ").trim();
      const barHeight = bar?.offsetHeight ?? 64;
      observer = new IntersectionObserver(
        ([entry]) => {
          // Under the bar means above it on screen, not below the fold.
          setState({ path: pathname, title, on: !entry.isIntersecting && entry.boundingClientRect.top < barHeight });
        },
        { rootMargin: `-${barHeight}px 0px 0px 0px` },
      );
      observer.observe(h1);
    }

    watchTitle();
    const streaming = new MutationObserver(watchTitle);
    if (main) streaming.observe(main, { childList: true, subtree: true });
    return () => {
      observer?.disconnect();
      streaming.disconnect();
    };
  }, [pathname]);

  const current = state.path === pathname;
  return (
    <span aria-hidden="true" data-nav-title="" data-on={current && state.on && state.title ? "" : undefined}>
      {current ? state.title : ""}
    </span>
  );
}
