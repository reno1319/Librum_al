import { StarIcon } from "@/components/star-icon";

export function StarRating({ rating }: { rating: number }) {
  const rounded = Math.max(0, Math.min(5, Math.round(rating)));

  return (
    // FIX1 (X4): role="img" so the label is announced; one decimal, the
    // same figure the text beside it shows.
    <span role="img" aria-label={`${String(Number(rating.toFixed(1))).replace(".", ",")} nga 5 yje`}>
      {/* lc2 a (Renato 12-02): the same gold stars with a dark-gold edge as
          the Libraria cards' Stars; empty stars are the edge only. */}
      <span className="inline-flex gap-[0.1em] align-middle">
        {[0, 1, 2, 3, 4].map((i) => (
          <StarIcon key={i} fill={i < rounded ? "full" : "empty"} />
        ))}
      </span>
    </span>
  );
}
