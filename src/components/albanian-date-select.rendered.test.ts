import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AlbanianDateSelect } from "./albanian-date-select";
import { PreorderPanel } from "./preorder-panel";

// dt1 b: the three dropdowns as the server renders them.

describe("AlbanianDateSelect", () => {
  it("a named group of three labelled native selects and one hidden ISO input", () => {
    const html = renderToStaticMarkup(
      createElement(AlbanianDateSelect, { label: "Data e daljes", name: "releaseDate", defaultValue: "2026-12-20", min: "2026-12-09", max: "2027-03-02" }),
    );
    expect(html).toContain('role="group" aria-label="Data e daljes"');
    expect(html).toContain('<select aria-label="Dita"');
    expect(html).toContain('<select aria-label="Muaji"');
    expect(html).toContain('<select aria-label="Viti"');
    expect(html).toContain('<option value="12" selected="">dhjetor</option>');
    expect(html).toContain('<option value="2027">2027</option>');
    expect(html).toContain('<input type="hidden" name="releaseDate" value="2026-12-20"/>');
    expect(html).not.toContain('type="date"');
  });

  it("Admin's English labels", () => {
    const html = renderToStaticMarkup(createElement(AlbanianDateSelect, { label: "First day", min: "2026-12-02", lang: "en" }));
    expect(html).toContain('<select aria-label="Day"');
    expect(html).toContain(">December</option>");
    expect(html).not.toContain("type=\"hidden\"");
  });

  it("the pre-order panel's push date starts empty and is required", () => {
    const html = renderToStaticMarkup(
      createElement(PreorderPanel, { releaseDate: "2026-12-20", finalFile: "approved", waitingReaders: 3, push: "available", pushAction: async () => undefined }),
    );
    expect(html).toContain('role="group" aria-label="Data e re e daljes"');
    expect(html.match(/<select [^>]*aria-required="true"/g)).toHaveLength(3);
    expect(html).toContain('<input type="hidden" name="releaseDate" value=""/>');
    expect(html).toContain('<option value="2027">2027</option>');
    expect(html).not.toContain('type="date"');
  });
});
