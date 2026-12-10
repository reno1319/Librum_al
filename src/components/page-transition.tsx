"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ViewTransitionBoundary } from "@/components/view-transition-boundary";

// NATIVE SKIN (2026-12-10): every page change is a screen change. Keyed
// by the path, so a new book, author or article replaces the last one
// with an animation too (a template only remounts when the first segment
// changes); a new ?query on the same page does not. Which way it moves --
// a push from the right, a pop back, a tab cross-fade -- comes from
// <html data-nav-dir>, recorded by the tab bar (src/lib/nav-direction.ts)
// and read by globals.css (native skin). The screen is paper, so a
// sliding page never shows the one under it through its gaps.
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ViewTransitionBoundary key={pathname} enter="lb-page-enter" exit="lb-page-exit" default="none">
      <div data-screen="" className="flex flex-1 flex-col bg-background">
        {children}
      </div>
    </ViewTransitionBoundary>
  );
}
