import { describe, expect, it } from "vitest";
import { activeMobileTab, backFallback, buildMobileTabs, cartGrew, tabBadgeText } from "./mobile-tabs";

// APP FEEL (2026-12-10): the bottom tab bar on phones.
describe("buildMobileTabs", () => {
  it("visitors: Home, Libraria, Blog and Sign in", () => {
    const tabs = buildMobileTabs({ signedIn: false, role: null, cartCount: null });
    expect(tabs.map((t) => [t.label, t.href])).toEqual([
      ["Kreu", "/"],
      ["Libraria", "/librari"],
      ["Blog", "/blog"],
      ["Hyr", "/login"],
    ]);
  });

  it("readers: their library, the cart with its count, and the account", () => {
    const tabs = buildMobileTabs({ signedIn: true, role: "reader", cartCount: 3 });
    expect(tabs.map((t) => t.href)).toEqual(["/", "/librari", "/library", "/shporta", "/account"]);
    expect(tabs.find((t) => t.href === "/shporta")?.badge).toBe(3);
  });

  it("authors: the dashboard in place of the library", () => {
    const tabs = buildMobileTabs({ signedIn: true, role: "author", cartCount: 0 });
    expect(tabs.map((t) => t.label)).toEqual(["Kreu", "Libraria", "Paneli", "Shporta", "Llogaria"]);
  });
});

describe("activeMobileTab", () => {
  const tabs = buildMobileTabs({ signedIn: true, role: "author", cartCount: null });
  it.each([
    ["/", 0],
    ["/librari", 1],
    ["/libra/abc", 1],
    ["/paketa/x", 1],
    ["/dashboard/books/new", 2],
    ["/shporta/pagesa", 3],
    ["/account/purchases", 4],
    ["/wishlist", 4],
    ["/rreth-nesh", -1],
    ["/librarian", -1],
  ])("%s is tab %i", (path, index) => {
    expect(activeMobileTab(tabs, path)).toBe(index);
  });

  it("no path, no tab", () => {
    expect(activeMobileTab(tabs, null)).toBe(-1);
  });
});

describe("tabBadgeText", () => {
  it("shows nothing for an empty cart, caps at 99+", () => {
    expect(tabBadgeText(null)).toBeNull();
    expect(tabBadgeText(0)).toBeNull();
    expect(tabBadgeText(7)).toBe("7");
    expect(tabBadgeText(120)).toBe("99+");
  });
});

// NATIVE SKIN (2026-12-10): the top bar's back chevron.
describe("backFallback", () => {
  it.each([
    ["/", null],
    ["/librari", null],
    ["/dashboard", null],
    ["/account", null],
    ["/libra/abc", "/librari"],
    ["/autore/x", "/librari"],
    ["/librari/cfare-po-lexojme", "/librari"],
    ["/blog/nje-artikull", "/blog"],
    ["/dashboard/books/new", "/dashboard"],
    ["/account/purchases", "/account"],
    ["/ndihme/word", "/ndihme"],
    ["/rreth-nesh", "/"],
    ["/wishlist", "/account"],
    ["/following", "/account"],
    ["/forgot-password", "/login"],
    ["/signup/check-email", "/signup"],
    [null, null],
  ])("%s -> %s", (path, target) => {
    expect(backFallback(path)).toBe(target);
  });
});

// MORE NATIVE (2026-12-10): the "U shtua në shportë" toast.
describe("cartGrew", () => {
  it("shows when the count goes up", () => {
    expect(cartGrew(0, 1)).toBe(true);
    expect(cartGrew(2, 3)).toBe(true);
  });

  it("not when it stays, goes down, or the cart tab comes or goes", () => {
    expect(cartGrew(2, 2)).toBe(false);
    expect(cartGrew(3, 1)).toBe(false);
    expect(cartGrew(null, 4)).toBe(false);
    expect(cartGrew(4, null)).toBe(false);
  });
});
