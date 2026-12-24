import { describe, expect, it } from "vitest";
import { parseClock, parseFaNumber, parseOptionalLevel, toLatinDigits } from "../src/digits";

describe("digits", () => {
  it("converts Persian and Arabic-Indic digits", () => {
    expect(toLatinDigits("۵۳۴۱۷ ٠١٢")).toBe("53417 012");
  });
  it("parses the owner's observed P/L cell and thousands separators", () => {
    expect(parseFaNumber("-۱,۹۰۹,۰۰۰")).toBe(-1909000);
    expect(parseFaNumber("۲,۳۰۰,۰۰۰تومان")).toBe(2300000);
    expect(parseFaNumber("−۵")).toBe(-5);
    expect(parseFaNumber("۱,۹۰۹,۰۰۰-")).toBe(-1909000);
    expect(parseFaNumber("۰٫۵")).toBe(0.5);
  });
  it("rejects junk instead of guessing", () => {
    expect(parseFaNumber("")).toBeNull();
    expect(parseFaNumber("abc")).toBeNull();
    expect(parseFaNumber("۵۳۴۱۷x")).toBeNull();
    expect(parseFaNumber(null)).toBeNull();
  });
  it("optional TP/SL: empty ⇒ null, junk ⇒ undefined", () => {
    expect(parseOptionalLevel("—")).toBeNull();
    expect(parseOptionalLevel("")).toBeNull();
    expect(parseOptionalLevel("۷۰۰۰۰")).toBe(70000);
    expect(parseOptionalLevel("؟")).toBeUndefined();
  });
  it("parses HH:MM:SS clocks", () => {
    expect(parseClock("۱۳:۴۴:۱۲")).toBe("13:44:12");
    expect(parseClock("۹:۰۵:۰۰")).toBe("09:05:00");
    expect(parseClock("۲۵:۰۰:۰۰")).toBeNull();
    expect(parseClock("۱۳:۴۴")).toBeNull();
  });
});
