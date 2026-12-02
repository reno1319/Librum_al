import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import jsxA11y from "eslint-plugin-jsx-a11y";

// 36 ACCESSIBILITY CHECKS (idea list 36): the full jsx-a11y "recommended"
// set (screen-reader and keyboard rules), as ERRORS, so `npm run lint`
// -- and therefore CI on every change -- fails on a new problem.
// eslint-config-next already loads the plugin but switches on only a
// handful of its rules. Every "warn" in the set is raised to "error":
// `eslint` exits 0 on warnings, so a warning would never stop a change.
const A11Y_RULES = Object.fromEntries(
  Object.entries(jsxA11y.flatConfigs.recommended.rules).map(([rule, setting]) => {
    const [level, ...options] = Array.isArray(setting) ? setting : [setting];
    return [rule, [level === "warn" || level === 1 ? "error" : level, ...options]];
  }),
);

// The 23 problems that were already in the code when the checks were
// switched on (Renato, sf2 b) were recorded in eslint-suppressions.json
// (ESLint's own bulk suppressions: a COUNT per file per rule). a11y1 a
// (12-02) fixed or marked 21 of them with a written reason in place;
// the 2 left are ebook-preview.tsx onReaderClick (chapter marking by
// mouse only, an open note). One more of the same rule in the same
// file, or any problem anywhere else, fails lint. After fixing those,
// run `npx eslint --prune-suppressions`; delete the file when empty.

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // BLOG-1C.1: standard typescript-eslint convention (the pattern its
  // own docs recommend) for a function parameter that must exist for
  // arity/type correctness -- e.g. a test double whose call signature
  // has to match the real function it stands in for, so
  // `.mock.calls[n][k]` indexes correctly -- but is never read inside
  // the function body. Scoped to `args` only (never `varsIgnorePattern`
  // or similar), so a genuinely unused top-level variable is still
  // flagged everywhere; this never distorts a signature to silence
  // lint, it just recognizes the leading-underscore name already used
  // for exactly this purpose across the blog admin test suite.
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
    },
  },
  { files: ["**/*.{jsx,tsx}"], rules: A11Y_RULES },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
