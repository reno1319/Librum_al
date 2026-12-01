import { describe, expect, it } from "vitest";
import { cleanCspReport, CSP_REPORT_MAX_BYTES } from "./csp-report";

function report(fields: Record<string, unknown>): string {
  return JSON.stringify({ "csp-report": fields });
}

describe("37 cleanCspReport", () => {
  it("keeps the directive, the other site's origin and the page's first part only", () => {
    expect(
      cleanCspReport(
        report({
          "document-uri": "https://librum.al/libra/1131-abc?kodi=VERA20#x",
          "effective-directive": "img-src",
          "violated-directive": "img-src 'self'",
          "blocked-uri": "https://evil.example/pixel.gif?u=reader@example.com",
          "source-file": "https://librum.al/_next/static/x.js",
          "line-number": 12,
          "script-sample": "secret",
        }),
      ),
    ).toEqual({ directive: "img-src", blocked: "https://evil.example", page: "/libra/…" });
  });

  it("never logs a gift link, an id or a query", () => {
    const line = JSON.stringify(
      cleanCspReport(
        report({
          "document-uri": "https://librum.al/dhurata/AbC123tokenXYZ?next=/x",
          "effective-directive": "script-src-elem",
          "blocked-uri": "inline",
        }),
      ),
    );
    expect(line).toBe('{"directive":"script-src-elem","blocked":"inline","page":"/dhurata/…"}');
    expect(line).not.toContain("AbC123");
    expect(line).not.toContain("next");
  });

  it.each([
    ["https://librum.al/dashboard/books/1234", "/dashboard/books/…"],
    ["https://librum.al/admin/blog", "/admin/blog"],
    ["https://librum.al/library/dhurata/77", "/library/dhurata/…"],
    ["https://librum.al/", "/"],
    ["https://librum.al/A1B2", "/…"],
    ["https://librum.al/dashboard/X9", "/dashboard/…"],
    ["not a url", "?"],
  ])("page %s is logged as %s", (uri, page) => {
    expect(cleanCspReport(report({ "document-uri": uri, "violated-directive": "connect-src", "blocked-uri": "eval" }))?.page).toBe(page);
  });

  it("falls back to violated-directive's first word", () => {
    expect(cleanCspReport(report({ "violated-directive": "frame-src 'self'", "blocked-uri": "data" }))?.directive).toBe(
      "frame-src",
    );
  });

  it.each([
    ["blob", "blob"],
    ["data:image/png;base64,AAAA", "data"],
    ["wss://x.example/socket?t=1", "wss://x.example"],
    ["", "?"],
    [42, "?"],
  ])("blocked %s is logged as %s", (blocked, expected) => {
    expect(cleanCspReport(report({ "effective-directive": "img-src", "blocked-uri": blocked }))?.blocked).toBe(expected);
  });

  it.each([
    ["not json", "{"],
    ["no csp-report", JSON.stringify({ other: 1 })],
    ["null", "null"],
    ["no directive", report({ "blocked-uri": "inline" })],
    ["odd directive", report({ "effective-directive": "<script>", "blocked-uri": "inline" })],
    ["reports+json array", JSON.stringify([{ type: "csp-violation", body: {} }])],
  ])("%s gives nothing to log", (_name, body) => {
    expect(cleanCspReport(body)).toBeNull();
  });

  it("caps a report at 16 KB", () => {
    expect(CSP_REPORT_MAX_BYTES).toBe(16384);
  });
});
