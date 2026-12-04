import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// Editor hotfix (12-04): Release 42 broke the book editor's Details tab
// because the server component book-editor-view.tsx called
// detailsFormKey(), a function exported from the "use client" file
// book-details-form.tsx. On the server such an export is only a client
// reference, and calling it throws ("Attempted to call ... from the
// server"). Unit tests import the real function, so they passed.
//
// This guard reads the source: a file without "use client" may import
// components (PascalCase names) and types from a "use client" file, but
// nothing else -- no functions and no constants either. A constant is a
// client reference on the server too: used as className={X} it happens
// to resolve in the browser, but inside a template such as
// `${EDITOR_FIELD_CLASSES} max-w-80` it became the reference function's
// text in the class attribute (audit F1, Content tab ISBN/LBN/Publisher).
// Shared constants live in files without "use client" (for example
// src/lib/book-editor-classes.ts). A file without
// "use client" that only client files import is client code too; none
// does this today, so the rule has no exceptions. If one ever needs
// it, move the helper to a file without "use client" instead.

const SRC = path.join(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [full] : [];
  });
}

const files = sourceFiles(SRC);
const text = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));

function isClientFile(source: string): boolean {
  const body = source.replace(/^(\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/))*/, "").trimStart();
  return /^["']use client["']/.test(body);
}
const clientFiles = new Set(files.filter((f) => isClientFile(text.get(f)!)));

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const c of [`${base}.tsx`, `${base}.ts`, path.join(base, "index.tsx"), path.join(base, "index.ts"), base]) {
    if (clientFiles.has(c)) return c;
  }
  return null;
}

const IMPORT = /import\s+(type\s+)?([^;]*?)\s+from\s+["']([^"']+)["']/g;
// PascalCase with at least one lower-case letter: a component. An
// UPPER_CASE constant is not allowed (see above).
const ALLOWED = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/;

/** Names a server-side file imports as values from "use client" files, other than components. */
function clientValueImports(file: string, source: string): string[] {
  const found: string[] = [];
  for (const m of source.matchAll(IMPORT)) {
    if (m[1]) continue;
    const target = resolveImport(file, m[3]);
    if (!target) continue;
    const clause = m[2];
    const fallback = /^([A-Za-z_$][\w$]*)/.exec(clause.trim());
    if (fallback && !ALLOWED.test(fallback[1])) found.push(`default ${fallback[1]} from ${path.relative(SRC, target)}`);
    if (/\*\s+as\s+/.test(clause)) found.push(`* from ${path.relative(SRC, target)}`);
    const named = /\{([\s\S]*)\}/.exec(clause);
    for (const part of named ? named[1].split(",") : []) {
      const spec = part.trim();
      if (!spec || spec.startsWith("type ")) continue;
      const name = spec.split(/\s+as\s+/)[0].trim();
      if (!ALLOWED.test(name)) found.push(`${name} from ${path.relative(SRC, target)}`);
    }
  }
  return found;
}

describe("server files call no function from a \"use client\" file", () => {
  it("finds the client files (sanity)", () => {
    expect(clientFiles.has(path.join(SRC, "components", "book-details-form.tsx"))).toBe(true);
    expect(clientFiles.has(path.join(SRC, "components", "book-editor-view.tsx"))).toBe(false);
  });

  it("would have caught the Release 42 Details tab error", () => {
    const broken = 'import { BookDetailsForm, detailsFormKey, type DetailsFormValues } from "@/components/book-details-form";';
    expect(clientValueImports(path.join(SRC, "components", "book-editor-view.tsx"), broken)).toEqual([
      `detailsFormKey from ${path.join("components", "book-details-form.tsx")}`,
    ]);
  });

  it("allows components and types", () => {
    const ok = 'import { ShelfSlider, type Foo } from "@/components/shelf-slider";\nimport type { X } from "@/components/book-details-form";';
    expect(clientValueImports(path.join(SRC, "app", "x.tsx"), ok)).toEqual([]);
  });

  it("would have caught the Content tab class name bug (audit F1)", () => {
    const broken = 'import {\n  EDITOR_FIELD_CLASSES,\n  EditorSection,\n} from "@/components/book-editor-ui";';
    expect(clientValueImports(path.join(SRC, "components", "book-content-form.tsx"), broken)).toEqual([
      `EDITOR_FIELD_CLASSES from ${path.join("components", "book-editor-ui.tsx")}`,
    ]);
  });

  it("refuses UPPER_CASE constants from a client file, also as a default import", () => {
    const bad = 'import { SHELF_ITEM_CLASSES } from "@/components/shelf-slider";\nimport X_Y from "@/components/shelf-slider";';
    expect(clientValueImports(path.join(SRC, "app", "x.tsx"), bad)).toHaveLength(2);
  });

  it("catches a lower-case default import and a namespace import", () => {
    const bad = 'import helper from "@/components/book-details-form";\nimport * as F from "@/components/book-details-form";';
    expect(clientValueImports(path.join(SRC, "app", "x.tsx"), bad)).toHaveLength(2);
  });

  it("no file without \"use client\" imports anything else from one", () => {
    const offenders = files
      .filter((f) => !clientFiles.has(f))
      .flatMap((f) => clientValueImports(f, text.get(f)!).map((x) => `${path.relative(SRC, f)}: ${x}`));
    expect(offenders).toEqual([]);
  });
});
