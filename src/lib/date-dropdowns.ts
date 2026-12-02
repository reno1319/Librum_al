// dt1 b (small notes 2026-12-02, Patch C): a date as three dropdowns
// (day, month, year) instead of the browser's own date box, which shows
// the browser's language (mm/dd/yyyy in an English Chrome) whatever the
// page says. The form still sends one ISO "YYYY-MM-DD" value, so the
// server contract is unchanged. These are the pure rules; the dropdowns
// are AlbanianDateSelect.

export type DateDropdownLang = "sq" | "en";

const MONTHS = {
  sq: ["janar", "shkurt", "mars", "prill", "maj", "qershor", "korrik", "gusht", "shtator", "tetor", "nëntor", "dhjetor"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
} as const;

// The month with its article, as the sentence needs it ("shkurti ka 28 ditë").
const SQ_MONTHS_DEFINITE = [
  "janari", "shkurti", "marsi", "prilli", "maji", "qershori", "korriku", "gushti", "shtatori", "tetori", "nëntori", "dhjetori",
] as const;

export const DATE_DROPDOWN_COPY = {
  sq: { day: "Dita", month: "Muaji", year: "Viti", pick: "Zgjidhni ditën, muajin dhe vitin." },
  en: { day: "Day", month: "Month", year: "Year", pick: "Choose the day, month and year." },
} as const;

export function monthNames(lang: DateDropdownLang): readonly string[] {
  return MONTHS[lang];
}

/** "2026-12-05" -> { d: "5", m: "12", y: "2026" }; anything else -> empty parts. */
export function splitIsoDate(iso: string | undefined): { d: string; m: string; y: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  if (!match) return { d: "", m: "", y: "" };
  return { d: String(Number(match[3])), m: String(Number(match[2])), y: match[1] };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function formatDay(iso: string, lang: DateDropdownLang): string {
  const { d, m, y } = splitIsoDate(iso);
  return lang === "sq" ? `${d} ${MONTHS.sq[Number(m) - 1]} ${y}` : `${d} ${MONTHS.en[Number(m) - 1]} ${y}`;
}

/**
 * The years to offer: from the earliest allowed year to the latest
 * (one year past the earliest when there is no latest), plus the chosen
 * year if it falls outside, so a saved or chosen date always shows.
 */
export function yearOptions(min: string, max: string | undefined, chosenYear: string): string[] {
  const start = Number(min.slice(0, 4));
  const end = max ? Number(max.slice(0, 4)) : start + 1;
  const years = new Set<number>();
  for (let y = start; y <= Math.max(start, end); y++) years.add(y);
  if (/^\d{4}$/.test(chosenYear)) years.add(Number(chosenYear));
  return [...years].sort((a, b) => a - b).map(String);
}

export type DateDropdownResult =
  /** All three empty. */
  | { kind: "empty"; iso: "" }
  /** One or two chosen. */
  | { kind: "partial"; iso: "" }
  /** e.g. 31 February: no such day. */
  | { kind: "impossible"; iso: ""; message: string }
  /** A real day, but before min or after max. */
  | { kind: "outside"; iso: string; message: string }
  | { kind: "ok"; iso: string };

/**
 * What the three dropdowns add up to. An impossible day never reaches the
 * form (its value stays empty); a real day outside the window does, as
 * the browser's date box sent it too, and the form keeps its own
 * window rules (the browser stops the send with `message`).
 */
export function readDateDropdowns(
  parts: { d: string; m: string; y: string },
  window: { min: string; max?: string },
  lang: DateDropdownLang,
): DateDropdownResult {
  const { d, m, y } = parts;
  if (!d && !m && !y) return { kind: "empty", iso: "" };
  if (!d || !m || !y) return { kind: "partial", iso: "" };
  const day = Number(d);
  const month = Number(m);
  const year = Number(y);
  const last = daysInMonth(year, month);
  if (day > last) {
    const message =
      lang === "sq"
        ? `Kjo datë nuk ekziston: ${SQ_MONTHS_DEFINITE[month - 1]}${month === 2 ? ` i vitit ${year}` : ""} ka vetëm ${last} ditë.`
        : `This date does not exist: ${MONTHS.en[month - 1]}${month === 2 ? ` ${year}` : ""} has only ${last} days.`;
    return { kind: "impossible", iso: "", message };
  }
  const iso = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  if (iso < window.min || (window.max !== undefined && iso > window.max)) {
    const from = formatDay(window.min, lang);
    const message =
      window.max === undefined
        ? lang === "sq"
          ? `Zgjidhni një datë nga ${from} e tutje.`
          : `Choose a date from ${from} on.`
        : lang === "sq"
          ? `Zgjidhni një datë nga ${from} deri më ${formatDay(window.max, lang)}.`
          : `Choose a date from ${from} to ${formatDay(window.max, lang)}.`;
    return { kind: "outside", iso, message };
  }
  return { kind: "ok", iso };
}
