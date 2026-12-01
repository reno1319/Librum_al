// 37 SECURITY REPORT: where browsers send what the Report-Only policy
// (src/lib/security-headers.ts) would have blocked. It blocks nothing,
// stores nothing and calls nothing: each report becomes ONE short line
// in the Vercel logs, read at each release's error check.
//
// Cleaned before logging, so no visitor data lands in the logs:
// - the page keeps only its first address part (two for /admin,
//   /dashboard and /library), never ids, gift links or the query;
// - the blocked item keeps only a keyword (inline, eval, data, ...) or
//   the other site's origin, never its path or query;
// - no IP, browser, code sample or line number.
// Open while the site is locked (SITE_LOCK_OPEN_PATHS): browsers may
// send reports without cookies. Always answers 204, whatever it gets.
import { cleanCspReport, CSP_REPORT_MAX_BYTES } from "@/lib/csp-report";

const NO_CONTENT = () => new Response(null, { status: 204 });

// Reads at most CSP_REPORT_MAX_BYTES, even with no (or a false)
// content-length: past the cap the stream is cancelled and null comes
// back, so an endless body is never held in memory.
async function readCapped(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > CSP_REPORT_MAX_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(all);
}

export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (!Number.isFinite(declared) || declared > CSP_REPORT_MAX_BYTES) return NO_CONTENT();
  let text: string | null;
  try {
    text = await readCapped(request);
  } catch {
    return NO_CONTENT();
  }
  if (text === null) return NO_CONTENT();
  const line = cleanCspReport(text);
  if (line) console.warn(`[csp-report] ${JSON.stringify(line)}`);
  return NO_CONTENT();
}
