/**
 * The «ثبت سفارش» card of the slave page (adapted from the old repo's observed-page.ts / dom-actuator.ts,
 * re-checked against the 2026-12-24 observation): tabs «سریع» / «اوردر», inputs «حجم», «حد ضرر», «حد سود»,
 * buttons «خرید» / «فروش». Everything is found by its visible label inside that card, every time (no stored
 * selectors). Only the «سریع» tab is ever used; the executor never switches tabs.
 *
 * UNVERIFIED on the live site: that writing an input through the native value setter + input/change events
 * updates the site's (React/Next.js) state. The executor therefore reads every value back, and only a new
 * row in «معاملات باز» confirms anything.
 */
import { denyReason, isButtonLike, norm, ownText } from "./denylist";
import { parseFaNumber } from "../../packages/core/src/digits";

const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "TITLE", "META"]);
const isHidden = (el: Element) => el.closest("[hidden], [aria-hidden='true'], [style*='display: none'], [style*='display:none']") !== null;
const siteElements = (root: ParentNode): Element[] => Array.from(root.querySelectorAll("*")).filter((e) => !SKIP.has(e.tagName) && !e.closest("[data-dgsc-owned]"));

export function selectionOf(el: Element): boolean | null {
  for (const attr of ["aria-selected", "aria-pressed", "aria-checked"]) {
    const v = el.getAttribute(attr);
    if (v === "true") return true;
    if (v === "false") return false;
  }
  const ds = el.getAttribute("data-state");
  if (ds === "active" || ds === "on" || ds === "checked") return true;
  if (ds === "inactive" || ds === "off" || ds === "unchecked") return false;
  if (/\b(active|selected|is-active|current)\b/i.test(el.getAttribute("class") ?? "")) return true;
  return null;
}

/** Smallest ancestor of the unique visible «ثبت سفارش» title that also contains a «حجم» label. */
export function findOrderCard(doc: Document): Element | null {
  const titles = siteElements(doc.body ?? doc.documentElement).filter((e) => ownText(e) === "ثبت سفارش" && !isHidden(e));
  if (titles.length !== 1) return null;
  let a: Element | null = titles[0]!.parentElement;
  for (let i = 0; a && i < 6; i++, a = a.parentElement) if (siteElements(a).some((e) => ownText(e) === "حجم")) return a;
  return null;
}

export type OrderTab = "QUICK" | "ORDER" | "UNKNOWN";

export interface OrderForm {
  card: Element;
  tab: OrderTab;
  volume: HTMLInputElement | null;
  tp: HTMLInputElement | null;
  sl: HTMLInputElement | null;
  buy: HTMLElement | null;
  sell: HTMLElement | null;
  problems: string[];
}

function labelledInput(card: Element, label: string): HTMLInputElement | null {
  const ls = siteElements(card).filter((e) => ownText(e) === label && !isHidden(e));
  if (ls.length !== 1) return null;
  let a: Element | null = ls[0]!.parentElement;
  for (let i = 0; a && i < 3; i++, a = a.parentElement) {
    const ins = Array.from(a.querySelectorAll("input")).filter((e) => !e.closest("[data-dgsc-owned]") && !["button", "submit", "checkbox", "radio", "hidden"].includes(e.type) && !isHidden(e));
    if (ins.length === 1) return ins[0]!;
    if (ins.length > 1) return null;
  }
  return null;
}

function uniqueButton(card: Element, text: string): HTMLElement | null {
  const b = siteElements(card).filter((e) => isButtonLike(e) && norm(e.textContent) === text && !isHidden(e) && denyReason(e) === null);
  return b.length === 1 ? (b[0] as HTMLElement) : null;
}

export function readOrderForm(doc: Document): OrderForm | null {
  const card = findOrderCard(doc);
  if (!card) return null;
  const tabEl = (t: string) => siteElements(card).filter((e) => norm(e.textContent) === t && (e.tagName === "BUTTON" || /^(tab|button)$/.test(e.getAttribute("role") ?? "")));
  const q = tabEl("سریع");
  const o = tabEl("اوردر");
  let tab: OrderTab = "UNKNOWN";
  if (q.length === 1 && o.length === 1) {
    const qs = selectionOf(q[0]!);
    const os = selectionOf(o[0]!);
    if (qs === true && os !== true) tab = "QUICK";
    else if (os === true && qs !== true) tab = "ORDER";
  }
  const f: OrderForm = {
    card,
    tab,
    volume: labelledInput(card, "حجم"),
    tp: labelledInput(card, "حد سود"),
    sl: labelledInput(card, "حد ضرر"),
    buy: uniqueButton(card, "خرید"),
    sell: uniqueButton(card, "فروش"),
    problems: [],
  };
  if (tab !== "QUICK") f.problems.push(tab === "ORDER" ? "زبانهٔ «اوردر» انتخاب است؛ فقط «سریع» مجاز است" : "زبانهٔ انتخاب‌شدهٔ «ثبت سفارش» مشخص نیست");
  if (!f.volume) f.problems.push("ورودی «حجم» پیدا نشد");
  if (!f.tp) f.problems.push("ورودی «حد سود» پیدا نشد");
  if (!f.sl) f.problems.push("ورودی «حد ضرر» پیدا نشد");
  if (!f.buy) f.problems.push("دکمهٔ «خرید» یکتا پیدا نشد");
  if (!f.sell) f.problems.push("دکمهٔ «فروش» یکتا پیدا نشد");
  return f;
}

/** Number shown in an input (Persian digits allowed); "" ⇒ null; unparsable ⇒ NaN. */
export function inputValue(el: HTMLInputElement): number | null {
  const t = norm(el.value);
  if (t === "") return null;
  return parseFaNumber(t) ?? Number.NaN;
}

/**
 * Write like a user edit (native setter so a React-controlled input sees it, then input + change), then read
 * back. Returns an error text or null.
 */
export function writeInput(win: Window, el: HTMLInputElement, value: number | null, label: string): string | null {
  if (el.readOnly || el.disabled) return `«${label}» فقط‌خواندنی/غیرفعال است`;
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el) as object, "value")?.set;
  if (!setter) return `نوشتن در «${label}» ممکن نیست`;
  setter.call(el, value === null ? "" : String(value));
  const Ev = (win as Window & typeof globalThis).Event;
  el.dispatchEvent(new Ev("input", { bubbles: true }));
  el.dispatchEvent(new Ev("change", { bubbles: true }));
  const back = inputValue(el);
  if (value === null ? back !== null : back !== value) return `بازخوانی «${label}» = ${back === null ? "خالی" : back} ≠ ${value === null ? "خالی" : value}`;
  return null;
}
