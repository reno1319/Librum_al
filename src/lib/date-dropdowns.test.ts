import { describe, expect, it } from "vitest";
import { daysInMonth, readDateDropdowns, splitIsoDate, yearOptions } from "./date-dropdowns";

// dt1 b: the rules behind the Dita · Muaji · Viti dropdowns.

const W = { min: "2026-12-09", max: "2027-03-02" };

describe("date dropdowns", () => {
  it("splits an ISO day and ignores anything else", () => {
    expect(splitIsoDate("2026-12-05")).toEqual({ d: "5", m: "12", y: "2026" });
    expect(splitIsoDate("")).toEqual({ d: "", m: "", y: "" });
    expect(splitIsoDate(undefined)).toEqual({ d: "", m: "", y: "" });
    expect(splitIsoDate("5.12.2026")).toEqual({ d: "", m: "", y: "" });
  });

  it("knows month lengths, leap years included", () => {
    expect(daysInMonth(2027, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it("empty and half-chosen dates send nothing", () => {
    expect(readDateDropdowns({ d: "", m: "", y: "" }, W, "sq")).toEqual({ kind: "empty", iso: "" });
    expect(readDateDropdowns({ d: "5", m: "", y: "2027" }, W, "sq")).toEqual({ kind: "partial", iso: "" });
  });

  it("31 shkurt does not exist: Albanian message, nothing sent", () => {
    expect(readDateDropdowns({ d: "31", m: "2", y: "2027" }, W, "sq")).toEqual({
      kind: "impossible",
      iso: "",
      message: "Kjo datë nuk ekziston: shkurti i vitit 2027 ka vetëm 28 ditë.",
    });
    expect(readDateDropdowns({ d: "29", m: "2", y: "2027" }, W, "sq").iso).toBe("");
    expect(readDateDropdowns({ d: "31", m: "4", y: "2027" }, { min: "2027-01-01" }, "sq")).toMatchObject({
      kind: "impossible",
      message: "Kjo datë nuk ekziston: prilli ka vetëm 30 ditë.",
    });
    expect(readDateDropdowns({ d: "31", m: "2", y: "2027" }, W, "en")).toMatchObject({
      message: "This date does not exist: February 2027 has only 28 days.",
    });
  });

  it("29 shkurt in a leap year is a real day", () => {
    expect(readDateDropdowns({ d: "29", m: "2", y: "2028" }, { min: "2028-01-01" }, "sq")).toEqual({ kind: "ok", iso: "2028-02-29" });
  });

  it("keeps the window: edges in, a day either side out (still sent, as the date box did)", () => {
    expect(readDateDropdowns({ d: "9", m: "12", y: "2026" }, W, "sq")).toEqual({ kind: "ok", iso: "2026-12-09" });
    expect(readDateDropdowns({ d: "2", m: "3", y: "2027" }, W, "sq")).toEqual({ kind: "ok", iso: "2027-03-02" });
    expect(readDateDropdowns({ d: "8", m: "12", y: "2026" }, W, "sq")).toEqual({
      kind: "outside",
      iso: "2026-12-08",
      message: "Zgjidhni një datë nga 9 dhjetor 2026 deri më 2 mars 2027.",
    });
    expect(readDateDropdowns({ d: "3", m: "3", y: "2027" }, W, "sq").kind).toBe("outside");
    expect(readDateDropdowns({ d: "1", m: "12", y: "2026" }, { min: "2026-12-02" }, "sq")).toMatchObject({
      kind: "outside",
      message: "Zgjidhni një datë nga 2 dhjetor 2026 e tutje.",
    });
    expect(readDateDropdowns({ d: "1", m: "12", y: "2026" }, { min: "2026-12-02" }, "en")).toMatchObject({
      message: "Choose a date from 2 December 2026 on.",
    });
  });

  it("offers the window's years, plus a chosen year outside it", () => {
    expect(yearOptions("2026-12-09", "2027-03-02", "")).toEqual(["2026", "2027"]);
    expect(yearOptions("2026-11-28", "2026-12-27", "")).toEqual(["2026"]);
    expect(yearOptions("2026-11-28", undefined, "")).toEqual(["2026", "2027"]);
    expect(yearOptions("2026-11-28", "2026-12-27", "2027")).toEqual(["2026", "2027"]);
  });
});
