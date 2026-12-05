import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// CSP1 (Release 44): in the browser JSZip must load its ready-made file
// (jszip/dist/jszip.min.js, its package.json "browser" entry). Built
// from source, it pulls in Next's `util` stand-in, which runs
// Function("return function*() {}") as soon as it loads: the Report-Only
// "script-src eval" report on the book editor page.
const root = process.cwd();
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

describe("JSZip browser entry (CSP1)", () => {
  it("next.config.ts aliases jszip to its ready-made file in the browser only", () => {
    const config = read("next.config.ts");
    expect(config).toMatch(/resolveAlias:\s*\{\s*jszip:\s*\{\s*browser:\s*"jszip\/dist\/jszip\.min\.js"\s*\}/);
  });

  it("is the file JSZip itself names for browsers", () => {
    const pkg = JSON.parse(read("node_modules/jszip/package.json")) as { browser: Record<string, string> };
    expect(pkg.browser["./lib/index"]).toBe("./dist/jszip.min.js");
  });

  it("the ready-made file builds no code from text when it loads", () => {
    const dist = read("node_modules/jszip/dist/jszip.min.js");
    expect(dist).not.toContain("return function*() {}");
    expect(dist).not.toMatch(/[^.\w]eval\(/);
    // Its only Function(...) is setImmediate's, for a string callback,
    // which JSZip never passes.
    expect(dist.match(/new Function\(/g) ?? []).toHaveLength(1);
    expect(dist).toContain('"function"!=typeof e&&(e=new Function(""+e))');
  });

  it("the stand-in it avoids is the one that does", () => {
    const util = read("node_modules/next/dist/compiled/util/util.js");
    expect(util).toContain('Function("return function*() {}")()');
  });
});
