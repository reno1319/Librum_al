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
              <Slide slide={slide} eager={i === 0} />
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

function Slide({ slide, eager }: { slide: BannerSlide; eager: boolean }) {
  return (
    <Link
      href={slide.href}
      draggable={false}
      className="focus-ring group relative flex h-[420px] items-end overflow-hidden rounded-[20px] bg-primary sm:h-[360px] sm:items-center lg:h-[400px]"
    >
      <picture>
        {slide.phonePictureUrl && <source media="(max-width: 639px)" srcSet={slide.phonePictureUrl} />}
        <img
          src={slide.pictureUrl}
          alt=""
          draggable={false}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          className="absolute inset-0 size-full object-cover object-center"
        />
      </picture>
      {/* Keeps the words readable on any picture: dark from the bottom on
          phones, from the left from sm up. */}
      <span
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent sm:bg-gradient-to-r sm:from-black/75 sm:via-black/40"
      />
      <div className="relative flex w-full flex-col-reverse items-start justify-between gap-5 p-6 sm:flex-row sm:items-center sm:gap-8 sm:px-12 sm:py-10">
        <div className="w-[90px] shrink-0 sm:order-2 sm:w-[150px] lg:w-[190px]">
          {slide.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={slide.coverUrl}
              alt=""
              draggable={false}
              loading={eager ? "eager" : "lazy"}
              decoding="async"
              className="aspect-[5/8] w-full rounded-[2px] object-contain object-bottom drop-shadow-[0_6px_10px_rgba(0,0,0,0.45)]"
            />
          ) : (
            <CoverPlaceholder
              title={slide.title}
              authorName={slide.author}
              className="aspect-[5/8] w-full rounded-[2px] shadow-[0_6px_10px_rgba(0,0,0,0.45)]"
            />
          )}
        </div>
        <div lang="sq" className="min-w-0 max-w-xl text-white">
          {slide.tag && (
            <span className="inline-block text-xs font-semibold tracking-[0.14em] text-white/80 uppercase">
              {slide.tag}
            </span>
          )}
          <p className="mt-3 line-clamp-2 font-serif text-[2rem] leading-[1.02] tracking-[-0.02em] sm:text-[2.75rem] lg:text-[3rem]">{slide.title}</p>
          {slide.author && <p className="mt-1 text-sm text-white/85">nga {slide.author}</p>}
          <p className="mt-3 line-clamp-2 text-sm text-white/90 sm:text-lg">{slide.description}</p>
          <span className="mt-5 inline-flex min-h-11 items-center rounded-full bg-white px-6 text-sm font-semibold text-primary group-hover:bg-accent group-hover:text-accent-foreground">
            Shiko librin
          </span>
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
