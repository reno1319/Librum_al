import type { ReactNode } from "react";
import { PageTransition } from "@/components/page-transition";

// APP FEEL (2026-12-10): screens change like a native app's, while the
// header and the phone's tab bar keep still (globals.css). NATIVE SKIN:
// PageTransition keys the screen by its path, so every page change
// animates, not only a change of section; on phones it pushes, pops or
// cross-fades like a native navigation stack. The wrapper keeps the flex
// column the layout gives each page, so a short page still pushes the
// footer to the bottom.
export default function Template({ children }: { children: ReactNode }) {
  return <PageTransition>{children}</PageTransition>;
}
