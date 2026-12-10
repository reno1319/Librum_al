"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// LEFTOVERS (L1): a floating <details> menu that also closes on a tap
// outside it and on Escape, not only when its own summary is tapped
// again. Used by the phone dashboard "Section" menu and the Bookstore
// genre and price dropdowns. Without JavaScript it is a plain native
// <details>, exactly as before; the listeners exist only while it is
// open.

/** The parts of a document attachDismiss uses (a fake in tests). */
export type DismissDocument = Pick<Document, "addEventListener" | "removeEventListener" | "activeElement" | "body">;

/** The parts of a <details> element attachDismiss uses. */
export type DismissDetails = Pick<HTMLDetailsElement, "open" | "contains" | "querySelector">;

/**
 * While `details` is open: a pointerdown outside it closes it, and
 * Escape closes it. Escape moves focus to its <summary> only when focus
 * was inside the <details> or on <body>, so Escape pressed in some other
 * field never pulls focus away. With `closeOnFocusOut` (PHONE PASS r2,
 * audit N3: the Dashboard book row's ··· menu), focus moving to anything
 * outside it -- Tab past the last item -- closes it too. Returns the
 * cleanup that removes the listeners.
 */
export function attachDismiss(
  details: DismissDetails,
  doc: DismissDocument,
  { closeOnFocusOut = false }: { closeOnFocusOut?: boolean } = {},
): () => void {
  function onPointerDown(event: Event) {
    if (!details.contains(event.target as Node | null)) details.open = false;
  }
  function onFocusIn(event: Event) {
    if (!details.contains(event.target as Node | null)) details.open = false;
  }
  function onKeyDown(event: Event) {
    if ((event as KeyboardEvent).key !== "Escape" || !details.open) return;
    const active = doc.activeElement;
    const focusWasInside = !active || active === doc.body || details.contains(active);
    details.open = false;
    if (focusWasInside) details.querySelector<HTMLElement>("summary")?.focus();
  }
  doc.addEventListener("pointerdown", onPointerDown);
  doc.addEventListener("keydown", onKeyDown);
  if (closeOnFocusOut) doc.addEventListener("focusin", onFocusIn);
  return () => {
    doc.removeEventListener("pointerdown", onPointerDown);
    doc.removeEventListener("keydown", onKeyDown);
    if (closeOnFocusOut) doc.removeEventListener("focusin", onFocusIn);
  };
}

/** The parts of a click closesOnLinkClick reads (a fake in tests). */
export type DismissClick = {
  target: unknown;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

/**
 * BD15 follow-up (Bookstore genre box): a plain left click on a link
 * inside the open <details> closes it, so the list doesn't stay open
 * over the new results (the page keeps the same component on a
 * ?genre= change). A click that opens a new tab or window (Ctrl, Cmd,
 * Shift, Alt, a middle click) leaves this page as it is, so it stays open.
 */
export function closesOnLinkClick(click: DismissClick, details: Pick<HTMLDetailsElement, "contains">): boolean {
  if (click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return false;
  const target = click.target as { closest?: (selector: string) => unknown } | null;
  const link = typeof target?.closest === "function" ? target.closest("a[href]") : null;
  return link != null && details.contains(link as Node);
}

export function DismissableDetails({
  className,
  closeOnFocusOut = false,
  closeOnLinkClick = false,
  phoneSheet = false,
  children,
}: {
  className?: string;
  closeOnFocusOut?: boolean;
  closeOnLinkClick?: boolean;
  // MORE NATIVE (2026-12-10): on a phone the open panel is a bottom sheet
  // over a dimmed page (globals.css, data-phone-sheet). The dimmed layer
  // is its own element after the <details>, so a tap on it is a tap
  // outside -- attachDismiss closes the sheet -- and never reaches a link
  // under it.
  phoneSheet?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open || !ref.current) return;
    return attachDismiss(ref.current, document, { closeOnFocusOut });
  }, [open, closeOnFocusOut]);

  const details = (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- intended: only listens for clicks on links inside (Enter on a link also fires click); <summary> stays the real control
    <details
      ref={ref}
      className={className}
      data-phone-sheet={phoneSheet ? "" : undefined}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      onClick={
        closeOnLinkClick
          ? (e) => {
              if (e.currentTarget.open && closesOnLinkClick(e, e.currentTarget)) e.currentTarget.open = false;
            }
          : undefined
      }
    >
      {children}
    </details>
  );
  if (!phoneSheet) return details;
  return (
    <>
      {details}
      <div data-sheet-backdrop="" aria-hidden="true" />
    </>
  );
}
