"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { IconClose, IconShare } from "@/components/icons";

// P1 book page (design B, 2026-11-10): the small browser-side
// pieces of the new book page. Each one renders the plain, complete
// content on the server, so without JavaScript nothing is hidden:
// - ExpandableText: the full text; once the browser has measured it and
//   it is taller than `lines` lines, it folds and "Lexo më shumë" opens it.
//   The fold ends under a whole line of text (al1 a, 2026-11-30), never
//   through one, even when a paragraph gap sits inside the folded part.
//   With `growToBottomOf` (ba1 b, 2026-12-02), while `growMedia` matches,
//   the fold grows by whole lines (never under `lines`) until the button
//   sits level with the bottom of that element (the book page cover).
// - CoverZoom: a link to the cover image itself; with JavaScript it opens
//   the large cover in a popup instead.
// - ShareIconButton (Amazon page, item 29): the round share button on the
//   cover -- the phone's own share sheet where there is one, otherwise it
//   copies the link ("U kopjua").
// - TileStrip (item 5): the quick-fact tiles in one row, five at a time
//   on a computer with an arrow for the rest; phones swipe.
// (CopyLinkButton moved into the share row, src/components/share-buttons.tsx.)

// The button's top margin (mt-1.5) plus its height (py-1 + one 20px
// line), used before the button exists to be measured.
const BUTTON_BLOCK_FALLBACK = 6 + 28;

export function ExpandableText({
  children,
  lines = 4,
  growToBottomOf,
  growMedia,
  className,
}: {
  children: ReactNode;
  lines?: number;
  // A CSS selector: grow the fold to end the button level with the
  // bottom of this element (only while `growMedia` matches, if given).
  growToBottomOf?: string;
  growMedia?: string;
  className?: string;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  // The folded height in px, once measured; null = never folds.
  const [foldHeight, setFoldHeight] = useState<number | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const target = growToBottomOf ? document.querySelector<HTMLElement>(growToBottomOf) : null;
    const media = target && growMedia ? window.matchMedia(growMedia) : null;
    const measure = () => {
      const lineHeight = parseFloat(window.getComputedStyle(el).lineHeight) || 24;
      const boxes = textLineBoxes(el);
      let shown = lines;
      if (target && (!media || media.matches)) {
        const targetBottom = target.getBoundingClientRect().bottom - el.getBoundingClientRect().top;
        const button = buttonRef.current;
        const buttonBlock = button
          ? button.offsetHeight + (parseFloat(window.getComputedStyle(button).marginTop) || 0)
          : BUTTON_BLOCK_FALLBACK;
        // +1: a part of a pixel past the cover still reads as level.
        shown = linesToFill(boxes, lines, lineHeight, el.scrollHeight, targetBottom - buttonBlock + 1);
      }
      setFoldHeight(foldHeightForLines(boxes, shown, lineHeight, el.scrollHeight));
    };
    measure();
    // Lines wrap differently when the window gets narrower or wider; the
    // cover changes height when it loads or the column resizes.
    window.addEventListener("resize", measure);
    media?.addEventListener("change", measure);
    const observer = target && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (target) {
      observer?.observe(target);
      target.addEventListener("load", measure);
    }
    return () => {
      window.removeEventListener("resize", measure);
      media?.removeEventListener("change", measure);
      observer?.disconnect();
      target?.removeEventListener("load", measure);
    };
  }, [lines, growToBottomOf, growMedia]);

  const foldable = foldHeight !== null;
  const folded = foldable && !open;
  return (
    <div className={className}>
      <div
        id={id}
        ref={contentRef}
        className={folded ? "relative overflow-hidden" : undefined}
        style={folded ? { maxHeight: `${foldHeight}px` } : undefined}
      >
        {children}
        {folded && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-surface to-transparent"
          />
        )}
      </div>
      {foldable && (
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
          className="focus-ring mt-1.5 rounded-sm py-1 text-sm font-medium text-primary underline underline-offset-2 hover:decoration-2"
        >
          {open ? "Lexo më pak" : "Lexo më shumë"}
        </button>
      )}
    </div>
  );
}

// The top and bottom (px, from the top of `el`) of every piece of text
// inside it, as the browser laid them out.
function textLineBoxes(el: HTMLElement): { top: number; bottom: number }[] {
  const origin = el.getBoundingClientRect().top;
  const boxes: { top: number; bottom: number }[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    for (const r of Array.from(range.getClientRects())) {
      if (r.height > 0) boxes.push({ top: r.top - origin, bottom: r.bottom - origin });
    }
  }
  return boxes;
}

// Where to fold so that exactly the first `lines` lines of text show in
// full: just under the `lines`-th line, half of the leading below its
// letters (so the next line's letters never peek in). null = the text has
// `lines` lines or fewer (or one short extra), so it never folds. Without
// any laid-out text (no layout), falls back to `lines` x line height.
export function foldHeightForLines(
  boxes: { top: number; bottom: number }[],
  lines: number,
  lineHeight: number,
  scrollHeight: number,
): number | null {
  if (boxes.length === 0) {
    // A little room, so one short extra line never gets a button.
    return scrollHeight > lineHeight * (lines + 0.5) ? Math.round(lineHeight * lines) : null;
  }
  // Pieces of text on the same line (e.g. a bold word) share a line:
  // group them by where they sit, top to bottom.
  const sorted = [...boxes].sort((a, b) => a.top - b.top);
  const rows: { top: number; bottom: number }[] = [];
  for (const b of sorted) {
    const last = rows[rows.length - 1];
    if (last && b.top < last.bottom - 2) {
      last.bottom = Math.max(last.bottom, b.bottom);
    } else {
      rows.push({ ...b });
    }
  }
  if (rows.length <= lines) return null;
  const row = rows[lines - 1];
  const leading = Math.max(0, (lineHeight - (row.bottom - row.top)) / 2);
  return Math.ceil(row.bottom + leading);
}

// How many lines to show (never fewer than `minLines`) so the fold ends
// as low as it can without passing `maxFold` px. The whole text fits =
// all its lines (then it never folds).
export function linesToFill(
  boxes: { top: number; bottom: number }[],
  minLines: number,
  lineHeight: number,
  scrollHeight: number,
  maxFold: number,
): number {
  let shown = minLines;
  for (;;) {
    const fold = foldHeightForLines(boxes, shown + 1, lineHeight, scrollHeight);
    if (fold === null) {
      // shown + 1 lines is the whole text: show it all only if it fits.
      return scrollHeight <= maxFold ? shown + 1 : shown;
    }
    if (fold > maxFold) return shown;
    shown += 1;
  }
}

export function CoverZoom({
  src,
  alt,
  children,
}: {
  src: string;
  alt: string;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  return (
    <>
      <a
        href={src}
        aria-label="Shikoni ballinën të madhe"
        className="focus-ring block cursor-zoom-in rounded-[3px]"
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          dialogRef.current?.showModal();
        }}
      >
        {children}
      </a>
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- intended: a mouse click on the dark backdrop closes the picture; keyboard users close it with Escape (built into <dialog>) */}
      <dialog
        ref={dialogRef}
        aria-label={alt}
        onClick={(event) => {
          // A click on the dark backdrop (the dialog itself) closes it.
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
        className="m-auto max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] overflow-visible bg-transparent p-0 backdrop:bg-black/70"
      >
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={alt}
            className="block max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] object-contain"
          />
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Mbyll"
            className="focus-ring absolute top-2 right-2 flex size-10 items-center justify-center rounded-full bg-white/90 text-foreground hover:bg-white"
          >
            <IconClose className="size-5" />
          </button>
        </div>
      </dialog>
    </>
  );
}

export function ShareIconButton({
  url,
  title,
  className,
}: {
  url: string;
  title: string;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <>
      <button
        type="button"
        aria-label="Ndajeni librin"
        title="Ndajeni librin"
        className={className}
        onClick={() => {
          if (typeof navigator.share === "function") {
            // A cancelled share sheet rejects; nothing to report.
            navigator.share({ title, url }).catch(() => {});
            return;
          }
          if (!navigator.clipboard?.writeText) {
            setState("failed");
            return;
          }
          navigator.clipboard.writeText(url).then(
            () => setState("copied"),
            () => setState("failed"),
          );
        }}
      >
        <IconShare className="size-[0.9375rem] md:size-5" />
      </button>
      <span role="status" className="sr-only">
        {state === "copied" ? "U kopjua" : state === "failed" ? "Kopjojeni nga shiriti i adresës" : ""}
      </span>
      {state === "copied" && (
        <span aria-hidden="true" className="absolute top-full right-0 mt-1 rounded-[3px] bg-foreground px-2 py-0.5 text-xs whitespace-nowrap text-surface">
          U kopjua
        </span>
      )}
    </>
  );
}

export function TileStrip({ children }: { children: ReactNode }) {
  const listRef = useRef<HTMLDListElement>(null);
  // True once the browser has measured more tiles than fit.
  const [more, setMore] = useState(false);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const measure = () => setMore(el.scrollWidth > el.clientWidth + 1);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  return (
    // BOOK PAGE (2026-12-11): room for the arrow only when there is more to see.
    <div className={`relative ${more ? "md:pr-10" : ""}`}>
      <dl
        ref={listRef}
        data-detail-tiles=""
        className="flex snap-x overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </dl>
      {more && (
        <button
          type="button"
          aria-label="Më shumë të dhëna"
          onClick={() => {
            const el = listRef.current;
            if (!el) return;
            const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
            el.scrollTo({ left: atEnd ? 0 : el.scrollLeft + el.clientWidth, behavior: "smooth" });
          }}
          className="focus-ring absolute top-1/2 right-0 flex size-[1.875rem] -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-base text-foreground shadow-[0_2px_6px_rgba(0,0,0,0.1)] hover:bg-surface-hover max-md:hidden"
        >
          <span aria-hidden="true">›</span>
        </button>
      )}
    </div>
  );
}
