import { describe, expect, it } from "vitest";
import { foldHeightForLines } from "./book-page-extras";

// al1 a (2026-11-30): the folded description ends under a whole line,
// never through one. Lines are 20px; each line's letters sit 2px inside it.
const line = (n: number, gap = 0) => ({ top: n * 20 + 2 + gap, bottom: n * 20 + 18 + gap });

describe("foldHeightForLines", () => {
  it("folds just under the 4th line when there is no paragraph gap", () => {
    const boxes = [0, 1, 2, 3, 4, 5].map((n) => line(n));
    expect(foldHeightForLines(boxes, 4, 20, 120)).toBe(80);
  });

  it("moves the fold down past a paragraph gap instead of cutting a line", () => {
    // Pan: 3 lines, a 12px paragraph gap, then more lines.
    const boxes = [line(0), line(1), line(2), line(3, 12), line(4, 12), line(5, 12)];
    const fold = foldHeightForLines(boxes, 4, 20, 132)!;
    expect(fold).toBe(92);
    // No letters of the 5th line show above the fold.
    expect(fold).toBeLessThanOrEqual(line(4, 12).top);
    // All letters of the 4th line do.
    expect(fold).toBeGreaterThanOrEqual(line(3, 12).bottom);
  });

  it("counts a bold word on the same line as one line", () => {
    const boxes = [line(0), { top: 1, bottom: 19 }, line(1), line(2), line(3), line(4)];
    expect(foldHeightForLines(boxes, 4, 20, 100)).toBe(80);
  });

  it("never folds text of 4 lines or fewer", () => {
    expect(foldHeightForLines([0, 1, 2, 3].map((n) => line(n)), 4, 20, 80)).toBeNull();
  });

  it("without layout, falls back to 4 x line height", () => {
    expect(foldHeightForLines([], 4, 20, 200)).toBe(80);
    expect(foldHeightForLines([], 4, 20, 85)).toBeNull();
  });
});
