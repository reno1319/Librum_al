import { describe, expect, it } from "vitest";
import { openingBookTab, tabIndexAfterKey } from "./book-tabs";

describe("tabIndexAfterKey", () => {
  it("the arrows step and wrap round", () => {
    expect(tabIndexAfterKey("ArrowRight", 0, 5)).toBe(1);
    expect(tabIndexAfterKey("ArrowRight", 4, 5)).toBe(0);
    expect(tabIndexAfterKey("ArrowLeft", 2, 5)).toBe(1);
    expect(tabIndexAfterKey("ArrowLeft", 0, 5)).toBe(4);
  });

  it("Home and End jump to the ends", () => {
    expect(tabIndexAfterKey("Home", 3, 5)).toBe(0);
    expect(tabIndexAfterKey("End", 1, 5)).toBe(4);
  });

  it("any other key, or no tabs, moves nothing", () => {
    expect(tabIndexAfterKey("Enter", 1, 5)).toBeNull();
    expect(tabIndexAfterKey("a", 1, 5)).toBeNull();
    expect(tabIndexAfterKey("ArrowRight", 0, 0)).toBeNull();
  });
});

describe("openingBookTab", () => {
  it("opens on the first tab there is", () => {
    expect(openingBookTab(["about", "reviews", "details"], false)).toBe("about");
    expect(openingBookTab(["reviews", "details"], false)).toBe("reviews");
  });

  it("opens on the reviews when the reader came to review", () => {
    expect(openingBookTab(["about", "reviews", "details"], true)).toBe("reviews");
  });

  it("no tabs, no tab", () => {
    expect(openingBookTab([], true)).toBeNull();
  });
});
