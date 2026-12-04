/**
 * Discard fix: the key for the Details form on a book's editor. The
 * description box, the 18+ tick and the original author keep what was
 * typed in the browser, and "Hidhni ndryshimet" (and a review decision)
 * changes them on the server without leaving the page. A new key when
 * any of the three changes makes React build the form again from the
 * book, so a discarded value is neither shown nor saved again.
 *
 * Editor hotfix (12-04): this lives here, not in the "use client" file
 * src/components/book-details-form.tsx, because the server component
 * book-editor-view.tsx calls it while rendering. A function exported
 * from a "use client" file is only a client reference on the server, and
 * calling it there throws (the Details tab showed the error page).
 */
export function detailsFormKey(initial: { description: string; isAdult: boolean; originalAuthor: string }): string {
  const text = JSON.stringify([initial.description, initial.isAdult, initial.originalAuthor]);
  // FNV-1a, 32 bit: a short key instead of the whole description.
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `details-${hash.toString(36)}-${text.length}`;
}
