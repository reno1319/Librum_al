// BOOK TABS (2026-12-11): the book page's parts under the hero are tabs --
// Rreth librit, Vlerësimet, Rreth autorit, Të ngjashëm, Të dhënat. Pure
// helpers here; the tabs themselves are src/components/book-tabs.tsx.

export type BookTabKey = "about" | "reviews" | "author" | "similar" | "details";

/**
 * The tab a key press on the tab list moves to (focus follows): the arrows
 * step and wrap, Home and End jump to the ends; null for any other key.
 */
export function tabIndexAfterKey(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowRight":
      return (index + 1) % count;
    case "ArrowLeft":
      return (index - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/**
 * The tab the page opens on: the reviews when the reader came to review
 * (a ?rate= link from the end of the book, a review just saved, the form
 * asked open), else the first tab there is.
 */
export function openingBookTab(keys: readonly BookTabKey[], reviewing: boolean): BookTabKey | null {
  if (reviewing && keys.includes("reviews")) return "reviews";
  return keys[0] ?? null;
}
