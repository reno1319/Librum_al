// NATIVE SKIN (2026-12-10): which way the next page change moves, as in
// a native app's navigation stack. A link pushes the next screen in from
// the right; the back chevron, the browser's back button and a tap on the
// current tab (back to its first screen) pop it off to the right; the
// other tabs cross-fade. Kept on <html data-nav-dir>, where globals.css
// (native skin) picks the slide for the page's view transition. Pure
// helpers, so they are tested without a DOM.

// "pop" is the back chevron's own (nav-bar.tsx), set around its history
// step; "zoom" a tapped cover's, set after the click (cover-flight.tsx).
export type NavDirection = "forward" | "back" | "tab" | "none" | "pop" | "zoom";

const DIRECTIONS: readonly string[] = ["forward", "back", "tab", "none"];

/** The parts of an element the click check uses (a fake in tests). */
export type NavTarget = {
  closest(selector: string): { getAttribute(name: string): string | null } | null;
};

/**
 * The direction a click starts, or null when it was on nothing that
 * navigates. A link's own data-nav-dir wins; a tab bar link switches tabs;
 * any other link or button (a form's submit, which may redirect) pushes.
 */
export function directionOfClick(target: NavTarget | null): NavDirection | null {
  const control = target?.closest("a[href], button");
  if (!control) return null;
  const own = control.getAttribute("data-nav-dir");
  if (own && DIRECTIONS.includes(own)) return own as NavDirection;
  return target?.closest("[data-mobile-tabbar]") ? "tab" : "forward";
}

/**
 * The direction of a history step (back or forward button, swipe). When
 * the browser has already animated it -- iPhone's swipe back --
 * hasUAVisualTransition is true and the page must not slide a second time.
 */
export function directionOfPop(event: { hasUAVisualTransition?: boolean }): NavDirection {
  return event.hasUAVisualTransition ? "none" : "back";
}

// The parts of document and window the watcher uses (fakes in tests).
export type NavDirectionDocument = Pick<Document, "addEventListener" | "removeEventListener">;
export type NavDirectionWindow = Pick<Window, "addEventListener" | "removeEventListener">;

/**
 * Records each click's and each history step's direction on `root`
 * (document.documentElement) as data-nav-dir. Returns the cleanup.
 */
export function watchNavDirection(
  root: Pick<Element, "setAttribute">,
  doc: NavDirectionDocument,
  win: NavDirectionWindow,
): () => void {
  function onClick(event: Event) {
    const direction = directionOfClick(event.target as NavTarget | null);
    if (direction) root.setAttribute("data-nav-dir", direction);
  }
  function onPop(event: Event) {
    root.setAttribute("data-nav-dir", directionOfPop(event as Event & { hasUAVisualTransition?: boolean }));
  }
  // Capture: the direction is set before Next.js starts the navigation.
  doc.addEventListener("click", onClick, true);
  win.addEventListener("popstate", onPop);
  return () => {
    doc.removeEventListener("click", onClick, true);
    win.removeEventListener("popstate", onPop);
  };
}
