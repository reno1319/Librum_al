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
 * The book page's loading body, on the page's own hero grid
 * (libra/[id]/page.tsx, BOOK PAGE 2026-12-11): the breadcrumb line, the
 * cover column, the title, the buy card and the facts -- the same columns
 * and the same space above them, so a flying cover lands where the page's
 * own cover will be. Its cover slot is CoverFlightHint.
 */
export function BookPageSkeleton() {
  return (
    <>
      <div className="page-container pt-4 sm:pt-5">
        <div className="-my-2 flex h-11 items-center max-lg:hidden">
          <Bone className="h-3.5 w-56" />
        </div>
      </div>
      <div className="page-container grid grid-cols-1 gap-y-7 pt-6 pb-10 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-x-10 md:gap-y-8 md:pt-10 md:pb-14 lg:grid-cols-[19rem_minmax(0,1fr)_21rem] lg:grid-rows-[auto_auto_1fr] lg:gap-x-14 lg:pt-14 lg:pb-16">
        <div className="mx-auto flex w-[min(15rem,62vw)] flex-col md:row-span-2 md:mx-0 md:w-full lg:row-span-3">
          <CoverFlightHint className="w-full rounded-[4px] max-h-[24rem] md:max-h-[24rem] lg:max-h-[30.4rem]" />
        </div>
        <div className="flex flex-col items-center gap-3 md:col-start-2 md:row-start-1 md:items-start">
          <Bone className="h-9 w-[80%] md:h-12" />
          <Bone className="h-4 w-1/2" />
        </div>
        <div className="flex flex-col gap-3 rounded-card border border-border bg-surface p-5 md:col-start-2 md:row-start-2 md:p-6 lg:col-start-3 lg:row-span-3 lg:row-start-1 lg:self-start">
          <Bone className="h-9 w-32" />
          <Bone className="h-12 w-full" />
          <Bone className="h-12 w-full" />
        </div>
        <div className="flex gap-3 rounded-card border border-border bg-surface p-4 md:col-span-2 md:row-start-3 lg:col-span-1 lg:col-start-2 lg:row-start-2">
          <Bone className="h-16 flex-1" />
          <Bone className="h-16 flex-1" />
          <Bone className="h-16 flex-1" />
        </div>
        <BoneText lines={4} className="md:col-span-2 md:row-start-4 lg:col-span-1 lg:col-start-2 lg:row-start-3" />
      </div>
      <div className="page-container">
        <Bone className="mt-6 h-8 w-64" />
        <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <BoneBook key={i} className={i >= 2 && i < 4 ? "hidden sm:block" : i >= 4 ? "hidden lg:block" : undefined} />
          ))}
        </div>
      </div>
    </>
  );
}

/** The book page's loading screen, as libra/[id]/loading.tsx shows it. */
export function BookPageLoading() {
  return (
    <LoadingScreen className="pb-16">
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
