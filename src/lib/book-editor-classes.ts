// The book editor's shared class names (D1, Renato 11-04), in a file
// without "use client" so server components can use them too.
//
// They used to live in the "use client" file book-editor-ui.tsx. A
// server component that imports a value from a "use client" file gets
// only a client reference (a function), not the string: put inside a
// template like `${EDITOR_FIELD_CLASSES} max-w-80` it became the
// function's text in the class attribute (Content tab ISBN, LBN and
// Publisher blocks, audit F1 of the 12-04 editor hotfix).
//
// Field sizes: 34px tall with 14px text on a computer; 44px with 16px
// text on a phone, because iPhone Safari zooms in on any text box with
// smaller text when it is tapped.

export const EDITOR_CONTROL_CLASSES =
  "focus-ring w-full rounded-md border border-control bg-surface px-2.5 h-11 text-base sm:h-[34px] sm:text-sm disabled:bg-background disabled:text-muted";

/** A field's bold label (above the field). */
export const EDITOR_LABEL_CLASSES = "text-sm font-bold text-foreground";
/** A field and its label, hint and error, stacked. */
export const EDITOR_FIELD_CLASSES = "flex flex-col gap-1";
/** A small line under a field. */
export const EDITOR_HINT_CLASSES = "text-[13px] text-muted";

/** A small outlined button inside a section (Hiq, + Krijo seri të re...). */
export const EDITOR_SMALL_BUTTON =
  "focus-ring inline-flex min-h-11 w-fit items-center justify-center rounded-control border border-control bg-surface px-3.5 text-sm font-medium text-foreground hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-8";
