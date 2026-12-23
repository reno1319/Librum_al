"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CoverPlaceholder } from "@/components/cover-placeholder";
import { SLIDE_ROTATE_MS } from "@/lib/libraria-banner";

// LR1 patch 3 (Renato 2026-11-25): the banner at the top of Libraria.
// Each slide is the staff picture (a taller phone picture when staff
// gave one, else the wide one's middle, lr3-9 b) with the book's cover,
// the tag staff typed (lr3-2 b, none when empty), the book's own title
// (lr3-1 a), "nga <author>", the one-line description and "Shiko
// librin"; the whole slide opens the book page.
// lr3-3 a: slides change by themselves every 6 seconds; a hover or a
// keyboard focus pauses them, and a tap on an arrow or a dot, or a
// swipe, stops them. Dots show which slide; phones swipe. Readers who
// turn motion off get no movement at all. With one slide there are no
// arrows or dots.
// Wider banner (Renato 2026-11-30, wb1 d): the picture runs edge to
// edge (up to 2400, the picture's own width) and is 420 tall from
// 1280 up (380 from 1024, so less of the picture's sides is cut;
// 300 from 640 and 340 on phones, as before); the
// cover, words and arrows stay lined up with the shelves.

export type BannerSlide = {
  id: string;
  href: string;
  title: string;
  author: string | null;
  description: string;
  tag: string | null;
  pictureUrl: string;
  phonePictureUrl: string | null;
  coverUrl: string | null;
  // The book's price label ("550 L"); null = no "Bleje" pill.
  price?: string | null;
};

const SWIPE_PX = 40;

export function LibrariaBanner({ slides, heading }: { slides: BannerSlide[]; heading?: ReactNode }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(true);
  const startX = useRef<number | null>(null);
  // A swipe must not also open the book page.
  const swiped = useRef(false);
  const count = slides.length;

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (count < 2 || paused || stopped || reduceMotion) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % count), SLIDE_ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [count, paused, stopped, reduceMotion]);

  const go = useCallback(
    (next: number) => {
      setStopped(true);
      setIndex(((next % count) + count) % count);
    },
    [count],
  );

  if (count === 0) return null;

  // LIBRARIA REDESIGN (12-22, "Version B – card carousel"): the slides
  // are rounded cards in the shelves' column; the next one peeks in at
  // the right. The heading, a 01 / 04 counter and the arrows sit above
  // them; a progress line sits below.
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <section
      aria-roledescription="carousel"
      aria-label="Të veçuara në Librum"
      className="relative overflow-x-clip"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
      }}
    >
      <div className="page-container flex items-end justify-between gap-4">
        {heading}
        {count > 1 && (
          <div className="flex shrink-0 items-center gap-2.5 pb-1">
            <span className="mr-2 hidden text-[0.8125rem] text-muted tabular-nums sm:inline" aria-hidden="true">
              {pad(index + 1)} / {pad(count)}
            </span>
            <Arrow direction="back" onClick={() => go(index - 1)} />
            <Arrow direction="forward" onClick={() => go(index + 1)} />
          </div>
        )}
      </div>

      <div
        className="page-container mt-6 touch-pan-y"
        onPointerDown={(e) => {
          startX.current = e.clientX;
          swiped.current = false;
        }}
        onClickCapture={(e) => {
          if (swiped.current) {
            e.preventDefault();
            swiped.current = false;
          }
        }}
        onPointerUp={(e) => {
          if (startX.current === null || count < 2) return;
          const dx = e.clientX - startX.current;
          startX.current = null;
          if (Math.abs(dx) >= SWIPE_PX) {
            swiped.current = true;
            go(index + (dx < 0 ? 1 : -1));
          }
        }}
      >
        {/* Site check-up P6 (11-27): plain boxes, not a list. Each slide
            is a named group, and list items may not take another role. */}
        <div
          className={`flex gap-5 [--slide-w:90%] sm:[--slide-w:78%] ${reduceMotion ? "" : "transition-transform duration-500 ease-out"}`}
          style={{
            transform:
              count > 1 ? `translateX(calc(${index} * -1 * (var(--slide-w) + 1.25rem)))` : undefined,
          }}
        >
          {slides.map((slide, i) => (
            <div
              key={slide.id}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} nga ${count}`}
              aria-hidden={i !== index}
              inert={i !== index}
              className={count > 1 ? "w-[var(--slide-w)] shrink-0" : "w-full shrink-0"}
            >
              <Slide slide={slide} eager={i === 0} colour={i} />
            </div>
          ))}
        </div>
      </div>

      {count > 1 && (
        <div className="page-container mt-5">
          <div className="flex h-[3px] gap-1 overflow-hidden rounded-full bg-border/60">
            {slides.map((slide, i) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => go(i)}
                aria-label={`Shko te slajdi ${i + 1}`}
                aria-current={i === index ? "true" : undefined}
                className={`focus-ring h-full flex-1 transition-colors motion-reduce:transition-none ${
                  i === index ? "bg-accent" : "bg-transparent hover:bg-border"
                }`}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

// LIBRARIA REDESIGN (12-23, "Version B" as drawn): each slide is a
// solid-colour card -- the words on the left, the cover on the right,
// a "Bleje · <price>" pill. The colours take turns down the slides.
const SLIDE_COLOURS = [
  { bg: "#c8321c", fg: "#faf8f3" },
  { bg: "#1f3b4d", fg: "#faf8f3" },
  { bg: "#e8dcc4", fg: "#151412" },
  { bg: "#2f4a3a", fg: "#f3ead8" },
];

function Slide({ slide, eager, colour }: { slide: BannerSlide; eager: boolean; colour: number }) {
  const { bg, fg } = SLIDE_COLOURS[colour % SLIDE_COLOURS.length];
  return (
    <Link
      href={slide.href}
      draggable={false}
      style={{ backgroundColor: bg, color: fg }}
      className="focus-ring group relative flex min-h-[420px] overflow-hidden rounded-[20px] sm:min-h-[380px] lg:h-[400px]"
    >
      <div className="relative flex w-full flex-col-reverse justify-between gap-6 p-7 sm:flex-row sm:items-stretch sm:gap-8 sm:p-12">
        <div lang="sq" className="flex min-w-0 max-w-xl flex-col">
          {slide.tag && (
            <span className="text-xs font-semibold tracking-[0.14em] uppercase opacity-75">{slide.tag}</span>
          )}
          <p className="mt-3 line-clamp-2 font-serif text-[2.25rem] leading-[1.02] font-normal sm:text-[2.875rem]">
            {slide.title}
          </p>
          {slide.author && <p className="mt-2 text-sm opacity-80">nga {slide.author}</p>}
          <p className="mt-4 line-clamp-3 text-[0.9375rem] leading-relaxed opacity-85">{slide.description}</p>
          <span
            style={{ backgroundColor: fg, color: bg }}
            className="mt-6 inline-flex min-h-11 w-fit items-center rounded-full px-6 text-sm font-semibold sm:mt-auto"
          >
            {slide.price ? `Bleje · ${slide.price}` : "Shiko librin"}
          </span>
        </div>
        <div className="w-[96px] shrink-0 self-start sm:w-[150px] sm:self-center lg:w-[190px]">
          {slide.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={slide.coverUrl}
              alt=""
              draggable={false}
              loading={eager ? "eager" : "lazy"}
              decoding="async"
              className="aspect-[5/8] w-full rounded-[2px] object-contain object-bottom drop-shadow-[0_24px_40px_rgba(0,0,0,0.35)]"
            />
          ) : (
            <CoverPlaceholder
              title={slide.title}
              authorName={slide.author}
              className="aspect-[5/8] w-full rounded-[2px] shadow-[0_24px_40px_rgba(0,0,0,0.35)]"
            />
          )}
        </div>
      </div>
    </Link>
  );
}

function Arrow({ direction, onClick }: { direction: "back" | "forward"; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={direction === "back" ? "Slajdi i mëparshëm" : "Slajdi tjetër"}
      className={`focus-ring grid size-11 place-items-center rounded-full transition-colors ${
        direction === "back"
          ? "border border-border bg-surface text-foreground hover:border-foreground"
          : "bg-primary text-primary-foreground hover:bg-primary-hover"
      }`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={direction === "back" ? "M15 18l-6-6 6-6" : "M9 6l6 6-6 6"} />
      </svg>
    </button>
  );
}
