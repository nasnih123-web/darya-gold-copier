import { describe, expect, it } from "vitest";
import { classifyPage, classifyUrl } from "../src/url";

describe("url", () => {
  it("classifies demo and real mazaneh exactly", () => {
    expect(classifyUrl("https://daryagold.com/market/demo/mazaneh")).toBe("DEMO_MAZANEH");
    expect(classifyUrl("https://daryagold.com/market/mazaneh/")).toBe("REAL_MAZANEH");
    expect(classifyUrl("https://daryagold.com/market/ounce")).toBe("OTHER");
    expect(classifyUrl("https://www.daryagold.com/market/mazaneh")).toBe("OTHER");
    expect(classifyUrl("http://daryagold.com/market/mazaneh")).toBe("OTHER");
    expect(classifyUrl("https://evil.com/daryagold.com/market/mazaneh")).toBe("OTHER");
    expect(classifyUrl("not a url")).toBe("OTHER");
  });
  it("requires URL and title to agree (real title is a substring of the demo title)", () => {
    expect(classifyPage("https://daryagold.com/market/demo/mazaneh", "دموی معاملات مظنه طلا")).toBe("DEMO_MAZANEH");
    expect(classifyPage("https://daryagold.com/market/mazaneh", "معاملات مظنه طلا")).toBe("REAL_MAZANEH");
    expect(classifyPage("https://daryagold.com/market/mazaneh", "دموی معاملات مظنه طلا")).toBe("OTHER");
    expect(classifyPage("https://daryagold.com/market/demo/mazaneh", "دسترسی محدود")).toBe("OTHER");
  });
});
