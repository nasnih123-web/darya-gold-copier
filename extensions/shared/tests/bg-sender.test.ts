import { describe, expect, it } from "vitest";
import { isExtensionPageSender } from "../bg-entry";

const FF = "moz-extension://1b2c3d4e-0000-4000-8000-000000000000/";
const CR = "chrome-extension://biimiiinclpppkfchbngoddhflnbndib/";

describe("UI message sender check (options page in a tab must be answered)", () => {
  it("Firefox options page opened in a tab (sender.tab set) is accepted", () => {
    expect(isExtensionPageSender({ id: "darya-gold-copier@local", url: `${FF}options.html#home` }, "darya-gold-copier@local", FF)).toBe(true);
  });
  it("popup (no tab) is accepted; Chrome options page too", () => {
    expect(isExtensionPageSender({ id: "x", url: `${FF}popup.html` }, "x", FF)).toBe(true);
    expect(isExtensionPageSender({ id: "cid", url: `${CR}options.html` }, "cid", CR)).toBe(true);
  });
  it("content script on the DaryaGold page is refused", () => {
    expect(isExtensionPageSender({ id: "x", url: "https://daryagold.com/market/demo/mazaneh" }, "x", FF)).toBe(false);
  });
  it("another extension / missing url is refused", () => {
    expect(isExtensionPageSender({ id: "other", url: `${FF}options.html` }, "x", FF)).toBe(false);
    expect(isExtensionPageSender({ id: "x" }, "x", FF)).toBe(false);
    expect(isExtensionPageSender({ id: "x", url: `${FF}a` }, "x", "")).toBe(false);
  });
});
