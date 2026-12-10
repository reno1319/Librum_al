import Link from "next/link";
import { fanDrawOrder, type FanCover } from "@/lib/home-picks-logic";

// HOME-PICKS-1 (Renato 2026-10-25, board "Home: cover fan, admin picks"):
// the three home-slot books on the hero, the middle one (slot 1) larger,
// the two side ones (slots 2 and 3) beside it. Same three covers on phone
// and desktop, scaled down on small screens. Each cover is one link to
// its book. A paid slot shows a small "Sponsored" tag on its cover (Law
// 50/2025: paid placement must be marked); the link's accessible name
// says it too. Covers are plain <img> like every other cover on the site
// (the project has no next/image remote host configured): the middle one
// fetched first.
//
// HOME 3.0 (2026-12-07, design A "Editorial"): no longer fanned. The
// three stand upright on one baseline, the middle column wider so its
// cover rises above the other two, each with its title and byline under
// an ink rule, like a publisher's catalogue.

type FanBook = { id: string; title: string; author: string | null; url: string };

export const SPONSORED_LABEL = "Sponsorizuar";

export function HomeCoverFan({ covers }: { covers: FanCover<FanBook>[] }) {
  const ordered = fanDrawOrder(covers);
  return (
    <ul
      aria-label="Libra të zgjedhur"
      className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)] items-end gap-3 sm:gap-5 lg:gap-6"
    >
      {ordered.map((cover) => {
        const middle = cover.slot === 1;
        return (
          <li key={cover.book.id} className={`lb-rise ${middle ? "[--lb-delay:420ms]" : "[--lb-delay:560ms]"}`}>
            <Link
              href={`/libra/${cover.book.id}`}
              aria-label={`Shikoni ${cover.book.title} në Librum${cover.sponsored ? ` (${SPONSORED_LABEL.toLowerCase()})` : ""}`}
              className="focus-ring group/cover flex flex-col gap-3.5 rounded-sm"
            >
              <span className="relative block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={cover.book.url}
                  alt=""
                  width={middle ? 240 : 184}
                  height={middle ? 384 : 294}
                  loading="eager"
                  fetchPriority={middle ? "high" : "auto"}
                  className="block aspect-[5/8] w-full object-contain object-bottom drop-shadow-[0_18px_16px_rgba(21,20,18,0.3)] transition-transform duration-200 ease-out group-hover/cover:-translate-y-1 motion-reduce:transition-none motion-reduce:group-hover/cover:translate-y-0"
                />
                {cover.sponsored && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2 left-2 bg-background px-1.5 py-0.5 text-[0.625rem] font-semibold tracking-[0.08em] text-foreground uppercase shadow-sm sm:text-[0.6875rem]"
                  >
                    {SPONSORED_LABEL}
                  </span>
                )}
              </span>
              <span className="flex flex-col gap-0.5 border-t border-foreground pt-2.5">
                <span lang="sq" className="line-clamp-2 font-display text-base leading-snug decoration-1 underline-offset-4 group-hover/cover:underline sm:text-lg">
                  {cover.book.title}
                </span>
                {cover.book.author && (
                  <span lang="sq" className="line-clamp-1 text-[0.8125rem] text-muted">
                    {cover.book.author}
                  </span>
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
