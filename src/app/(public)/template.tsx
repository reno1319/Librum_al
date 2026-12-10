import type { ReactNode } from "react";
import { ViewTransitionBoundary } from "@/components/view-transition-boundary";

// APP FEEL (2026-12-10): screens change like a native app's -- the page
// you leave fades, the next one rises into place, while the header and
// the phone's tab bar keep still (globals.css). Unlike the layout, a
// template is remounted when the route's first segment changes, so its
// boundary enters and exits on those navigations. The wrapper keeps the
// flex column the layout gives each page, so a short page still pushes
// the footer to the bottom.
export default function Template({ children }: { children: ReactNode }) {
  return (
    <ViewTransitionBoundary enter="lb-page-enter" exit="lb-page-exit" default="none">
      <div className="flex flex-1 flex-col">{children}</div>
    </ViewTransitionBoundary>
  );
}
