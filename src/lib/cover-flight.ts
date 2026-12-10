// COVER FLIGHT (2026-12-10): a tapped book cover flies into its place on
// the book page, as in a native reading app -- one view-transition name,
// "lb-cover", on the cover you tapped and on the cover the next screen
// shows (the loading skeleton's, then the page's own). Pure helpers here;
// the browser side is src/components/cover-flight.tsx.

export const COVER_FLIGHT_NAME = "lb-cover";

/** The book id a link opens, when it opens a book page itself (not its review or gift pages). */
export function bookIdOfHref(href: string | null | undefined): string | null {
  const match = href?.match(/^\/libra\/([^/?#]+)\/?(?:[?#].*)?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

/** The book page path's book id, as above, for the screen being shown. */
export function bookIdOfPath(pathname: string | null | undefined): string | null {
  return bookIdOfHref(pathname);
}

/**
 * Whether a click flies a cover: an unmodified main-button click on a link
 * to a book page that holds a picture of the cover. Returns the book and
 * the picture's address, or null.
 */
export function coverFlightOf(click: {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  href: string | null;
  img: { currentSrc?: string; src?: string } | null;
}): { id: string; src: string } | null {
  if (click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return null;
  const id = bookIdOfHref(click.href);
  const src = click.img?.currentSrc || click.img?.src || "";
  return id && src ? { id, src } : null;
}
