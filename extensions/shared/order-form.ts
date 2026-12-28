/**
 * The «ثبت سفارش» card of the slave page, checked (0.4.2) against the REAL demo markup the owner saved from
 * Firefox on 2026-12-24 (sanitized copy: fixtures/real-demo-2026-12-24/, OBSERVED-SANITIZED):
 *   h3 «ثبت سفارش» → sibling div.flex.bg-gray-100.rounded-xl.p-1 with two <button tabindex="0"> «سریع» /
 *   «اوردر» (no aria-selected, no role — selection is only visible in the Tailwind classes);
 *   <label>«حجم»</label> + input[type=number] with −/+ icon buttons (type=button, never clicked);
 *   «حد ضرر» / «حد سود» the same; buttons «خرید» / «فروش» (svg icon + text, no <form>).
 * Everything is found by its visible label inside that card, every time (no stored selectors). Only the «سریع» tab is ever used; the executor never switches tabs.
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
  // Whole class tokens only: "active:scale-95" (Tailwind press variant) must not read as "active".
  const tokens = (el.getAttribute("class") ?? "").split(/\s+/);
  if (tokens.some((c) => /^(active|selected|is-active|current)$/i.test(c))) return true;
  return null;
}

/**
 * Tailwind styling of the «سریع»/«اوردر» segmented control, OBSERVED on the real demo page (saved by the
 * owner from Firefox, 2026-12-24 — fixtures/real-demo-2026-12-24): no aria/role/data-state at all; the
 * selected button carries `bg-white … text-indigo-700 … shadow-md` (dark: gradient), the other one
 * `text-gray-600 … hover:bg-gray-200/50`. Whole class tokens only; a variant (hover:, dark:) never counts
 * as the base style except the dark gradient, which only the selected one has.
 */
const SELECTED_MARKS = [/^shadow-md$/, /^bg-white$/, /^text-indigo-700$/, /^dark:bg-gradient-to-r$/];
const UNSELECTED_MARKS = [/^text-gray-[4-6]00$/, /^hover:bg-gray-200(\/\d+)?$/, /^hover:text-gray-900$/];

/** "SELECTED" / "UNSELECTED" by the observed class styling, or null when the classes say neither or both. */
export function styleSelection(el: Element): "SELECTED" | "UNSELECTED" | null {
  const tokens = (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
  const sel = SELECTED_MARKS.filter((re) => tokens.some((t) => re.test(t))).length;
  const uns = UNSELECTED_MARKS.filter((re) => tokens.some((t) => re.test(t))).length;
  if (sel >= 2 && uns === 0) return "SELECTED";
  if (uns >= 1 && sel === 0) return "UNSELECTED";
  return null;
}

/**
 * Which of two sibling tab buttons is selected. ARIA/data-state first (when the site has it, it is the
 * truth); otherwise the observed class styling, compared between the two: exactly one SELECTED and the
 * other UNSELECTED, else null (refuse).
 */
export function selectedOfPair(a: Element, b: Element): "A" | "B" | null {
  const sa = selectionOf(a);
  const sb = selectionOf(b);
  if (sa !== null || sb !== null) {
    if (sa === true && sb !== true) return "A";
    if (sb === true && sa !== true) return "B";
    return null;
  }
  const ca = styleSelection(a);
  const cb = styleSelection(b);
  if (ca === "SELECTED" && cb === "UNSELECTED") return "A";
  if (cb === "SELECTED" && ca === "UNSELECTED") return "B";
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
  const tabEl = (t: string) => siteElements(card).filter((e) => norm(e.textContent) === t && (e.tagName === "BUTTON" || /^(tab|button)$/.test(e.getAttribute("role") ?? "")) && !isHidden(e));
  const q = tabEl("سریع");
  const o = tabEl("اوردر");
  // «قیمت» (limit price) input: absent on «سریع», expected on «اوردر» (the latter NOT observed — the saved
  // page had «سریع» selected). A «قیمت» input next to an apparently selected «سریع» ⇒ ambiguous ⇒ refuse.
  const priceLabel = siteElements(card).some((e) => /^قیمت( |$|\()/.test(ownText(e)) && !/^قیمت لحظه/.test(ownText(e)) && !isHidden(e));
  const inputs = siteElements(card).filter((e) => e.tagName === "INPUT" && !["button", "submit", "checkbox", "radio", "hidden"].includes((e as HTMLInputElement).type) && !isHidden(e)).length;
  let tab: OrderTab = "UNKNOWN";
  let tabWhy = "زبانهٔ انتخاب‌شدهٔ «ثبت سفارش» مشخص نیست";
  if (q.length !== 1 || o.length !== 1) tabWhy += ` (دکمه‌های «سریع»=${q.length}، «اوردر»=${o.length}؛ باید هر کدام دقیقاً یکی باشد)`;
  else if (q[0]!.parentElement !== o[0]!.parentElement) tabWhy += " («سریع» و «اوردر» هم‌والد نیستند)";
  else {
    const which = selectedOfPair(q[0]!, o[0]!);
    if (which === "B") tab = "ORDER";
    else if (which === "A") {
      if (priceLabel) tabWhy += " («سریع» انتخاب به نظر می‌رسد ولی ورودی «قیمت» دیده می‌شود)";
      else if (inputs !== 3) tabWhy += ` («سریع» انتخاب به نظر می‌رسد ولی ${inputs} ورودی هست؛ در «سریع» فقط حجم/حد ضرر/حد سود)`;
      else tab = "QUICK";
    } else tabWhy += " (نشانهٔ انتخاب دو دکمه یکتا نیست)";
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
  if (tab !== "QUICK") f.problems.push(tab === "ORDER" ? "زبانهٔ «اوردر» انتخاب است؛ فقط «سریع» مجاز است" : tabWhy);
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
  // 0.4.4: in a Firefox content script `el` and `win` are Xray wrappers, so the React (Next.js) page never
  // saw the 0.4.3 write as a user edit: the DOM showed «حجم» 1 but the page state stayed empty and «خرید» opened
  // nothing (owner PC, 2026-12-28). Write through the PAGE realm instead (wrappedJSObject: the page's own
  // HTMLInputElement setter, bypassing React's value tracker exactly like a typed edit). Chrome has no Xrays.
  type W = { wrappedJSObject?: unknown };
  const pageEl = ((el as unknown as W).wrappedJSObject ?? el) as HTMLInputElement;
  const pageWin = ((win as unknown as W).wrappedJSObject ?? win) as Window & typeof globalThis;
  const proto = pageWin.HTMLInputElement?.prototype ?? Object.getPrototypeOf(pageEl);
  const setter = Object.getOwnPropertyDescriptor(proto as object, "value")?.set;
  if (!setter) return `نوشتن در «${label}» ممکن نیست`;
  el.focus();
  setter.call(pageEl, value === null ? "" : String(value));
  // createEvent + initEvent: no options object has to cross the content/page boundary.
  for (const type of ["input", "change"]) {
    const ev = el.ownerDocument.createEvent("Event");
    ev.initEvent(type, true, false);
    el.dispatchEvent(ev);
  }
  el.blur();
  const back = inputValue(el);
  if (value === null ? back !== null : back !== value) return `بازخوانی «${label}» = ${back === null ? "خالی" : back} ≠ ${value === null ? "خالی" : value}`;
  return null;
}

/** react-toastify messages on the page (the real demo page ships Toastify; observed 2026-12-24). Read-only. */
export function readToasts(doc: Document): string[] {
  const out: string[] = [];
  for (const el of Array.from(doc.querySelectorAll(".Toastify__toast, [role=alert]"))) {
    const t = norm(el.textContent);
    if (t && t.length < 300 && !out.includes(t)) out.push(t);
  }
  return out;
}
