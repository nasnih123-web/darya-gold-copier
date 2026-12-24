// @vitest-environment jsdom
/**
 * OBSERVED-SANITIZED: selectors of the order form, tables and denylist against the real demo page markup
 * (fixtures/real-demo-2026-12-24, saved by the owner from Firefox, numbers replaced). Variants that change
 * the tab styling are FIXTURE edits of that real markup.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { readOrderForm, selectedOfPair, styleSelection } from "../order-form";
import { readPage } from "../page-read";
import { denyReason } from "../denylist";
import { loadRealDemo, tabButtons, orderCard } from "../../../tests/fixtures/real-demo";

const DEMO = "https://daryagold.com/market/demo/mazaneh";
const swapClasses = (a: Element, b: Element) => {
  const ca = a.getAttribute("class")!;
  a.setAttribute("class", b.getAttribute("class")!);
  b.setAttribute("class", ca);
};

beforeEach(() => loadRealDemo(document));

describe("OBSERVED-SANITIZED real demo page — «ثبت سفارش»", () => {
  it("tabs carry no aria/role/data-state; «سریع» is the selected one by its classes", () => {
    const { quick, order } = tabButtons(document);
    for (const b of [quick, order]) {
      expect(b.getAttribute("aria-selected")).toBeNull();
      expect(b.getAttribute("role")).toBeNull();
      expect(b.getAttribute("tabindex")).toBe("0");
      expect(b.parentElement).toBe(quick.parentElement);
    }
    expect(quick.parentElement!.className).toMatch(/\bbg-gray-100\b.*\brounded-xl\b.*\bp-1\b/);
    expect(styleSelection(quick)).toBe("SELECTED");
    expect(styleSelection(order)).toBe("UNSELECTED");
    expect(selectedOfPair(quick, order)).toBe("A");
  });

  it("reads the whole form: «سریع», حجم/حد سود/حد ضرر inputs, unique «خرید»/«فروش»", () => {
    const f = readOrderForm(document)!;
    expect(f.problems).toEqual([]);
    expect(f.tab).toBe("QUICK");
    for (const i of [f.volume!, f.tp!, f.sl!]) expect(i.type).toBe("number");
    expect(f.volume).not.toBe(f.tp);
    expect(f.tp).not.toBe(f.sl);
    expect(f.buy!.textContent!.trim()).toBe("خرید");
    expect(f.sell!.textContent!.trim()).toBe("فروش");
    // the −/+ buttons beside «حجم» are type=button icons, never the buy/sell target
    const steppers = Array.from(f.volume!.parentElement!.querySelectorAll("button"));
    expect(steppers).toHaveLength(2);
    expect(steppers.every((b) => b.getAttribute("type") === "button" && b.textContent!.trim() === "")).toBe(true);
    expect(document.querySelector("form")).toBeNull();
  });

  it("«اوردر» selected (classes swapped) ⇒ ORDER, refused", () => {
    const { quick, order } = tabButtons(document);
    swapClasses(quick, order);
    const f = readOrderForm(document)!;
    expect(f.tab).toBe("ORDER");
    expect(f.problems[0]).toContain("«اوردر» انتخاب است");
  });

  it("both look selected / both unselected / no styling ⇒ UNKNOWN, refused", () => {
    const { quick, order } = tabButtons(document);
    const sel = quick.getAttribute("class")!;
    const uns = order.getAttribute("class")!;
    for (const [a, b] of [
      [sel, sel],
      [uns, uns],
      ["md:px-4 px-2", "md:px-4 px-2"],
    ]) {
      quick.setAttribute("class", a!);
      order.setAttribute("class", b!);
      const f = readOrderForm(document)!;
      expect(f.tab).toBe("UNKNOWN");
      expect(f.problems.join()).toContain("زبانهٔ انتخاب‌شدهٔ «ثبت سفارش» مشخص نیست");
    }
  });

  it("«سریع» looks selected but a «قیمت» input exists ⇒ UNKNOWN, refused", () => {
    const vol = Array.from(orderCard(document).querySelectorAll("label")).find((l) => l.textContent!.trim() === "حجم")!.parentElement!;
    const price = vol.cloneNode(true) as HTMLElement;
    price.querySelector("label")!.lastChild!.textContent = "قیمت";
    vol.after(price);
    const f = readOrderForm(document)!;
    expect(f.tab).toBe("UNKNOWN");
    expect(f.problems.join()).toContain("«قیمت»");
  });

  it("aria-selected, when present, wins over classes", () => {
    const { quick, order } = tabButtons(document);
    quick.setAttribute("aria-selected", "false");
    order.setAttribute("aria-selected", "true");
    expect(readOrderForm(document)!.tab).toBe("ORDER");
  });

  it("'active:scale-95' on a class list is not read as 'active'", () => {
    const b = document.createElement("button");
    b.className = "transform active:scale-95";
    const c = document.createElement("button");
    c.className = "transform active:scale-95";
    expect(selectedOfPair(b, c)).toBeNull();
  });
});

describe("OBSERVED-SANITIZED real demo page — tables and denylist", () => {
  it("page is the demo mazaneh; the three <table>s (inactive panes in div.hidden) are read as empty", () => {
    const r = readPage(document, DEMO);
    expect(r.page).toBe("DEMO_MAZANEH");
    expect(r.errors).toEqual([]);
    expect(r.snap.readable).toEqual({ open: true, orders: true, history: true });
    expect(r.snap.open).toEqual([]);
    expect(r.snap.orders).toEqual([]);
    expect(r.snap.history).toEqual([]);
    expect(r.found.map((f) => f.kind).sort()).toEqual(["HISTORY", "OPEN_TRADES", "ORDERS"]);
    expect(r.found.find((f) => f.kind === "HISTORY")!.variant).toBe("DEMO");
    const openPane = r.found.find((f) => f.kind === "OPEN_TRADES")!.table.closest(".hidden");
    expect(openPane).not.toBeNull(); // saved with «اوردرها» selected: «معاملات باز» pane is Tailwind-hidden
  });

  it("dangerous controls on the real page are denied; buy/sell are not", () => {
    const btn = (t: string) => Array.from(document.querySelectorAll("button")).filter((b) => b.textContent!.replace(/\s+/g, " ").trim() === t);
    expect(btn("بستن").map(denyReason)).toEqual(["PORTFOLIO_CLOSE"]);
    expect(btn("افزایش پرتفو").map(denyReason)).toEqual(["PORTFOLIO_CONTROL"]);
    expect(btn("کاهش پرتفو").map(denyReason)).toEqual(["PORTFOLIO_CONTROL"]);
    expect(btn("یک واحدی").map(denyReason)).toEqual(["PORTFOLIO_TYPE"]);
    expect(btn("نیم واحدی").map(denyReason)).toEqual(["PORTFOLIO_TYPE"]);
    expect(btn("اوردر").map(denyReason)).toEqual(["ORDER_TAB"]);
    expect(btn("خرید").map(denyReason)).toEqual([null]);
    expect(btn("فروش").map(denyReason)).toEqual([null]);
  });
});
