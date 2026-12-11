"use client";

import { useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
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
  return (
    <>
      <Bone className="h-3.5 w-56 max-lg:hidden" />
      <div className="mt-4 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-4 md:mt-3.5 md:grid-cols-[13rem_minmax(0,1fr)] md:items-start md:gap-x-8 md:gap-y-6 lg:grid-cols-[17.875rem_minmax(0,1fr)_19.625rem] lg:gap-x-0">
        <div className="flex w-full flex-col max-md:col-start-1 max-md:row-start-1 md:row-span-2 lg:row-span-1">
          <CoverFlightHint className="w-full rounded-[3px] max-h-[12rem] md:max-h-[20.8rem] lg:max-h-[28.6rem]" />
        </div>
        <div className="flex flex-col justify-center gap-3 max-md:col-start-2 max-md:row-start-1 lg:px-10">
          <Bone className="h-7 w-[85%] md:h-9" />
          <Bone className="h-4 w-1/2" />
          <BoneText lines={4} className="mt-6 max-md:hidden" />
        </div>
        <div className="col-span-2 flex flex-col gap-3 rounded-card border border-border bg-surface p-5 md:col-span-1 md:col-start-2 lg:col-start-3">
          <Bone className="h-8 w-28" />
          <Bone className="h-11 w-full" />
          <Bone className="h-11 w-full" />
        </div>
      </div>
      <BoneText lines={4} className="mt-10 md:hidden" />
      <Bone className="mt-14 h-7 w-56" />
      <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-4 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <BoneBook key={i} className={i >= 2 && i < 4 ? "hidden sm:block" : i >= 4 ? "hidden lg:block" : undefined} />
        ))}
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
