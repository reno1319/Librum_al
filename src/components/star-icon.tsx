// lc2 a (Renato 12-02): a gold star with a dark-gold edge, so it stands
// out on white; an empty star is the edge only. A half star lays the
// filled star's left half over an empty one (no SVG ids, so any number
// of half stars on one page can't clash).
import type { StarFill } from "@/lib/libraria-store";

const STAR_PATH = "M12 2.6l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.4l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z";
export const STAR_GOLD = "#d99a00";
export const STAR_EDGE = "#9a6b00";

function StarSvg({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false" className="block shrink-0">
      <path d={STAR_PATH} fill={filled ? STAR_GOLD : "none"} stroke={STAR_EDGE} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

export function StarIcon({ fill }: { fill: StarFill }) {
  return (
    <span data-star={fill} aria-hidden="true" className="relative inline-block h-[1em] w-[1em] shrink-0 align-[-0.125em]">
      <StarSvg filled={fill === "full"} />
      {fill === "half" && (
        <span className="absolute inset-y-0 left-0 w-1/2 overflow-hidden">
          <StarSvg filled />
        </span>
      )}
    </span>
  );
}
