import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { SALE_FIRST_DAY_FIELD, SALE_LAST_DAY_FIELD, SALE_PRICE_FIELD, saleResultMessage, saleResultMessageEn, tiranaDateOnly, type SaleResult, type SaleState } from "@/lib/book-sale";

// P7: reading and answering a book's sale, for the editor (author) and
// Admin (staff). Both read through SECURITY DEFINER functions that check
// who is asking (book_sale_state / staff_book_sale_state); a read error
// shows no sale box at all (fail closed), never an empty one that could
// look like "no sale".

type Db = Awaited<ReturnType<typeof createClient>>;

type StateRow = {
  normal_price_all: number;
  earliest_first_day: string;
  sale_price_all: number | null;
  first_day: string | null;
  last_day: string | null;
  set_by: "author" | "staff" | null;
  status: "planned" | "on" | null;
};

/** null = no box (not a published paid book, or the read failed). */
export async function readSaleState(db: Db, fn: "book_sale_state" | "staff_book_sale_state" | "librum_book_sale_state", bookId: string): Promise<SaleState | null> {
  const { data, error } = await db.rpc(fn, { p_book_id: bookId });
  if (error) {
    console.error("readSaleState failed", { fn, code: error.code ?? null });
    return null;
  }
  const row = (data as StateRow[] | null)?.[0];
  if (!row || typeof row.normal_price_all !== "number" || typeof row.earliest_first_day !== "string") return null;
  const hasSale =
    typeof row.sale_price_all === "number" &&
    typeof row.first_day === "string" &&
    typeof row.last_day === "string" &&
    (row.set_by === "author" || row.set_by === "staff") &&
    (row.status === "planned" || row.status === "on");
  return {
    normalPriceAll: row.normal_price_all,
    earliestFirstDay: row.earliest_first_day,
    sale: hasSale
      ? {
          salePriceAll: row.sale_price_all as number,
          firstDay: row.first_day as string,
          lastDay: row.last_day as string,
          setBy: row.set_by as "author" | "staff",
          status: row.status as "planned" | "on",
        }
      : null,
  };
}

const RESULTS: readonly SaleResult[] = [
  "ok", "not_found", "not_published", "not_paid", "price_invalid", "price_not_below", "first_day_past",
  "last_day_past", "last_before_first", "too_long", "too_soon", "staff_sale", "author_sale", "no_sale",
  "days_missing",
];

export function parseSaleResult(raw: unknown): SaleResult | null {
  return typeof raw === "string" && (RESULTS as readonly string[]).includes(raw) ? (raw as SaleResult) : null;
}

/** The message the box shows for ?oferta=<result> (anything else: none). */
export function saleMessageFromAddress(
  raw: unknown,
  state: SaleState | null,
  lang: "sq" | "en" = "sq",
): { kind: "ok" | "error"; text: string } | null {
  if (raw === "mbyll") return { kind: "ok", text: lang === "en" ? "Sale ended." : "Oferta u mbyll." };
  if (raw === "error") return { kind: "error", text: lang === "en" ? "Something went wrong. Please try again." : "Diçka shkoi keq. Provoni përsëri." };
  const result = parseSaleResult(raw);
  if (!result) return null;
  const text = (lang === "en" ? saleResultMessageEn : saleResultMessage)(result, state?.earliestFirstDay ?? null);
  return { kind: result === "ok" ? "ok" : "error", text };
}

export function todayInTirana(): string {
  return tiranaDateOnly(Date.now());
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The form's three fields, or which one is not even shaped right. */
export function readSaleForm(
  formData: FormData,
): { priceAll: number; firstDay: string; lastDay: string } | "price_invalid" | "days_missing" {
  const price = String(formData.get(SALE_PRICE_FIELD) ?? "").trim();
  const firstDay = String(formData.get(SALE_FIRST_DAY_FIELD) ?? "").trim();
  const lastDay = String(formData.get(SALE_LAST_DAY_FIELD) ?? "").trim();
  if (!/^\d{1,6}$/.test(price)) return "price_invalid";
  if (!DAY.test(firstDay) || !DAY.test(lastDay)) return "days_missing";
  return { priceAll: Number(price), firstDay, lastDay };
}
