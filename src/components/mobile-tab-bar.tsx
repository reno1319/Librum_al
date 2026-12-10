"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { activeMobileTab, tabBadgeText, type MobileTab, type MobileTabIcon } from "@/lib/mobile-tabs";

// APP FEEL (2026-12-10): the bottom tab bar on phones and tablets (under
// 1024px), as in a native app. Glass over the page, a red bar that slides
// to the current tab, the current tab's icon filled and given a small pop
// (globals.css, lb-pop). The tabs come from src/lib/mobile-tabs.ts via
// the header. globals.css (app shell) keeps the page clear of it, lifts
// the feedback button above it, and slides it away while the book page's
// buy bar shows or a text field is being typed in.

const ICONS: Record<MobileTabIcon, ReactNode> = {
  home: (
    <>
      <path d="M3.5 10.5 12 3.5l8.5 7" />
      <path d="M5.5 9v11h5v-5.5h3V20h5V9" />
    </>
  ),
  store: (
    <>
      <path d="M4 20.5h16" />
      <path d="M5 4h3.5v16.5H5zM10.5 6h3.5v14.5h-3.5z" />
      <path d="m15.6 6.9 3.2-.9 3.4 13.8-3.2.8z" />
    </>
  ),
  blog: (
    <>
      <path d="M4.5 4h11v16h-9a2 2 0 0 1-2-2z" />
      <path d="M15.5 8.5h3V18a2 2 0 0 1-2 2h-1" />
      <path d="M7.5 8h5M7.5 11.5h5M7.5 15h3" />
    </>
  ),
  library: (
    <>
      <path d="M12 6c-1.5-1.3-3.6-2-6-2H4v14h2c2.4 0 4.5.7 6 2" />
      <path d="M12 6c1.5-1.3 3.6-2 6-2h2v14h-2c-2.4 0-4.5.7-6 2" />
      <path d="M12 6v14" />
    </>
  ),
  dashboard: (
    <>
      <path d="M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z" />
    </>
  ),
  cart: (
    <>
      <path d="M5.5 8h13l-1 12.5h-11z" />
      <path d="M9 8V7a3 3 0 0 1 6 0v1" />
    </>
  ),
  account: (
    <>
      <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />
      <path d="M4.5 20.5c.8-3.6 3.8-6 7.5-6s6.7 2.4 7.5 6" />
    </>
  ),
};

export function MobileTabBar({ tabs }: { tabs: MobileTab[] }) {
  const pathname = usePathname();
  const active = activeMobileTab(tabs, pathname);
  const share = 100 / tabs.length;

  return (
    <nav
      aria-label="Shiriti i navigimit"
      data-mobile-tabbar=""
      className="fixed inset-x-0 bottom-0 z-30 border-t border-foreground/10 bg-background/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-16px_rgb(21_20_18/0.35)] backdrop-blur-xl backdrop-saturate-150 transition-[translate] duration-300 ease-out motion-reduce:transition-none lg:hidden"
    >
      <div className="relative mx-auto flex max-w-xl">
        {/* The red bar over the current tab; it slides from tab to tab. */}
        <span
          aria-hidden="true"
          className="absolute top-0 left-0 h-0.5 bg-accent transition-[translate,opacity] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none"
          style={{ width: `${share}%`, translate: `${Math.max(active, 0) * 100}% 0`, opacity: active < 0 ? 0 : 1 }}
        />
        {tabs.map((tab, i) => {
          const on = i === active;
          const badge = tabBadgeText(tab.badge);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={on ? (pathname === tab.href ? "page" : "true") : undefined}
              aria-label={badge ? `${tab.label}, ${badge} libra` : undefined}
              className={`focus-ring flex min-h-14 flex-1 flex-col items-center justify-center gap-1 pt-2 pb-1.5 text-[0.6875rem] leading-none select-none transition-colors ${
                on ? "font-semibold text-foreground" : "text-muted hover:text-foreground"
              }`}
            >
              <span className={`relative ${on ? "lb-pop" : ""}`}>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="size-6"
                  fill={on ? "currentColor" : "none"}
                  fillOpacity={on ? 0.12 : undefined}
                  stroke="currentColor"
                  strokeWidth={on ? 1.9 : 1.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {ICONS[tab.icon]}
                </svg>
                {badge && (
                  <span
                    key={badge}
                    aria-hidden="true"
                    className="lb-pop absolute -top-1.5 -right-2.5 min-w-[1.125rem] rounded-full bg-accent px-1 text-center text-[0.625rem] leading-[1.125rem] font-bold text-accent-foreground"
                  >
                    {badge}
                  </span>
                )}
              </span>
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
