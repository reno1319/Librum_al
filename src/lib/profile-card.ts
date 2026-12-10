import { TIRANA_TIME_ZONE } from "@/lib/book-detail-dates";

// PROFILE (2026-12-10): the account page's profile card -- the letters in
// the avatar and "Anëtar që nga dhjetor 2026".

/**
 * One or two capital letters for the avatar: the first and last word's
 * first letters ("Lena Hoxha" -> "LH"), one for a single word, "?" for
 * nothing. Dots, dashes and underscores split words too, so an email's
 * "lena.hoxha" reads as a name.
 */
export function profileInitials(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/[\s._-]+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = [...words[0]][0];
  const last = words.length > 1 ? [...words[words.length - 1]][0] : "";
  return (first + last).toLocaleUpperCase("sq");
}

/** "dhjetor 2026": the month and year the account was made, in Tirana; null when unknown. */
export function profileMemberSince(createdAt: string | null | undefined): string | null {
  if (!createdAt) return null;
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("sq", { timeZone: TIRANA_TIME_ZONE, month: "long", year: "numeric" }).format(date);
}
