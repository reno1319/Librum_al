// REVIEW-EMAILS (idea 34 + X3, Renato 11-30 rq3 a / rq7 a): the one
// off switch per kind of review email. Each account has one random,
// unguessable token (public.email_preferences.off_token, made by the
// database); the footer link of both review emails carries it, so the
// page works without logging in. Nothing changes when the link opens
// (email apps open links on their own to scan them): only a button
// press does, and the same page can turn the emails back on.

export const REVIEW_EMAILS_PATH = "/email/vleresime";

export type ReviewEmailKind = "lexues" | "autor";

export function parseReviewEmailKind(value: unknown): ReviewEmailKind | null {
  return value === "lexues" || value === "autor" ? value : null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Only a well-formed token ever reaches the database.
export function parseOffToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const token = value.trim().toLowerCase();
  return UUID_PATTERN.test(token) ? token : null;
}

export function reviewEmailsOffUrl(origin: string, token: string, kind: ReviewEmailKind): string {
  return `${origin}${REVIEW_EMAILS_PATH}?t=${encodeURIComponent(token)}&p=${kind}`;
}

// The column of public.email_preferences each kind switches.
export function offColumn(kind: ReviewEmailKind): "reader_review_emails_off_at" | "author_review_emails_off_at" {
  return kind === "lexues" ? "reader_review_emails_off_at" : "author_review_emails_off_at";
}

export const REVIEW_EMAILS_TEXT = {
  title: "Email-et për vlerësime",
  question: {
    lexues: "Dëshironi të mos merrni më email që ju ftojnë të vlerësoni librat që lexoni?",
    autor: "Dëshironi të mos merrni më email kur lexuesit vlerësojnë librat tuaj?",
  },
  turnOff: "Po, mos m'i dërgoni më",
  doneLead: "U krye.",
  done: "Nuk do të merrni më email të tillë.",
  turnOn: "Ndryshova mendje, m'i dërgoni sërish",
  invalid: "Ky link nuk është i vlefshëm. Për ndihmë, na shkruani në support@librum.al.",
} as const;
