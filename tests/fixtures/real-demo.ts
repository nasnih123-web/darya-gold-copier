/**
 * Loads the OBSERVED-SANITIZED real demo page (fixtures/real-demo-2026-12-24) into a jsdom document, and an
 * optional SYNTHETIC responder that stands in for the site's server: pressing «خرید»/«فروش» adds a row to
 * «معاملات باز», pressing a row's «بستن معامله» button removes it.
 *
 * Honest labels: the page markup (cards, tabs, inputs, buttons, three <table>s with empty states) is
 * OBSERVED-SANITIZED. The open-trade ROW markup is SYNTHETIC — the saved page had no open trade, so the real
 * row DOM (badges, padlock button) is UNKNOWN; the row here follows the column order of the observed header
 * and the badge/padlock shape seen only in the owner's screenshot.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const REAL_DEMO_FIXTURE = join(process.cwd(), "fixtures/real-demo-2026-12-24/demo-mazaneh.observed-sanitized.html");
export const realDemoHtml = (): string => readFileSync(REAL_DEMO_FIXTURE, "utf8");

/** Replace the document with the fixture page. */
export function loadRealDemo(doc: Document): void {
  const parsed = new DOMParser().parseFromString(realDemoHtml(), "text/html");
  doc.title = parsed.title;
  doc.body.replaceWith(doc.importNode(parsed.body, true));
}

const own = (e: Element) => Array.from(e.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join("").replace(/\s+/g, " ").trim();
const fa = (n: number) => String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!);

export function orderCard(doc: Document): Element {
  const h3 = Array.from(doc.querySelectorAll("h3")).find((e) => own(e) === "ثبت سفارش")!;
  return h3.parentElement!.parentElement!.parentElement!;
}
export function tabButtons(doc: Document): { quick: HTMLButtonElement; order: HTMLButtonElement } {
  const btns = Array.from(orderCard(doc).querySelectorAll("button")).filter((b) => /^(سریع|اوردر)$/.test((b.textContent ?? "").trim()));
  return { quick: btns.find((b) => b.textContent!.trim() === "سریع")!, order: btns.find((b) => b.textContent!.trim() === "اوردر")! };
}
export function inputOf(doc: Document, label: string): HTMLInputElement {
  const l = Array.from(orderCard(doc).querySelectorAll("label")).find((e) => own(e) === label)!;
  return l.parentElement!.querySelector("input")!;
}
export function openTradesTable(doc: Document): HTMLTableElement {
  return Array.from(doc.querySelectorAll("table")).find((t) => (t.querySelector("th:last-child")?.textContent ?? "").trim() === "بستن معامله")!;
}

export interface Responder {
  clicks: Record<string, number>;
  rows: Array<{ side: "BUY" | "SELL"; qty: number; tp: number | null; sl: number | null; price: number; time: string; el: HTMLTableRowElement }>;
  /** Add a row as if placed by hand on the site (SYNTHETIC). */
  addManual(side: "BUY" | "SELL", qty: number, tp: number | null, sl: number | null): void;
  stop(): void;
}

export function startResponder(doc: Document, opts: { delayMs?: number; price?: number } = {}): Responder {
  const delay = opts.delayMs ?? 30;
  const price = opts.price ?? 50000;
  const table = openTradesTable(doc);
  const tbody = table.querySelector("tbody")!;
  const emptyRow = tbody.querySelector("tr")!.cloneNode(true) as HTMLTableRowElement;
  const r: Responder = { clicks: {}, rows: [], addManual: () => undefined, stop: () => undefined };
  let seq = 0;
  const render = () => {
    tbody.replaceChildren(...(r.rows.length ? r.rows.map((x) => x.el) : [emptyRow.cloneNode(true)]));
  };
  const add = (side: "BUY" | "SELL", qty: number, tp: number | null, sl: number | null) => {
    seq += 1;
    const time = `10:00:${String(seq).padStart(2, "0")}`;
    const tr = doc.createElement("tr");
    tr.setAttribute("data-synthetic-row", String(seq));
    tr.innerHTML =
      `<td><div><span>${side === "BUY" ? "خرید" : "فروش"}</span><span>سریع</span></div></td><td>${fa(qty)}</td><td>${fa(price)}</td><td>${time.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!)}</td>` +
      `<td>۰</td><td>${fa(price - 10)}</td><td>${tp === null ? "—" : fa(tp)}</td><td>${sl === null ? "—" : fa(sl)}</td>` +
      `<td><button aria-label="ویرایش"><svg></svg></button></td><td><button class="synthetic-lock"><svg></svg></button></td>`;
    const row = { side, qty, tp, sl, price, time, el: tr };
    tr.querySelector("button.synthetic-lock")!.addEventListener("click", () => {
      r.clicks["close-row"] = (r.clicks["close-row"] ?? 0) + 1;
      setTimeout(() => {
        r.rows = r.rows.filter((x) => x !== row);
        render();
      }, delay);
    });
    r.rows.push(row);
    render();
  };
  r.addManual = add;
  const card = orderCard(doc);
  const num = (label: string) => {
    const v = inputOf(doc, label).value.trim();
    return v === "" ? null : Number(v);
  };
  const onClick = (ev: Event) => {
    const b = (ev.target as Element).closest("button");
    if (!b || !card.contains(b)) return;
    const t = (b.textContent ?? "").trim();
    if (t !== "خرید" && t !== "فروش") return;
    const side = t === "خرید" ? "BUY" : "SELL";
    r.clicks[side.toLowerCase()] = (r.clicks[side.toLowerCase()] ?? 0) + 1;
    const qty = num("حجم");
    const tp = num("حد سود");
    const sl = num("حد ضرر");
    if (!qty) return;
    setTimeout(() => add(side, qty, tp, sl), delay);
  };
  doc.addEventListener("click", onClick, true);
  r.stop = () => doc.removeEventListener("click", onClick, true);
  return r;
}
