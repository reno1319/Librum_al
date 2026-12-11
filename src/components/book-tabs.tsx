"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { tabIndexAfterKey, type BookTabKey } from "@/lib/book-tabs";

// BOOK TABS (2026-12-11): the book page's parts under the hero, as tabs
// (src/lib/book-tabs.ts). One tab bar that stays at the top while the
// page scrolls (under the site's bar on phones and tablets), a vermilion
// line that slides to the chosen tab, the review count beside its tab,
// and on a computer the book's small cover, title and price at the right.
// Every panel is in the page from the server -- the chosen one shows, the
// others are hidden -- so their words are there for search engines and the
// page's own links. A link to anything inside a hidden panel (#vleresimet
// from the end of the book or a saved review, #te-dhenat, the hero's
// "Lexo më shumë") opens that panel first. The keyboard works as for tabs
// everywhere: the arrows, Home and End move along them.

export type BookTab = {
  key: BookTabKey;
  label: string;
  // Shown beside the label when above zero (the reviews).
  count?: number | null;
  panel: ReactNode;
};

export function BookTabs({
  tabs,
  opening,
  title,
  coverUrl,
  price,
}: {
  tabs: BookTab[];
  opening: BookTabKey | null;
  title: string;
  coverUrl: string | null;
  price: ReactNode;
}) {
  const [active, setActive] = useState<BookTabKey | null>(opening ?? tabs[0]?.key ?? null);
  const rootRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const tabRefs = useRef(new Map<BookTabKey, HTMLButtonElement>());
  const shown = useRef(false);

  // Brings the panels' top under the bar, when the bar is already stuck
  // above them (the reader scrolled down before choosing).
  function bringPanelsIntoView() {
    const root = rootRef.current;
    const bar = barRef.current;
    if (!root || !bar) return;
    const stuckAt = parseFloat(window.getComputedStyle(bar).top) || 0;
    const top = root.getBoundingClientRect().top;
    if (top < stuckAt - 1) window.scrollTo({ top: window.scrollY + top - stuckAt });
  }

  function choose(key: BookTabKey, focus: boolean) {
    setActive(key);
    if (focus) tabRefs.current.get(key)?.focus();
    bringPanelsIntoView();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const index = tabs.findIndex((tab) => tab.key === active);
    const next = tabIndexAfterKey(event.key, Math.max(index, 0), tabs.length);
    if (next === null) return;
    event.preventDefault();
    choose(tabs[next].key, true);
  }

  // Links to something inside a panel: open that panel, then show it. The
  // address itself is never read (page-messages.sources.test.ts): on
  // arrival and on a jump, the browser's own :target names the element; a
  // click names it by the link's href.
  useEffect(() => {
    function openFor(target: Element | null): boolean {
      const panel = target?.closest<HTMLElement>("[data-book-tab-panel]");
      const key = (panel?.dataset.bookTabPanel as BookTabKey | undefined) ?? null;
      if (!key) return false;
      setActive(key);
      requestAnimationFrame(() => {
        const root = rootRef.current;
        const bar = barRef.current;
        if (!root || !bar) return;
        const stuckAt = parseFloat(window.getComputedStyle(bar).top) || 0;
        window.scrollTo({ top: window.scrollY + root.getBoundingClientRect().top - stuckAt });
      });
      return true;
    }
    const first = requestAnimationFrame(() => openFor(document.querySelector(":target")));
    const onHash = () => openFor(document.querySelector(":target"));
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.('a[href^="#"]');
      const id = link ? decodeURIComponent(link.getAttribute("href")!.slice(1)) : "";
      if (id && openFor(document.getElementById(id))) event.preventDefault();
    };
    window.addEventListener("hashchange", onHash);
    document.addEventListener("click", onClick);
    return () => {
      cancelAnimationFrame(first);
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("click", onClick);
    };
  }, []);

  // The line under the chosen tab, and the chosen tab kept in view in a
  // bar that scrolls sideways (phones).
  useLayoutEffect(() => {
    const place = () => {
      const tab = active ? tabRefs.current.get(active) : null;
      const line = indicatorRef.current;
      if (!tab || !line) return;
      line.style.width = `${tab.offsetWidth}px`;
      line.style.translate = `${tab.offsetLeft}px 0`;
      line.style.opacity = "1";
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [active]);

  // A panel shown for the first time measures its folded texts and its
  // shelves now that it has a size (they listen for resize).
  useEffect(() => {
    if (!shown.current) {
      shown.current = true;
      return;
    }
    window.dispatchEvent(new Event("resize"));
    // Only sideways, in the tab row: the page itself stays where it is.
    const tab = active ? tabRefs.current.get(active) : null;
    const row = tab?.parentElement;
    if (tab && row) {
      const left = tab.offsetLeft;
      const right = left + tab.offsetWidth;
      if (left < row.scrollLeft) row.scrollTo({ left: Math.max(0, left - 8) });
      else if (right > row.scrollLeft + row.clientWidth) row.scrollTo({ left: right - row.clientWidth + 8 });
    }
  }, [active]);

  return (
    <div ref={rootRef} data-book-tabs="">
      <div ref={barRef} data-book-tabbar="" className="sticky top-0 z-20 border-y border-border bg-background/95 backdrop-blur-md">
        <div className="page-container flex h-14 items-stretch gap-6">
          <div
            role="tablist"
            aria-label="Pjesët e faqes së librit"
            className="relative -mx-2 flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] md:mx-0 [&::-webkit-scrollbar]:hidden"
          >
            {tabs.map((tab) => {
              const on = tab.key === active;
              return (
                <button
                  key={tab.key}
                  ref={(el) => {
                    if (el) tabRefs.current.set(tab.key, el);
                    else tabRefs.current.delete(tab.key);
                  }}
                  type="button"
                  role="tab"
                  id={`tab-${tab.key}`}
                  aria-selected={on}
                  aria-controls={`panel-${tab.key}`}
                  tabIndex={on ? 0 : -1}
                  onClick={() => choose(tab.key, false)}
                  onKeyDown={onKeyDown}
                  className={`focus-ring flex shrink-0 items-center gap-2 px-3 text-[0.9375rem] whitespace-nowrap transition-colors md:px-4 ${
                    on ? "font-semibold text-foreground" : "font-medium text-muted hover:text-foreground"
                  }`}
                >
                  {tab.label}
                  {!!tab.count && tab.count > 0 && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums transition-colors ${
                        on ? "bg-accent text-accent-foreground" : "bg-foreground/[0.07] text-foreground"
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
            <span
              ref={indicatorRef}
              aria-hidden="true"
              data-tab-indicator=""
              className="pointer-events-none absolute bottom-0 left-0 h-[3px] rounded-full bg-accent opacity-0 transition-[translate,width] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none"
            />
          </div>
          <div aria-hidden="true" className="ml-auto hidden min-w-0 shrink-0 items-center gap-3 lg:flex">
            {coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverUrl} alt="" className="aspect-[5/8] w-8 rounded-[2px] object-contain object-bottom shadow-[0_1px_3px_rgba(0,0,0,0.25)]" />
            ) : (
              <span className="aspect-[5/8] w-8 rounded-[2px] bg-primary shadow-[0_1px_3px_rgba(0,0,0,0.25)]" />
            )}
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="max-w-[16rem] truncate font-serif text-base text-foreground">{title}</span>
              <span className="text-sm font-semibold text-foreground">{price}</span>
            </span>
          </div>
        </div>
      </div>

      {tabs.map((tab) => (
        <div
          key={tab.key}
          role="tabpanel"
          id={`panel-${tab.key}`}
          aria-labelledby={`tab-${tab.key}`}
          data-book-tab-panel={tab.key}
          hidden={tab.key !== active}
          tabIndex={0}
          className="focus-ring page-container pt-10 pb-4 md:pt-12"
        >
          {tab.panel}
        </div>
      ))}
    </div>
  );
}
