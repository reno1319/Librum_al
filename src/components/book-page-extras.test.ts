import { describe, expect, it } from "vitest";
import { foldHeightForLines, linesToFill } from "./book-page-extras";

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

// ba1 b (2026-12-02): on a computer the fold grows by whole lines until
// "Lexo më shumë" is level with the cover's bottom.
describe("linesToFill", () => {
  const twenty = Array.from({ length: 20 }, (_, n) => line(n));

  it("grows to the last whole line that ends above the limit", () => {
    // Line n's fold is at (n) * 20; a 265px limit fits 13 lines (260px).
    expect(linesToFill(twenty, 4, 20, 400, 265)).toBe(13);
    expect(linesToFill(twenty, 4, 20, 400, 260)).toBe(13);
    expect(linesToFill(twenty, 4, 20, 400, 259)).toBe(12);
  });

  it("never shows fewer than the minimum, even with a short cover", () => {
    expect(linesToFill(twenty, 4, 20, 400, 10)).toBe(4);
    expect(linesToFill(twenty, 4, 20, 400, -50)).toBe(4);
  });

  it("shows all of a text that fits, so it never folds", () => {
    const six = twenty.slice(0, 6);
    const shown = linesToFill(six, 4, 20, 120, 300);
    expect(foldHeightForLines(six, shown, 20, 120)).toBeNull();
  });

  it("keeps a fold when the whole text would pass the limit", () => {
    const six = twenty.slice(0, 6);
    expect(linesToFill(six, 4, 20, 120, 105)).toBe(5);
  });

  it("counts a paragraph gap: the line after it fits only if it ends above", () => {
    const boxes = [line(0), line(1), line(2), line(3, 12), line(4, 12), line(5, 12), line(6, 12)];
    // 5 lines fold at 112; 6 lines at 132.
    expect(linesToFill(boxes, 4, 20, 152, 120)).toBe(5);
    expect(linesToFill(boxes, 4, 20, 152, 132)).toBe(6);
  });
});
