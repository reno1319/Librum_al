import { describe, expect, it } from "vitest";
import { profileInitials, profileMemberSince } from "./profile-card";

describe("profileInitials", () => {
  it.each([
    ["Lena Hoxha", "LH"],
    ["Arta Kelmendi Berisha", "AB"],
    ["Ëndrit", "Ë"],
    ["lena.hoxha", "LH"],
    ["  ana  ", "A"],
    ["", "?"],
    [null, "?"],
  ])("%s -> %s", (name, initials) => {
    expect(profileInitials(name)).toBe(initials);
  });
});

describe("profileMemberSince", () => {
  it("the month and year, in Albanian", () => {
    expect(profileMemberSince("2026-12-10T08:00:00Z")).toBe("dhjetor 2026");
    expect(profileMemberSince("2026-02-05T10:00:00Z")).toBe("shkurt 2026");
  });

  it("in Tirana: the last evening of a month in UTC is already the next month there", () => {
    expect(profileMemberSince("2026-11-30T23:30:00Z")).toBe("dhjetor 2026");
  });

  it("nothing when the date is missing or not a date", () => {
    expect(profileMemberSince(null)).toBeNull();
    expect(profileMemberSince("")).toBeNull();
    expect(profileMemberSince("not a date")).toBeNull();
  });
});
