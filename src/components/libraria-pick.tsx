import Link from "next/link";
import { CardPrice } from "@/components/sale-price";
import { CoverPlaceholder } from "@/components/cover-placeholder";
import { CardButton, Stars } from "@/components/store-book-card";
import { authorPagePath } from "@/lib/pen-names";
import { resolveOriginalAuthor } from "@/lib/book-byline";
import type { RatingSummary, StoreCardAction } from "@/lib/libraria-store";
import type { QuoteFrom } from "@/lib/libraria-picks";
import type { Book } from "@/lib/types";

// LR1 patch 4 (sketch r4, lb2 a, lb6 a, lb8 a): the "Çfarë po lexojmë"
// box. Three parts on a computer: the cover on yellow; the badge, title,
// "nga <author> (Autor)", stars, the staff note, the price and the
// card's own button; the quote on green with who said it. On a phone
// the three parts stack. Used on Libraria (the newest pick) and on the
// "Më shumë" page (every pick, lr4-2 a). An 18+ book may be the pick,
// and the box shows no 18+ tag (lr4-5 b, as the banner, lr3-10).
export type PickBoxData = {
  book: Pick<Book, "id" | "title" | "price_all" | "sale_price_all" | "sale_ends_on" | "pen_name_id" | "original_author">;
  coverUrl: string | null;
  authorName: string | null;
  rating: RatingSummary | null;
  action: StoreCardAction;
  badge: string | null;
  note: string;
  quote: string;
  quoteFrom: QuoteFrom;
};

export function LibrariaPickBox({ pick, headingLevel = 3 }: { pick: PickBoxData; headingLevel?: 2 | 3 }) {
  const { book, coverUrl, authorName } = pick;
  const href = `/libra/${book.id}`;
  const Title = headingLevel === 2 ? "h2" : "h3";
  return (
    <article className="grid overflow-hidden rounded-[3px] border border-border bg-background lg:grid-cols-[26%_1fr_30%]">
      <div className="flex items-center justify-center bg-accent-tint px-6 py-7 lg:py-11">
        <Link href={href} tabIndex={-1} aria-hidden="true" className="block w-[8.75rem] lg:w-[11.875rem]">
          {coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={coverUrl}
              alt=""
              loading="lazy"
              decoding="async"
              className="aspect-[5/8] w-full rounded-[2px] object-contain object-bottom drop-shadow-[0_10px_24px_rgba(0,0,0,0.3)]"
            />
          ) : (
            <CoverPlaceholder
              title={book.title}
              authorName={authorName}
              className="aspect-[5/8] w-full rounded-[2px] shadow-[0_10px_24px_rgba(0,0,0,0.3)]"
            />
          )}
        </Link>
      </div>

      <div className="flex flex-col gap-3 px-5 py-6 sm:px-8 lg:py-11">
        {pick.badge && (
          <span className="w-fit rounded-[3px] bg-primary px-2.5 py-1 text-[0.8125rem] font-semibold text-primary-foreground">
            {pick.badge}
          </span>
        )}
        <Title className="font-serif text-[1.75rem] leading-tight font-normal text-foreground sm:text-[2.25rem]">
          <Link href={href} className="focus-ring rounded-sm hover:underline">
            {book.title}
          </Link>
        </Title>
        {authorName && (
          <p className="text-base text-muted">
            nga{" "}
            {book.pen_name_id && !resolveOriginalAuthor(book) ? (
              <Link
                href={authorPagePath(book.pen_name_id)}
                className="focus-ring rounded-sm underline underline-offset-2 hover:decoration-2"
              >
                {authorName}
              </Link>
            ) : (
              authorName
            )}{" "}
            (Autor)
          </p>
        )}
        {pick.rating && <Stars rating={pick.rating} />}
        <p className="text-[1rem] leading-relaxed text-foreground">{pick.note}</p>
        <div className="mt-1 flex flex-wrap items-center gap-4">
          <span className={`text-2xl font-bold ${book.price_all === 0 ? "text-[#2f6b4f]" : "text-foreground"}`}>
            <CardPrice book={book} />
          </span>
          <CardButton bookId={book.id} title={book.title} action={pick.action} />
        </div>
      </div>

      <figure className="flex flex-col justify-center bg-[#151412] px-6 py-7 text-[#faf8f3] sm:px-10 lg:py-11">
        <span aria-hidden="true" className="font-serif text-[3.5rem] leading-none text-[#e0563d]">
          “
        </span>
        <blockquote className="mt-1 font-serif text-[1.25rem] leading-snug italic sm:text-[1.5rem]">
          {pick.quote}
        </blockquote>
        <figcaption className="mt-5 flex flex-col gap-1">
          <span aria-hidden="true" className="block h-0.5 w-10 bg-[#e0563d]" />
          <span className="mt-3 font-semibold">{authorName}</span>
          <span className="text-sm text-[#d8d2c6]">
            {pick.quoteFrom === "book" ? (
              <>
                nga <i>{book.title}</i>
              </>
            ) : (
              "autori i librit"
            )}
          </span>
        </figcaption>
      </figure>
    </article>
  );
}

// LIBRARIA REDESIGN (12-22, "Version B"): the same pick as a narrow cream
// card, for the column beside "Libra që i gjeni vetëm në Librum": the
// quote on top, then the cover with the title, author, stars, note,
// price and the card's own button.
export function LibrariaPickCard({ pick }: { pick: PickBoxData }) {
  const { book, coverUrl, authorName } = pick;
  const href = `/libra/${book.id}`;
  return (
    <article className="flex h-full flex-col gap-6">
      <figure>
        <blockquote className="font-serif text-[1.5rem] leading-snug text-foreground italic sm:text-[1.625rem]">
          “{pick.quote}”
        </blockquote>
        <figcaption className="mt-2 text-sm text-muted">
          — {pick.quoteFrom === "book" ? (
            <>
              nga <i>{book.title}</i>
            </>
          ) : (
            "autori i librit"
          )}
        </figcaption>
      </figure>
      <p className="text-[0.9375rem] leading-relaxed text-foreground">{pick.note}</p>
      <div className="mt-auto flex items-start gap-4">
        <Link href={href} tabIndex={-1} aria-hidden="true" className="block w-20 shrink-0">
          {coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={coverUrl}
              alt=""
              loading="lazy"
              decoding="async"
              className="aspect-[5/8] w-full rounded-[2px] object-contain object-bottom drop-shadow-[0_8px_18px_rgba(0,0,0,0.25)]"
            />
          ) : (
            <CoverPlaceholder
              title={book.title}
              authorName={authorName}
              className="aspect-[5/8] w-full rounded-[2px] shadow-[0_8px_18px_rgba(0,0,0,0.25)]"
            />
          )}
        </Link>
        <div className="flex min-w-0 flex-col gap-1">
          {pick.badge && (
            <span className="w-fit rounded-[3px] bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
              {pick.badge}
            </span>
          )}
          <h3 className="font-serif text-[1.25rem] leading-tight font-normal text-foreground">
            <Link href={href} className="focus-ring rounded-sm hover:underline">
              {book.title}
            </Link>
          </h3>
          {authorName && (
            <p className="text-[0.8125rem] text-muted">
              nga{" "}
              {book.pen_name_id && !resolveOriginalAuthor(book) ? (
                <Link
                  href={authorPagePath(book.pen_name_id)}
                  className="focus-ring rounded-sm underline underline-offset-2 hover:decoration-2"
                >
                  {authorName}
                </Link>
              ) : (
                authorName
              )}{" "}
              (Autor)
            </p>
          )}
          {pick.rating && <Stars rating={pick.rating} />}
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <span className={`font-bold ${book.price_all === 0 ? "text-[#2f6b4f]" : "text-foreground"}`}>
              <CardPrice book={book} />
            </span>
            <CardButton bookId={book.id} title={book.title} action={pick.action} />
          </div>
        </div>
      </div>
    </article>
  );
}
