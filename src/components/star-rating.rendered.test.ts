import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { StarRating } from "./star-rating";
import { Stars } from "./store-book-card";
import { StarIcon } from "./star-icon";

const count = (html: string, s: string) => html.split(s).length - 1;

// lc2 a (Renato 12-02): gold stars with a dark-gold edge; empty stars
// are the edge only. Same star on the book page and the Libraria cards.
describe("StarRating", () => {
  it("draws filled stars gold with a dark-gold edge and empty stars as the edge only", () => {
    const html = renderToStaticMarkup(createElement(StarRating, { rating: 4 }));
    expect(count(html, 'data-star="full"')).toBe(4);
    expect(count(html, 'data-star="empty"')).toBe(1);
    expect(count(html, 'fill="#d99a00"')).toBe(4);
    expect(count(html, 'fill="none"')).toBe(1);
    expect(count(html, 'stroke="#9a6b00"')).toBe(5);
    expect(html).not.toContain("★");
    expect(html).not.toContain("#d8d0be");
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="4 nga 5 yje"');
  });

  it("rounds to whole stars and stays within 0 to 5", () => {
    expect(count(renderToStaticMarkup(createElement(StarRating, { rating: 3.6 })), 'data-star="full"')).toBe(4);
    expect(count(renderToStaticMarkup(createElement(StarRating, { rating: 9 })), 'data-star="full"')).toBe(5);
    expect(count(renderToStaticMarkup(createElement(StarRating, { rating: -1 })), 'data-star="empty"')).toBe(5);
  });
});

describe("StarIcon half star", () => {
  it("lays a filled left half over an empty star, with no SVG ids", () => {
    const html = renderToStaticMarkup(createElement(StarIcon, { fill: "half" }));
    expect(html).toContain('data-star="half"');
    expect(html).toMatch(/fill="none"[\s\S]*w-1\/2 overflow-hidden[\s\S]*fill="#d99a00"/);
    expect(html).not.toMatch(/\bid=/);
    expect(html).not.toContain("url(#");
  });
});

describe("Stars (Libraria cards)", () => {
  it("keeps half stars and the words for screen readers", () => {
    const html = renderToStaticMarkup(createElement(Stars, { rating: { average: 4.5, count: 2 } }));
    expect(count(html, 'data-star="full"')).toBe(4);
    expect(count(html, 'data-star="half"')).toBe(1);
    expect(count(html, 'data-star="empty"')).toBe(0);
    expect(html).toContain("4,5 nga 5 yje, 2 vlerësime");
    expect(html).toContain("(2)");
    expect(html).not.toContain("★");
  });
});
