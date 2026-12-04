import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

// Discard fix (12-04): after "Hidhni ndryshimet" the editor page is
// rendered again in place, and the Details form kept the discarded
// description, 18+ tick and original author it held in the browser; the
// next save sent them back. The form now carries a key built from those
// three values, so React builds it again whenever the server's values
// change. This repo has no DOM test harness, so the key rule is tested
// here and its use in the editor is checked in the source.
vi.mock("@/app/(public)/dashboard/books/editor-actions", () => ({ createSeriesFromEditor: async () => ({ ok: false, message: "" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

const { detailsFormKey } = await import("./book-details-form");

const waiting = { description: "Përshkrim i ri që pret shqyrtim.", isAdult: true, originalAuthor: "Arthur Machen" };
const live = { description: "Përshkrimi në shitje.", isAdult: false, originalAuthor: "" };

describe("detailsFormKey: a discard builds the Details form again", () => {
  it("changes when the waiting description is discarded", () => {
    expect(detailsFormKey({ ...waiting, description: live.description })).not.toBe(detailsFormKey(waiting));
  });

  it("changes when only the 18+ tick is discarded", () => {
    expect(detailsFormKey({ ...waiting, isAdult: false })).not.toBe(detailsFormKey(waiting));
  });

  it("changes when only the original author is discarded", () => {
    expect(detailsFormKey({ ...waiting, originalAuthor: "" })).not.toBe(detailsFormKey(waiting));
  });

  it("changes when everything waiting is discarded", () => {
    expect(detailsFormKey(live)).not.toBe(detailsFormKey(waiting));
  });

  it("stays the same when the three values stay the same (no rebuild, nothing typed is lost)", () => {
    expect(detailsFormKey({ ...waiting })).toBe(detailsFormKey(waiting));
    // Other Details fields are not part of the key.
    expect(detailsFormKey({ ...waiting, title: "Tjetër" } as typeof waiting)).toBe(detailsFormKey(waiting));
  });

  it("does not mix up values across fields", () => {
    expect(detailsFormKey({ description: "a", isAdult: false, originalAuthor: "b" })).not.toBe(
      detailsFormKey({ description: "ab", isAdult: false, originalAuthor: "" }),
    );
  });

  it("is short, even for a long description", () => {
    expect(detailsFormKey({ ...waiting, description: "x".repeat(10000) }).length).toBeLessThan(40);
  });
});

describe("the book editor keys its Details form", () => {
  const view = readFileSync(path.join(__dirname, "book-editor-view.tsx"), "utf8");

  it("the one BookDetailsForm in the editor carries key={detailsFormKey(initial)}", () => {
    expect(view.match(/<BookDetailsForm\b/g)).toHaveLength(1);
    const start = view.indexOf("<BookDetailsForm");
    const tag = view.slice(start, view.indexOf("/>", start));
    expect(tag).toContain("key={detailsFormKey(initial)}");
    expect(tag).toContain("initial={initial}");
  });

  it("the key reads the waiting values the form shows", () => {
    expect(view).toContain("description: working.description ?? \"\",\n    isAdult: working.isAdult,");
    expect(view).toContain("originalAuthor: working.originalAuthor ?? \"\",");
  });
});
