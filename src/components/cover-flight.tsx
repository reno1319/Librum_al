"use client";

import { useLayoutEffect, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Bone, BoneBook, BoneText, LoadingScreen } from "@/components/skeletons";
import { COVER_FLIGHT_NAME, bookIdOfPath, coverFlightOf } from "@/lib/cover-flight";

// COVER FLIGHT (2026-12-10): tap a cover and it flies into its place on
// the book page (src/lib/cover-flight.ts). The tapped picture takes the
// view-transition name for one transition; the book page's skeleton shows
// that same picture where the page's cover will be, under the same name,
// so the cover lands there at once and stays while the page loads; if the
// page itself is ready first, its own cover takes the name. Names are
// dropped after a second, so no later transition sees two of them. When
// the book page's own skeleton is not known yet (not prefetched), the
// site's general one shows the book page's while a cover is in flight.

type Flight = { id: string; src: string; named: boolean };

let flight: Flight | null = null;
const listeners = new Set<() => void>();

function setFlight(next: Flight | null) {
  flight = next;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const currentFlight = () => flight;
const noFlight = () => null;

function useFlight() {
  return useSyncExternalStore(subscribe, currentFlight, noFlight);
}

/** Takes the name off every cover that flew; the next transition starts clean. */
export function clearCoverFlight() {
  for (const cover of document.querySelectorAll<HTMLElement>("[data-cover-flying]")) {
    cover.style.removeProperty("view-transition-name");
    cover.removeAttribute("data-cover-flying");
  }
  if (flight?.named) setFlight({ ...flight, named: false });
}

/**
 * Names the cover inside a tapped book link and marks the page change a
 * zoom (data-nav-dir, after nav-direction.ts has recorded the push).
 * Returns the cleanup.
 */
export function watchCoverFlight(): () => void {
  let timer: number | undefined;
  function onClick(event: MouseEvent) {
    const link = (event.target as Element | null)?.closest?.("a[href]");
    const img = link?.querySelector("img") ?? null;
    const hit = coverFlightOf({
      button: event.button,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      href: link?.getAttribute("href") ?? null,
      img,
    });
    if (!hit || !img) {
      if (link && flight?.named) clearCoverFlight();
      return;
    }
    clearCoverFlight();
    img.style.setProperty("view-transition-name", COVER_FLIGHT_NAME);
    img.setAttribute("data-cover-flying", "");
    document.documentElement.setAttribute("data-nav-dir", "zoom");
    setFlight({ ...hit, named: true });
    window.clearTimeout(timer);
    timer = window.setTimeout(clearCoverFlight, 1000);
  }
  document.addEventListener("click", onClick, true);
  return () => {
    document.removeEventListener("click", onClick, true);
    window.clearTimeout(timer);
  };
}

/**
 * The book page skeleton's cover: the picture the reader just tapped, if
 * it was flying when this skeleton appeared (kept for as long as the
 * skeleton shows), or when this is that book; else a grey block. A 5:8
 * box either way, the page cover's own shape, so nothing moves when the
 * page arrives. It bears the flight's name only while the flight is on.
 */
export function CoverFlightHint({ className }: { className: string }) {
  const current = useFlight();
  const [landed] = useState(current?.named ? current : null);
  const id = bookIdOfPath(usePathname());
  const picture = landed ?? (current && current.id === id ? current : null);
  if (!picture) return <Bone className={`aspect-[5/8] ${className}`} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the cover just tapped, already loaded
    <img
      src={picture.src}
      alt=""
      decoding="sync"
      className={`aspect-[5/8] object-contain ${className}`}
      style={current?.named && current.id === picture.id ? { viewTransitionName: COVER_FLIGHT_NAME } : undefined}
    />
  );
}

/** On the book page: its cover takes the flight's name when this book's cover was tapped. */
export function CoverFlightLanding({ bookId }: { bookId: string }) {
  const current = useFlight();
  const landing = !!current?.named && current.id === bookId;
  useLayoutEffect(() => {
    if (!landing) return;
    const cover = document.querySelector<HTMLElement>("[data-cover-column] [data-book-cover]");
    if (!cover) return;
    cover.style.setProperty("view-transition-name", COVER_FLIGHT_NAME);
    return () => {
      cover.style.removeProperty("view-transition-name");
    };
  }, [landing]);
  return null;
}

/**
 * The book page's loading body, on the page's own grid (libra/[id]/page.tsx,
 * "Main Book Hero"): the cover column, the title beside it, the buy box,
 * then the description and a shelf. Its cover slot is CoverFlightHint.
 */
export function BookPageSkeleton() {
  // BOOK PAGE REDESIGN (12-23, Version A): the skeleton follows the new
  // page -- the cover on a cream card, a big title, the rounded buy box,
  // the section bar, then Rreth librit, Të ngjashëm, the author and the
  // reviews. Each block rises in a little after the one before (lb-rise).
  const rise = (ms: number) => ({ "--lb-delay": `${ms}ms` }) as CSSProperties;
  return (
    <>
      <Bone className="h-3.5 w-56 max-lg:hidden" />
      <div className="mt-4 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-4 md:mt-3.5 md:grid-cols-[13rem_minmax(0,1fr)] md:items-start md:gap-x-8 md:gap-y-6 lg:grid-cols-[17.875rem_minmax(0,1fr)_20rem] lg:gap-x-0">
        <div className="flex w-full flex-col max-md:col-start-1 max-md:row-start-1 md:row-span-2 md:rounded-[20px] md:bg-surface-hover md:p-7 lg:row-span-1 lg:p-9">
          <CoverFlightHint className="w-full rounded-[3px] max-h-[12rem] md:max-h-[20.8rem] lg:max-h-[28.6rem]" />
          <Bone className="mt-4 h-11 w-full rounded-full max-md:hidden" />
        </div>
        <div className="lb-rise flex flex-col justify-center gap-3 max-md:col-start-2 max-md:row-start-1 lg:pr-5 lg:pl-[3.125rem]" style={rise(60)}>
          <Bone className="h-3 w-40" />
          <Bone className="h-8 w-[90%] md:h-12" />
          <Bone className="h-8 w-[60%] md:h-12 max-md:hidden" />
          <Bone className="mt-1 h-4 w-1/2" />
          <Bone className="h-4 w-1/3" />
          <BoneText lines={5} className="mt-6 max-md:hidden" />
          <div className="mt-4 flex gap-3 max-md:hidden">
            {Array.from({ length: 4 }, (_, i) => (
              <Bone key={i} className="h-16 flex-1 rounded-[12px]" />
            ))}
          </div>
        </div>
        <div
          className="lb-rise col-span-2 flex flex-col gap-3 rounded-[20px] border border-border bg-surface p-6 shadow-[0_10px_30px_rgba(21,20,18,0.06)] md:col-span-1 md:col-start-2 lg:col-start-3"
          style={rise(120)}
        >
          <Bone className="h-3 w-16" />
          <Bone className="h-10 w-32" />
          <Bone className="mt-2 h-12 w-full rounded-full" />
          <Bone className="h-12 w-full rounded-full" />
          <BoneText lines={3} className="mt-3" />
          <Bone className="mt-2 h-20 w-full rounded-[20px]" />
        </div>
      </div>
      <BoneText lines={4} className="mt-10 md:hidden" />

      {/* The section bar. */}
      <div className="lb-rise mt-12 flex items-center gap-7 border-y border-border py-4" style={rise(180)}>
        {["w-12", "w-20", "w-20", "w-24", "w-20"].map((w, i) => (
          <Bone key={i} className={`h-3.5 ${w} ${i > 2 ? "max-sm:hidden" : ""}`} />
        ))}
        <div className="ml-auto flex items-center gap-3 max-md:hidden">
          <Bone className="h-11 w-8 rounded-[2px]" />
          <Bone className="h-3.5 w-28" />
        </div>
      </div>

      {/* Të ngjashëm: a heading, then a row of books. */}
      <div className="lb-rise mt-14" style={rise(240)}>
        <Bone className="h-8 w-56" />
        <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <BoneBook key={i} className={i >= 2 && i < 4 ? "hidden sm:block" : i >= 4 ? "hidden lg:block" : undefined} />
          ))}
        </div>
      </div>

      {/* Rreth autorit: avatar, name, a few lines. */}
      <div className="lb-rise mt-16 border-t border-border pt-10" style={rise(300)}>
        <Bone className="h-8 w-48" />
        <div className="mt-6 flex items-center gap-5">
          <Bone className="size-20 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-2.5">
            <Bone className="h-5 w-40" />
            <Bone className="h-3.5 w-28" />
          </div>
          <Bone className="h-11 w-36 rounded-full max-sm:hidden" />
        </div>
        <BoneText lines={3} className="mt-6 max-w-[42.5rem]" />
      </div>

      {/* Vlerësimet: the score with its bars, then reviews. */}
      <div className="lb-rise mt-16 border-t border-border pt-10" style={rise(360)}>
        <Bone className="h-8 w-40" />
        <div className="mt-6 grid gap-10 md:grid-cols-[16rem_minmax(0,1fr)]">
          <div className="flex flex-col gap-2.5">
            <Bone className="h-14 w-24" />
            <Bone className="h-4 w-28" />
            {[82, 40, 20, 10, 6].map((w, i) => (
              <div key={i} className="flex items-center gap-2.5">
                <Bone className="h-2.5 w-3" />
                <div className="h-1.5 flex-1 rounded-full bg-[#ebe5da]">
                  <Bone className="h-1.5 rounded-full" style={{ width: `${w}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-8">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="flex flex-col gap-2.5 border-b border-border pb-6">
                <div className="flex justify-between">
                  <Bone className="h-4 w-28" />
                  <Bone className="h-4 w-20" />
                </div>
                <BoneText lines={2} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

/** The book page's loading screen, as libra/[id]/loading.tsx shows it. */
export function BookPageLoading() {
  return (
    <LoadingScreen className="page-container pt-4 pb-16 sm:pt-5">
      <BookPageSkeleton />
    </LoadingScreen>
  );
}

/**
 * The site's general loading screen ((public)/loading.tsx), unless a
 * cover was in flight when it appeared: then the next screen is that
 * book's page, so its skeleton shows, with the cover landing in it --
 * for as long as this loading screen lasts.
 */
export function CoverFlightLoading({ children }: { children: ReactNode }) {
  const [flying] = useState(!!useFlight()?.named);
  return flying ? <BookPageLoading /> : <>{children}</>;
}
