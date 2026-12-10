import type { ReactNode } from "react";
import { PageTransition } from "@/components/page-transition";

// THE REST OF THE APP (2026-12-10): the admin's screens change with the
// same motion as the site's -- the page you leave fades, the next one
// rises in -- while the admin bar and menu keep still (they sit in the
// layout, outside this template).
export default function Template({ children }: { children: ReactNode }) {
  return <PageTransition>{children}</PageTransition>;
}
