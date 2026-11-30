import { resolveSiteOrigin } from "@/lib/site-url";
import { whatsappShareHref } from "@/lib/contact";

// X4 (Renato 2026-11-30): a discount code shared as a link. The book
// page reads ?kodi=CODE and opens its code box with the code filled in;
// the code is still checked at Buy exactly as a typed one (buyBook and
// create_book_checkout_intent), so the link grants nothing by itself.

// Codes have no stored format rule, so the link keeps any text, but a
// value from the address is only ever shown inside an input or a line
// of text (React escapes it), capped, and stripped of control
// characters, the same upper-case form buyBook uses.
export const DISCOUNT_LINK_MAX_CHARS = 64;

export function parseDiscountLinkCode(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, "").trim().toUpperCase();
  if (!cleaned || cleaned.length > DISCOUNT_LINK_MAX_CHARS) return null;
  return cleaned;
}

/** The book page path with the code, e.g. /libra/<id>?kodi=VERA20. */
export function discountLinkPath(bookId: string, code: string): string {
  return `/libra/${bookId}?kodi=${encodeURIComponent(code)}`;
}

/**
 * The full link and its WhatsApp share address, or null when the site's
 * address can't be worked out (then no link is shown rather than a
 * broken one).
 */
export function discountLinkTargets(
  book: { id: string; title: string },
  code: string,
  origin: () => string = resolveSiteOrigin,
): { url: string; whatsapp: string } | null {
  let base: string;
  try {
    base = origin();
  } catch {
    return null;
  }
  const url = `${base}${discountLinkPath(book.id, code)}`;
  return { url, whatsapp: whatsappShareHref(discountShareMessage(book.title, code, url)) };
}

export function discountShareMessage(title: string, code: string, url: string): string {
  return `${title} në Librum, me kodin e zbritjes ${code}: ${url}`;
}

/** x4s1 a: a code link opened while the book is on sale. */
export function discountLinkSaleLine(code: string): string {
  return `Kodi ${code} nuk vlen gjatë ofertës.`;
}

/** x4s2 a: a signed-out visitor; sign-in brings them back with the code. */
export function discountLinkSignedOutLine(code: string): string {
  return `Kodi ${code} do të përdoret kur të blini.`;
}

/**
 * x4s3: the link buttons show only for a code that works right now:
 * switched on, not past its end, uses left, and on a live book.
 */
export function discountCodeShareable(
  code: { active: boolean; expires_at: string | null; max_uses: number | null },
  uses: number | null,
  bookStatus: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!code.active) return false;
  if (code.expires_at && new Date(code.expires_at).getTime() < now.getTime()) return false;
  if (code.max_uses && uses !== null && uses >= code.max_uses) return false;
  return bookStatus === "published";
}
