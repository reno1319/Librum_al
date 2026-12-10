import * as React from "react";
import type { ReactNode } from "react";

// APP FEEL (2026-12-10): React's <ViewTransition>, which animates route
// changes and Suspense reveals with the browser's View Transitions API
// (Next.js guide: Designing view transitions). It ships in the React
// build Next.js bundles for the App Router (19.3); the react package the
// unit tests load (19.2) has none, so there this renders its children as
// they are. Browsers without the API swap pages instantly, as before.
// The class names (lb-page-enter ...) are styled in globals.css.

type ViewTransitionProps = {
  children: ReactNode;
  name?: string;
  enter?: string;
  exit?: string;
  update?: string;
  share?: string;
  default?: string;
};

const ReactViewTransition = (React as unknown as { ViewTransition?: React.ComponentType<ViewTransitionProps> })
  .ViewTransition;

export function ViewTransitionBoundary(props: ViewTransitionProps) {
  if (!ReactViewTransition) return <>{props.children}</>;
  return <ReactViewTransition {...props} />;
}
