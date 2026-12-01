// 37 SECURITY REPORT: turns one browser CSP report (report-uri format,
// `{"csp-report": {...}}`) into a short, cleaned line for the logs.
// Pure, so it is unit-tested without a server. Anything unexpected
// gives null (nothing is logged).

export const CSP_REPORT_MAX_BYTES = 16 * 1024;

export type CleanCspReport = { directive: string; blocked: string; page: string };

const KEYWORDS = new Set(["inline", "eval", "data", "blob", "self", "wasm-eval", "trusted-types-policy", "trusted-types-sink"]);
const TWO_PART_PAGES = new Set(["admin", "dashboard", "library"]);
const WORD = /^[a-z][a-z-]{0,29}$/;

function cleanPage(value: unknown): string {
  if (typeof value !== "string") return "?";
  let path: string;
  try {
    path = new URL(value).pathname;
  } catch {
    return "?";
  }
  const parts = path.split("/").filter(Boolean);
  if (parts.length === 0) return "/";
  const first = parts[0]!;
  if (!WORD.test(first)) return "/…";
  const second = parts[1];
  const kept = TWO_PART_PAGES.has(first) && second && WORD.test(second) ? [first, second] : [first];
  return `/${kept.join("/")}${parts.length > kept.length ? "/…" : ""}`;
}

function cleanBlocked(value: unknown): string {
  if (typeof value !== "string" || value === "") return "?";
  if (KEYWORDS.has(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "wss:" || url.protocol === "ws:") {
      return url.origin;
    }
    return url.protocol.replace(/:$/, "");
  } catch {
    return "?";
  }
}

function cleanDirective(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().split(/\s+/)[0] ?? "";
  return /^[a-z-]{1,40}$/.test(name) ? name : null;
}

export function cleanCspReport(body: string): CleanCspReport | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const report = (parsed as Record<string, unknown>)["csp-report"];
  if (!report || typeof report !== "object") return null;
  const r = report as Record<string, unknown>;
  const directive = cleanDirective(r["effective-directive"]) ?? cleanDirective(r["violated-directive"]);
  if (!directive) return null;
  return { directive, blocked: cleanBlocked(r["blocked-uri"]), page: cleanPage(r["document-uri"]) };
}
