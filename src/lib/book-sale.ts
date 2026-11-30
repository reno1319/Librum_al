// P7 (Amazon book page item 1, "Ofertë"): a book's sale price. Pure
// rules shared by the book page, the cards, the cart, the editor and
// Admin. No server-only imports.
//
// Renato's answers (28 Nov 2026):
// - bp12 b: the author (book editor) and staff (Admin) set a sale.
// - bp13 a: no promo code while a sale is on.
// - bp15 a: below the normal price, at least 99 lek, at most 30 days;
//   the editor warns under 199 lek (the author's royalty is then 50%).
// - sp1 a: a reader who already opened the card payment pays the sale
//   price they saw (checkout's frozen quote; nothing new here).
// - sp2 a: a sale starts only if the normal price has not changed in the
//   30 days before its first day, and the normal price can't change
//   while a sale is set (planned or running).
// - sp3 a: for books already live, the price counts from the day it
//   went live.
// - sp4 a: a sale has a first and a last day, whole days in Tirana time.
// - sp5 a: one sale per book at a time; the author can end a staff sale
//   early but not change it. 1b (later the same day): staff change only
//   their own sale; an author's sale they can only end or cancel.
// - sp6 a: 30 days at the normal price between two sales.
// - sp7 a: a bundle keeps its own price.
// - sp8 a: the cart shows today's price, with a note on a line whose
//   sale ended after it was added.
// - sp9 a: only a published book (not a pre-order) can have a sale.
//
// The DATABASE is the authority for every rule (set_book_sale /
// staff_set_book_sale, and create_book_checkout_intent charges the sale
// price). This file only mirrors them, so the forms can explain a
// refusal before sending.

import { MINIMUM_PAID_CATALOG_PRICE_ALL, formatCatalogPriceLabel } from "@/lib/catalog-price";
import { STANDARD_ROYALTY_FROM_ALL } from "@/lib/royalty";

/** At most this many days from the first to the last day, both counted. */
export const SALE_MAX_DAYS = 30;
/** Days the normal price must stay unchanged before a sale's first day. */
export const SALE_PRICE_STEADY_DAYS = 30;
/** Days at the normal price between the end of one sale and the next. */
export const SALE_GAP_DAYS = 30;

/** The sale fields public_books carries (null unless a sale is on today). */
export type SaleFields = {
  price_all: number | null;
  sale_price_all?: number | null;
  sale_ends_on?: string | null;
  sale_last_ended_at?: string | null;
};

export type LiveSale = { salePriceAll: number; normalPriceAll: number; endsOn: string; percentOff: number };

/**
 * The sale shown today, or null. Trusts nothing: a sale price that is
 * not a whole-lek price of at least 99 and below the normal price is
 * treated as no sale (the database never stores one).
 */
export function liveSale(book: SaleFields): LiveSale | null {
  const sale = book.sale_price_all;
  const normal = book.price_all;
  const endsOn = book.sale_ends_on;
  if (typeof sale !== "number" || typeof normal !== "number" || typeof endsOn !== "string") return null;
  if (!Number.isInteger(sale) || sale < MINIMUM_PAID_CATALOG_PRICE_ALL || sale >= normal) return null;
  return { salePriceAll: sale, normalPriceAll: normal, endsOn, percentOff: salePercentOff(normal, sale) };
}

/** The price a reader pays today: the sale price while a sale is on. */
export function priceTodayAll(book: SaleFields): number | null {
  return liveSale(book)?.salePriceAll ?? book.price_all;
}

/** "−25%": whole percent, rounded down so it never claims more than it is. */
export function salePercentOff(normalAll: number, saleAll: number): number {
  return Math.floor(((normalAll - saleAll) * 100) / normalAll);
}

const SQ_MONTHS = ["janar", "shkurt", "mars", "prill", "maj", "qershor", "korrik", "gusht", "shtator", "tetor", "nëntor", "dhjetor"];

/** "5 dhjetor" from "2026-12-05" (a date-only string, no time zone). */
export function formatSaleDay(dateOnly: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOnly);
  if (!m) return dateOnly;
  return `${Number(m[3])} ${SQ_MONTHS[Number(m[2]) - 1]}`;
}

export const SALE_TAG_LABEL = "Ofertë";
export const SALE_NORMAL_PRICE_LABEL = "Çmimi i zakonshëm:";
export const saleEndsLine = (endsOn: string) => `Oferta mbaron më ${formatSaleDay(endsOn)}`;

/** The price label a card shows: today's price. */
export function priceTodayLabel(book: SaleFields): string {
  return formatCatalogPriceLabel(priceTodayAll(book));
}

/**
 * sp8 a: a cart line whose book's latest sale ended after the line was
 * added gets "Oferta mbaroi më …". Only when no sale is on now. The line
 * may have been added before that sale started (public_books doesn't
 * carry the ended sale's first day); the note is true either way (n3x a).
 */
export function cartSaleEndedNote(book: SaleFields, lineCreatedAt: string): string | null {
  if (liveSale(book)) return null;
  const ended = book.sale_last_ended_at;
  if (typeof ended !== "string") return null;
  const endedMs = Date.parse(ended);
  const addedMs = Date.parse(lineCreatedAt);
  if (Number.isNaN(endedMs) || Number.isNaN(addedMs) || endedMs <= addedMs) return null;
  return `Oferta mbaroi më ${formatSaleDay(tiranaDateOnly(endedMs - 1))}`;
}

/** "YYYY-MM-DD" of an instant in Tirana. */
export function tiranaDateOnly(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Tirane", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  return parts;
}

/** Whole days from a to b (date-only strings), b minus a. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Adds n days to a date-only string. */
export function addDays(dateOnly: string, n: number): string {
  const d = new Date(Date.parse(`${dateOnly}T00:00:00Z`) + n * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** bp15 a: the editor's warning under 199 lek. */
export const SALE_LOW_ROYALTY_WARNING = `Nën ${STANDARD_ROYALTY_FROM_ALL} lekë honorari juaj për çdo shitje gjatë ofertës është 50% dhe jo 70%.`;

export const SALE_PRICE_FIELD = "salePrice";
export const SALE_FIRST_DAY_FIELD = "saleFirstDay";
export const SALE_LAST_DAY_FIELD = "saleLastDay";

/** What set_book_sale / staff_set_book_sale / the end functions answer. */
export type SaleResult =
  | "ok"
  | "not_found"
  | "not_published"
  | "not_paid"
  | "price_invalid"
  | "price_not_below"
  | "first_day_past"
  | "last_day_past"
  | "last_before_first"
  | "too_long"
  | "too_soon"
  | "staff_sale"
  | "author_sale"
  | "no_sale"
  // The app's own answer: a day box left empty (never the database's).
  | "days_missing";

/** One Albanian sentence per refusal (the database's answer). */
export function saleResultMessage(result: SaleResult, earliestFirstDay: string | null): string {
  switch (result) {
    case "ok":
      return "Oferta u ruajt.";
    case "price_invalid":
      return "Shkruani çmimin e ofertës në lekë, të paktën 99 lekë.";
    case "price_not_below":
      return "Çmimi i ofertës duhet të jetë më i ulët se çmimi i zakonshëm.";
    case "first_day_past":
      return "Dita e parë nuk mund të jetë para sot.";
    case "last_day_past":
      return "Dita e fundit nuk mund të jetë para sot.";
    case "last_before_first":
      return "Dita e fundit duhet të jetë e njëjta ose pas ditës së parë.";
    case "too_long":
      return `Një ofertë zgjat deri në ${SALE_MAX_DAYS} ditë.`;
    case "too_soon":
      return earliestFirstDay
        ? `Oferta mund të nisë më së shpejti më ${formatSaleDay(earliestFirstDay)}.`
        : "Oferta nuk mund të nisë ende.";
    case "staff_sale":
      return "Këtë ofertë e vendosi Librum. Mund ta mbyllni, por jo ta ndryshoni.";
    case "author_sale":
      return "Këtë ofertë e vendosi autori. Librum mund ta mbyllë, por jo ta ndryshojë.";
    case "not_published":
    case "not_paid":
      return "Oferta vendoset vetëm për një libër me pagesë që është në Librari.";
    case "no_sale":
      return "Ky libër nuk ka ofertë.";
    case "days_missing":
      return "Zgjidhni ditën e parë dhe ditën e fundit.";
    default:
      return "Diçka shkoi keq. Provoni përsëri.";
  }
}

/** A book's sale as its editor (author) or Admin reads it. */
export type SaleState = {
  normalPriceAll: number;
  /** The earliest first day a NEW sale may have (sp2 a, sp6 a), Tirana. */
  earliestFirstDay: string;
  sale: {
    salePriceAll: number;
    firstDay: string;
    lastDay: string;
    setBy: "author" | "staff";
    status: "planned" | "on";
  } | null;
};

/** "1–5 dhjetor" / "28 nëntor – 5 dhjetor". */
export function formatSaleDays(firstDay: string, lastDay: string): string {
  const a = formatSaleDay(firstDay);
  const b = formatSaleDay(lastDay);
  if (firstDay === lastDay) return b;
  const [ad, am] = a.split(" ");
  const [, bm] = b.split(" ");
  return am === bm ? `${ad}–${b}` : `${a} – ${b}`;
}

/** sp2 a: the database refused a normal-price change (LB541). */
export const SALE_PRICE_LOCKED_SQLSTATE = "LB541";
export const SALE_PRICE_LOCKED_MESSAGE = "Çmimi i zakonshëm nuk ndryshon sa kohë ka ofertë. Mbyllni ofertën për ta ndryshuar.";

/** sp2 a: under the editor's price box while a sale is set. */
export const saleLockedPriceLine = (lastDay: string) =>
  `Çmimi i zakonshëm nuk ndryshon sa kohë ka ofertë (deri më ${formatSaleDay(lastDay)}). Mbyllni ofertën për ta ndryshuar.`;

const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Admin (English): "1–5 Dec" / "28 Nov – 5 Dec". */
export function formatSaleDaysEn(firstDay: string, lastDay: string): string {
  const f = (d: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
    return m ? { d: Number(m[3]), m: EN_MONTHS[Number(m[2]) - 1] } : { d: 0, m: d };
  };
  const a = f(firstDay);
  const b = f(lastDay);
  if (firstDay === lastDay) return `${b.d} ${b.m}`;
  return a.m === b.m ? `${a.d}–${b.d} ${b.m}` : `${a.d} ${a.m} – ${b.d} ${b.m}`;
}

/** Admin (English) version of saleResultMessage. */
export function saleResultMessageEn(result: SaleResult, earliestFirstDay: string | null): string {
  switch (result) {
    case "ok":
      return "Sale saved.";
    case "price_invalid":
      return "Type the sale price in lek, at least 99 lek.";
    case "price_not_below":
      return "The sale price must be below the normal price.";
    case "first_day_past":
      return "The first day can't be before today.";
    case "last_day_past":
      return "The last day can't be before today.";
    case "last_before_first":
      return "The last day must be the first day or later.";
    case "too_long":
      return `A sale lasts at most ${SALE_MAX_DAYS} days.`;
    case "too_soon":
      return earliestFirstDay ? `The earliest first day is ${formatSaleDaysEn(earliestFirstDay, earliestFirstDay)}.` : "This book can't have a sale yet.";
    case "not_published":
    case "not_paid":
      return "Only a live paid book can have a sale.";
    case "author_sale":
      return "This is the author's sale. Staff can end it, not change it.";
    case "no_sale":
      return "This book has no sale.";
    case "days_missing":
      return "Choose the first and the last day.";
    default:
      return "Something went wrong. Please try again.";
  }
}
