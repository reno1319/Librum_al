import { describe, expect, it } from "vitest";
import {
  DISCOUNT_LINK_MAX_CHARS,
  discountCodeShareable,
  discountLinkPath,
  discountLinkSaleLine,
  discountLinkSignedOutLine,
  discountLinkTargets,
  discountShareMessage,
  parseDiscountLinkCode,
} from "./discount-link";

describe("parseDiscountLinkCode (X4)", () => {
  it("trims and upper-cases, the form buyBook checks", () => {
    expect(parseDiscountLinkCode(" vera20 ")).toBe("VERA20");
  });
  it("takes the first of repeated values", () => {
    expect(parseDiscountLinkCode(["a1", "b2"])).toBe("A1");
  });
  it("refuses empty, missing and over-long values", () => {
    expect(parseDiscountLinkCode(undefined)).toBeNull();
    expect(parseDiscountLinkCode("   ")).toBeNull();
    expect(parseDiscountLinkCode([])).toBeNull();
    expect(parseDiscountLinkCode("x".repeat(DISCOUNT_LINK_MAX_CHARS))).toBe("X".repeat(DISCOUNT_LINK_MAX_CHARS));
    expect(parseDiscountLinkCode("x".repeat(DISCOUNT_LINK_MAX_CHARS + 1))).toBeNull();
  });
  it("drops control characters", () => {
    expect(parseDiscountLinkCode("ve\u0000ra\n20")).toBe("VERA20");
  });
});

describe("discount link building", () => {
  it("encodes the code in the path", () => {
    expect(discountLinkPath("b1", "A&B 1")).toBe("/libra/b1?kodi=A%26B%201");
  });
  it("gives the full link and a wa.me share with the message", () => {
    const t = discountLinkTargets({ id: "b1", title: "Dimri" }, "VERA20", () => "https://librum.al");
    expect(t).toEqual({
      url: "https://librum.al/libra/b1?kodi=VERA20",
      whatsapp: `https://wa.me/?text=${encodeURIComponent("Dimri në Librum, me kodin e zbritjes VERA20: https://librum.al/libra/b1?kodi=VERA20")}`,
    });
  });
  it("gives nothing when the site's address can't be worked out", () => {
    expect(discountLinkTargets({ id: "b1", title: "Dimri" }, "VERA20", () => { throw new Error("no origin"); })).toBeNull();
  });
  it("words", () => {
    expect(discountShareMessage("T", "C", "u")).toBe("T në Librum, me kodin e zbritjes C: u");
    expect(discountLinkSaleLine("C")).toBe("Kodi C nuk vlen gjatë ofertës.");
    expect(discountLinkSignedOutLine("C")).toBe("Kodi C do të përdoret kur të blini.");
  });
});

describe("discountCodeShareable (x4s3 a)", () => {
  const now = new Date("2026-11-30T12:00:00Z");
  const ok = { active: true, expires_at: null, max_uses: null };
  it("a working code on a live book", () => {
    expect(discountCodeShareable(ok, 3, "published", now)).toBe(true);
    expect(discountCodeShareable({ ...ok, expires_at: "2026-12-01T00:00:00Z", max_uses: 5 }, 4, "published", now)).toBe(true);
  });
  it("not when switched off, expired or used up", () => {
    expect(discountCodeShareable({ ...ok, active: false }, 0, "published", now)).toBe(false);
    expect(discountCodeShareable({ ...ok, expires_at: "2026-11-30T11:59:59Z" }, 0, "published", now)).toBe(false);
    expect(discountCodeShareable({ ...ok, max_uses: 5 }, 5, "published", now)).toBe(false);
  });
  it("unknown use count does not hide a limited code", () => {
    expect(discountCodeShareable({ ...ok, max_uses: 5 }, null, "published", now)).toBe(true);
  });
  it("only on a live book", () => {
    for (const status of ["draft", "preorder", "unpublished", null, undefined]) {
      expect(discountCodeShareable(ok, 0, status, now), String(status)).toBe(false);
    }
  });
});
