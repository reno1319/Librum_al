import { describe, expect, it } from "vitest";
import { bookIdOfHref, bookIdOfPath, coverFlightOf } from "./cover-flight";

describe("bookIdOfHref", () => {
  it.each([
    ["/libra/abc", "abc"],
    ["/libra/abc/", "abc"],
    ["/libra/abc?ref=home", "abc"],
    ["/libra/abc#vleresimet", "abc"],
    ["/libra/abc/report", null],
    ["/libra/abc/dhurate", null],
    ["/librari", null],
    ["/autore/abc", null],
    [null, null],
  ])("%s -> %s", (href, id) => {
    expect(bookIdOfHref(href)).toBe(id);
  });

  it("the screen's path reads the same way", () => {
    expect(bookIdOfPath("/libra/xyz")).toBe("xyz");
    expect(bookIdOfPath("/libra/xyz/vleresimet")).toBeNull();
  });
});

describe("coverFlightOf", () => {
  const click = {
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    href: "/libra/abc",
    img: { currentSrc: "https://cdn/x.jpg", src: "https://cdn/x-small.jpg" },
  };

  it("a plain tap on a cover link flies that cover", () => {
    expect(coverFlightOf(click)).toEqual({ id: "abc", src: "https://cdn/x.jpg" });
  });

  it("falls back to src before the picture has a current source", () => {
    expect(coverFlightOf({ ...click, img: { src: "https://cdn/x-small.jpg" } })).toEqual({
      id: "abc",
      src: "https://cdn/x-small.jpg",
    });
  });

  it("not for a link without a cover picture, or to another page", () => {
    expect(coverFlightOf({ ...click, img: null })).toBeNull();
    expect(coverFlightOf({ ...click, href: "/autore/abc" })).toBeNull();
  });

  it("not when the click opens a new tab or window", () => {
    expect(coverFlightOf({ ...click, metaKey: true })).toBeNull();
    expect(coverFlightOf({ ...click, ctrlKey: true })).toBeNull();
    expect(coverFlightOf({ ...click, shiftKey: true })).toBeNull();
    expect(coverFlightOf({ ...click, button: 1 })).toBeNull();
  });
});
