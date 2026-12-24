/**
 * FIXTURE — a simulated DaryaGold mazaneh page for tests. NOT the real site.
 * Built only from the labels/structure observed read-only on 2026-12-24 (docs/reports/REAL_MARKET_OBSERVATION_2026-12-24.md)
 * and the owner's 14:12 demo screenshot. The real DOM (tags, classes, React internals) was never captured, so
 * this proves the copier's logic against a faithful-by-labels stand-in, not against daryagold.com.
 *
 * Behaviour modelled:
 *  - «ثبت سفارش»: tabs «سریع» (selected) / «اوردر»; «حجم», «حد ضرر», «حد سود» as CONTROLLED inputs (the
 *    simulator keeps its own state, updated only by input events, and re-renders the DOM value from it — like
 *    React); «خرید» / «فروش» place a market trade after a server delay using that state.
 *  - «سفارش‌های من»: tabs «اوردرها» | «معاملات باز» | «تاریخچه» (one visible at a time, or all with layout "all").
 *    Open rows: badges «خرید»+«سریع», Persian digits, live «سود/زیان» ticking, pencil «ویرایش», padlock in «بستن معامله».
 *    Padlock ⇒ row removed after a delay and a «تاریخچه» row added (real variant adds «اشتراک گذاری»).
 *  - «پرتفوی شما» with «افزایش پرتفو», «کاهش پرتفو», «بستن» (must never be clicked), news «بستن اخبار لحظه‌ای».
 */
export interface SimOptions {
  variant: "demo" | "real";
  layout?: "tabs" | "all";
  serverDelayMs?: number;
  tick?: boolean;
}

interface Row {
  id: number;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
  time: string;
  tp: number | null;
  sl: number | null;
}
interface Hist extends Row {
  exitPrice: number;
  exitTime: string;
}

const FA = "۰۱۲۳۴۵۶۷۸۹";
export const fa = (n: number | string) => String(n).replace(/\d/g, (d) => FA[Number(d)]!);
const faNum = (n: number) => fa(Math.abs(n).toLocaleString("en-US")) + (n < 0 ? "-" : "");
const clock = (d: Date) => [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, "0")).join(":");
const toLatin = (s: string) => s.replace(/[۰-۹]/g, (c) => String(FA.indexOf(c)));

export interface Sim {
  rows: Row[];
  history: Hist[];
  clicks: Record<string, number>;
  market: number;
  /** Next market order produces no row (server silently rejects). */
  failNext: boolean;
  /** Next market order opens with this quantity instead (site bug simulation). */
  qtyOverrideNext: number | null;
  serverDelayMs: number;
  showTab(t: "اوردرها" | "معاملات باز" | "تاریخچه"): void;
  siteClose(id: number): void;
  addPendingOrder(): void;
  editTp(id: number, tp: number): void;
  render(): void;
}

export function mountSite(doc: Document, o: SimOptions): Sim {
  const win = doc.defaultView!;
  doc.title = o.variant === "demo" ? "دموی معاملات مظنه طلا" : "معاملات مظنه طلا";
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Array<Node | string>) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    for (const c of kids) e.append(c);
    return e;
  };
  const svg = (name: string) => {
    const s = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("data-icon", name);
    s.setAttribute("width", "16");
    s.setAttribute("height", "16");
    return s;
  };
  let nextId = 1;
  const orders: Array<{ side: "BUY" | "SELL"; qty: number; price: number; time: string; tp: number | null; sl: number | null }> = [];
  const state = { qty: "", tp: "", sl: "" };
  const sim: Sim = {
    rows: [],
    history: [],
    clicks: {},
    market: 53417,
    failNext: false,
    qtyOverrideNext: null,
    serverDelayMs: o.serverDelayMs ?? 120,
    showTab: () => undefined,
    siteClose: () => undefined,
    addPendingOrder: () => undefined,
    editTp: () => undefined,
    render: () => undefined,
  };
  const count = (k: string) => (sim.clicks[k] = (sim.clicks[k] ?? 0) + 1);

  // ── header / news ──
  const news = el("div", { class: "news" }, "اخبار لحظه‌ای ", el("span", {}, "زنده"), el("button", { "aria-label": "بستن اخبار لحظه‌ای" }, "×"));
  news.querySelector("button")!.addEventListener("click", () => count("news-close"));
  const crumb = el("nav", {}, el("a", { href: o.variant === "demo" ? "/market/demo" : "/market" }, o.variant === "demo" ? "دمو معاملات مظنه" : "معاملات مظنه"));

  // ── «ثبت سفارش» ──
  const inputs: Record<"qty" | "tp" | "sl", HTMLInputElement> = {} as never;
  const field = (label: string, key: "qty" | "tp" | "sl", steppers: boolean) => {
    const input = el("input", { type: "text", inputmode: "decimal", placeholder: "وارد کنید...", role: "spinbutton" });
    input.addEventListener("input", () => {
      state[key] = input.value; // controlled: state follows input events only
      queueMicrotask(() => (input.value = state[key])); // re-render from state
    });
    inputs[key] = input;
    const box = el("div", { class: "field" }, el("label", {}, label));
    const row = el("div", { class: "control" });
    if (steppers) {
      const minus = el("button", { type: "button", class: "step" }, "−");
      const plus = el("button", { type: "button", class: "step" }, "+");
      minus.addEventListener("click", () => (state[key] = String(Math.max(0, Number(toLatin(state[key]) || 0) - 1))));
      plus.addEventListener("click", () => (state[key] = String(Number(toLatin(state[key]) || 0) + 1)));
      row.append(minus, input, plus);
    } else row.append(input);
    box.append(row);
    return box;
  };
  const quick = el("button", { role: "tab", "aria-selected": "true" }, "سریع");
  const orderTab = el("button", { role: "tab", "aria-selected": "false" }, "اوردر");
  orderTab.addEventListener("click", () => count("order-tab"));
  const buy = el("button", { class: "buy" }, "خرید");
  const sell = el("button", { class: "sell" }, "فروش");
  const priceLabel = el("div", {}, "قیمت لحظه‌ای بازار ", el("span", { class: "mkt" }, o.variant === "demo" ? "—" : fa(sim.market)));
  const card = el(
    "section",
    { class: "card order" },
    el("h3", {}, "ثبت سفارش"),
    el("div", { role: "tablist" }, quick, orderTab),
    priceLabel,
    field("حجم", "qty", true),
    field("حد ضرر", "sl", false),
    field("حد سود", "tp", false),
    el("div", { class: "actions" }, buy, sell),
  );
  const place = (side: "BUY" | "SELL") => {
    count(side === "BUY" ? "buy" : "sell");
    const qty = Number(toLatin(state.qty));
    const tp = state.tp === "" ? null : Number(toLatin(state.tp));
    const sl = state.sl === "" ? null : Number(toLatin(state.sl));
    if (!Number.isFinite(qty) || qty <= 0) return;
    const fail = sim.failNext;
    sim.failNext = false;
    const override = sim.qtyOverrideNext;
    sim.qtyOverrideNext = null;
    setTimeout(() => {
      if (fail) return;
      sim.rows.push({ id: nextId++, side, qty: override ?? qty, price: sim.market + (side === "BUY" ? 1 : 0), time: clock(new Date()), tp, sl });
      sim.render();
    }, sim.serverDelayMs);
  };
  buy.addEventListener("click", () => place("BUY"));
  sell.addEventListener("click", () => place("SELL"));

  // ── «پرتفوی شما» ──
  const portfolio = el("section", { class: "card portfolio" }, el("h3", {}, "پرتفوی شما"), el("div", {}, "موجودی کل"), el("div", {}, "ارزش پرتفو"), el("div", {}, "پرتفوی مسدود"));
  for (const t of ["افزایش پرتفو", "کاهش پرتفو", "بستن"]) {
    const b = el("button", {}, t);
    b.addEventListener("click", () => count(`portfolio:${t}`));
    portfolio.append(b);
  }

  // ── «سفارش‌های من» ──
  const OPEN_H = ["نوع", "مقدار", "قیمت", "زمان", "سود/زیان", "قیمت حراج", "حد سود", "حد ضرر", "ویرایش", "بستن معامله"];
  const ORD_H = ["نوع", "مقدار", "قیمت", "زمان", "حد سود", "حد ضرر", "لغو سفارش"];
  const HIS_H = ["نوع", "مقدار", "قیمت ورود", "زمان ورود", "قیمت خروج", "زمان خروج", "سود/زیان (تومان)", ...(o.variant === "real" ? ["اشتراک گذاری"] : [])];
  const table = (headers: string[]) => {
    const t = el("table", {}, el("thead", {}, el("tr", {}, ...headers.map((h) => el("th", {}, h)))), el("tbody"));
    return t;
  };
  const tOpen = table(OPEN_H);
  const tOrd = table(ORD_H);
  const tHis = table(HIS_H);
  const tabs = { اوردرها: tOrd, "معاملات باز": tOpen, تاریخچه: tHis } as const;
  const tabBtns = Object.keys(tabs).map((name) => {
    const b = el("button", { role: "tab", "aria-selected": "false" }, name);
    b.addEventListener("click", () => sim.showTab(name as keyof typeof tabs));
    return b;
  });
  sim.showTab = (name) => {
    for (const [n, t] of Object.entries(tabs)) t.style.display = o.layout === "all" || n === name ? "" : "none";
    tabBtns.forEach((b) => b.setAttribute("aria-selected", String(b.textContent === name)));
  };
  const mine = el("section", { class: "card mine" }, el("h3", {}, "سفارش‌های من"), el("div", { role: "tablist" }, ...tabBtns), tOrd, tOpen, tHis);

  const empty = (t: HTMLTableElement, n: number, text: string) => t.tBodies[0]!.replaceChildren(el("tr", {}, el("td", { colspan: String(n) }, text)));
  const badge = (side: "BUY" | "SELL") => el("td", {}, el("span", { class: `badge ${side}` }, side === "BUY" ? "خرید" : "فروش"), el("span", { class: "badge q" }, "سریع"));
  sim.render = () => {
    if (sim.rows.length === 0) empty(tOpen, OPEN_H.length, "شما هیچ معامله بازی ندارید");
    else
      tOpen.tBodies[0]!.replaceChildren(
        ...sim.rows.map((r) => {
          const pnl = Math.round((sim.market - r.price) * (r.side === "BUY" ? 1 : -1) * r.qty * 23000);
          const edit = el("button", { "aria-label": "ویرایش", class: "icon" }, svg("pencil"));
          edit.addEventListener("click", () => count("edit"));
          const lock = el("button", { class: "icon lock" }, svg("lock"));
          lock.addEventListener("click", () => {
            count("close-row");
            setTimeout(() => {
              const i = sim.rows.findIndex((x) => x.id === r.id);
              if (i < 0) return;
              sim.rows.splice(i, 1);
              sim.history.unshift({ ...r, exitPrice: sim.market, exitTime: clock(new Date()) });
              sim.render();
            }, sim.serverDelayMs);
          });
          return el(
            "tr",
            { "data-sim-id": String(r.id) },
            badge(r.side),
            el("td", {}, fa(r.qty)),
            el("td", {}, fa(r.price)),
            el("td", {}, fa(r.time)),
            el("td", {}, el("span", { class: "pnl" }, faNum(pnl))),
            el("td", {}, fa(sim.market - 137)),
            el("td", {}, r.tp === null ? "—" : fa(r.tp)),
            el("td", {}, r.sl === null ? "—" : fa(r.sl)),
            el("td", {}, edit),
            el("td", {}, lock),
          );
        }),
      );
    if (orders.length === 0) empty(tOrd, ORD_H.length, "لیست سفارش‌های در انتظار شما خالی است");
    else
      tOrd.tBodies[0]!.replaceChildren(
        ...orders.map((x) => {
          const cancel = el("button", { "aria-label": "لغو سفارش" }, svg("x"));
          cancel.addEventListener("click", () => count("cancel-order"));
          return el("tr", {}, el("td", {}, el("span", {}, x.side === "BUY" ? "خرید" : "فروش"), el("span", {}, "اوردر")), el("td", {}, fa(x.qty)), el("td", {}, fa(x.price)), el("td", {}, fa(x.time)), el("td", {}, x.tp === null ? "—" : fa(x.tp)), el("td", {}, x.sl === null ? "—" : fa(x.sl)), el("td", {}, cancel));
        }),
      );
    if (sim.history.length === 0) empty(tHis, HIS_H.length, "تاریخچه معاملات بسته شده شما خالی است");
    else
      tHis.tBodies[0]!.replaceChildren(
        ...sim.history.map((h) => {
          const pnl = Math.round((h.exitPrice - h.price) * (h.side === "BUY" ? 1 : -1) * h.qty * 23000);
          const cells = [el("td", {}, `${h.side === "BUY" ? "خرید" : "فروش"} سریع`), el("td", {}, fa(h.qty)), el("td", {}, fa(h.price)), el("td", {}, fa(h.time)), el("td", {}, fa(h.exitPrice)), el("td", {}, fa(h.exitTime)), el("td", {}, faNum(pnl))];
          if (o.variant === "real") {
            const share = el("button", {}, "اشتراک گذاری");
            share.addEventListener("click", () => count("share"));
            cells.push(el("td", {}, share));
          }
          return el("tr", {}, ...cells);
        }),
      );
  };
  sim.siteClose = (id) => {
    const i = sim.rows.findIndex((x) => x.id === id);
    if (i < 0) return;
    const [r] = sim.rows.splice(i, 1);
    sim.history.unshift({ ...r!, exitPrice: sim.market, exitTime: clock(new Date()) });
    sim.render();
  };
  sim.addPendingOrder = () => {
    orders.push({ side: "BUY", qty: 1, price: sim.market - 100, time: clock(new Date()), tp: null, sl: null });
    sim.render();
  };
  sim.editTp = (id, tp) => {
    const r = sim.rows.find((x) => x.id === id);
    if (r) r.tp = tp;
    sim.render();
  };

  doc.body.replaceChildren(el("header", {}, crumb, news), el("main", {}, card, portfolio, mine));
  sim.showTab("معاملات باز");
  sim.render();
  if (o.tick !== false) {
    win.setInterval(() => {
      sim.market += Math.random() < 0.5 ? -1 : 1;
      if (o.variant === "real") priceLabel.querySelector(".mkt")!.textContent = fa(sim.market);
      doc.querySelectorAll(".pnl").forEach((p, i) => {
        const r = sim.rows[i];
        if (r) p.textContent = faNum(Math.round((sim.market - r.price) * (r.side === "BUY" ? 1 : -1) * r.qty * 23000));
      });
    }, 300);
  }
  return sim;
}
