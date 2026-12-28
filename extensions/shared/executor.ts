/**
 * Slave page executor — the ONLY code in this product that writes into or clicks on a DaryaGold page.
 *
 * OPEN (market, «سریع» tab only):
 *   page identity (exact URL + title; real page only when the lock is open) → «معاملات باز» readable →
 *   form found, «سریع» selected → write «حجم» (exact), «حد سود», «حد ضرر» (value or empty) and read each
 *   back → pre-click multiset of rows → background persists EXECUTING (idempotency, before the click) →
 *   last look (halt flag, page, values, button still attached and not on the denylist) → ONE click on
 *   «خرید»/«فروش» → confirmation = exactly one NEW row with the same side/مقدار/حد سود/حد ضرر.
 * CLOSE: only the row whose key was recorded when the copier's own open was confirmed; the padlock button
 *   in that row's «بستن معامله» cell; ONE click → row gone (+ new «تاریخچه» row when that table is readable).
 * There is no retry anywhere in this file. Anything unexpected after a click ⇒ UNKNOWN / MISMATCH, and the
 * background halts the copier.
 */
import { positionKey } from "../../packages/core/src/detect";
import { confirmOpen, multiset } from "../../packages/core/src/slave-logic";
import { parseHistory } from "../../packages/core/src/tables";
import type { ClosedTrade } from "../../packages/core/src/tables";
import type { CloseCmd, OpenMarketCmd } from "../../packages/core/src/wire";
import { denyReason, isButtonLike, norm } from "./denylist";
import type { ExecResult } from "./messages";
import { inputValue, readOrderForm, readToasts, writeInput } from "./order-form";
import { readPage } from "./page-read";

export interface ExecutorDeps {
  doc: Document;
  win: Window;
  now: () => number;
  href: () => string;
  /** Asks the background to persist EXECUTING; resolves false when it refuses (halted, stopped, duplicate). */
  arm: (key: string, preKeys: Record<string, number>) => Promise<{ ok: boolean; reason?: string }>;
  clicked: (key: string, tClick: number) => void;
  isHalted: () => boolean;
  duplicateInstance: () => boolean;
}

const notSent = (detail: string): ExecResult => ({ status: "FAILED_NOT_SENT", detail });

function waitFor<T>(doc: Document, timeoutMs: number, check: () => T | null): Promise<T | null> {
  return new Promise((resolve) => {
    const first = check();
    if (first !== null) return resolve(first);
    let done = false;
    const finish = (v: T | null) => {
      if (done) return;
      done = true;
      obs.disconnect();
      clearTimeout(timer);
      resolve(v);
    };
    const obs = new MutationObserver(() => {
      const v = check();
      if (v !== null) finish(v);
    });
    obs.observe(doc.body, { subtree: true, childList: true, characterData: true, attributes: true });
    const timer = setTimeout(() => finish(check()), timeoutMs);
  });
}

export class Executor {
  clicks = 0;
  constructor(private readonly d: ExecutorDeps) {}

  private pageCheck(market: "DEMO" | "REAL", allowReal: boolean): string | null {
    if (this.d.duplicateInstance()) return "نسخهٔ دیگری از همین افزونه روی صفحه فعال است";
    if (this.d.win.top !== this.d.win) return "داخل iframe";
    const page = readPage(this.d.doc, this.d.href()).page;
    if (market === "DEMO" && page !== "DEMO_MAZANEH") return `صفحه دموی مظنه نیست (${page})`;
    if (market === "REAL" && (page !== "REAL_MAZANEH" || !allowReal)) return page === "REAL_MAZANEH" ? "بازار واقعی قفل است" : `صفحه بازار واقعی مظنه نیست (${page})`;
    return null;
  }

  private fire(el: HTMLElement): number {
    const t = this.d.now();
    this.clicks += 1;
    el.click();
    return t;
  }

  async open(cmd: OpenMarketCmd, confirmTimeoutMs: number, allowReal: boolean): Promise<ExecResult> {
    if (this.d.isHalted()) return notSent("توقف فعال است");
    const pc = this.pageCheck(cmd.market, allowReal);
    if (pc) return notSent(pc);
    if (!Number.isFinite(cmd.qty) || cmd.qty <= 0) return notSent("حجم نامعتبر");
    const read0 = readPage(this.d.doc, this.d.href());
    if (!read0.snap.readable.open) return notSent("جدول «معاملات باز» خوانده نمی‌شود (زبانهٔ «معاملات باز» را باز نگه دارید)");
    const form = readOrderForm(this.d.doc);
    if (!form) return notSent("کارت «ثبت سفارش» پیدا نشد");
    if (form.problems.length) return notSent(form.problems.join("؛ "));
    for (const [el, v, label] of [
      [form.volume!, cmd.qty, "حجم"],
      [form.tp!, cmd.tp, "حد سود"],
      [form.sl!, cmd.sl, "حد ضرر"],
    ] as const) {
      const err = writeInput(this.d.win, el, v, label);
      if (err) return notSent(err);
    }
    const preKeys = multiset(readPage(this.d.doc, this.d.href()).snap.open);
    const armed = await this.d.arm(cmd.idempotencyKey, preKeys);
    if (!armed.ok) return notSent(`پس‌زمینه اجازهٔ اجرا نداد: ${armed.reason ?? "?"}`);

    // Last look, immediately before the click. The form may have re-rendered: find it again.
    if (this.d.isHalted()) return notSent("توقف فعال است");
    const pc2 = this.pageCheck(cmd.market, allowReal);
    if (pc2) return notSent(pc2);
    const f2 = readOrderForm(this.d.doc);
    if (!f2 || f2.problems.length) return notSent(`فرم پیش از کلیک تغییر کرد: ${f2?.problems.join("؛ ") ?? "ناپیدا"}`);
    if (inputValue(f2.volume!) !== cmd.qty || inputValue(f2.tp!) !== cmd.tp || inputValue(f2.sl!) !== cmd.sl) return notSent("مقادیر فرم پیش از کلیک با فرمان یکی نیست");
    const btn = cmd.side === "BUY" ? f2.buy! : f2.sell!;
    if (!btn.isConnected || denyReason(btn) !== null) return notSent("دکمهٔ هدف معتبر نیست");
    if ((btn as HTMLButtonElement).disabled || btn.getAttribute("aria-disabled") === "true") return notSent(`دکمهٔ «${norm(btn.textContent)}» غیرفعال است`);

    const tClick = this.fire(btn);
    this.d.clicked(cmd.idempotencyKey, tClick);
    const spec = { side: cmd.side, qty: cmd.qty, tp: cmd.tp, sl: cmd.sl };
    const toasts = new Set<string>();
    const r = await waitFor(this.d.doc, confirmTimeoutMs, () => {
      for (const t of readToasts(this.d.doc)) toasts.add(t);
      const rd = readPage(this.d.doc, this.d.href());
      if (!rd.snap.readable.open) return null;
      const c = confirmOpen(spec, preKeys, rd.snap.open);
      return c.status === "NOT_YET" ? null : c;
    });
    const tConfirm = this.d.now();
    if (!r) {
      const msg = toasts.size ? ` — پیام سایت: «${[...toasts].join(" | ")}»` : " — پیام سایتی دیده نشد";
      return { status: "UNKNOWN", detail: `پس از کلیک، در ${confirmTimeoutMs} ms ردیف تازه‌ای در «معاملات باز» دیده نشد${msg}`, tClick };
    }
    if (r.status === "CONFIRMED") return { status: "CONFIRMED", slaveKey: r.key, slavePrice: r.row.price, slaveTime: r.row.time, tClick, tConfirm };
    const desc = r.rows.map((x) => `${x.side} ${x.qty} TP ${x.tp ?? "—"} SL ${x.sl ?? "—"}`).join("، ");
    return { status: "MISMATCH", detail: `ردیف تازه با فرمان نمی‌خواند یا مبهم است: ${desc}`, tClick, tConfirm };
  }

  async close(cmd: CloseCmd, slaveKey: string, confirmTimeoutMs: number, allowReal: boolean): Promise<ExecResult> {
    if (this.d.isHalted()) return notSent("توقف فعال است");
    const pc = this.pageCheck(cmd.market, allowReal);
    if (pc) return notSent(pc);
    const rd = readPage(this.d.doc, this.d.href());
    const t = rd.found.filter((f) => f.kind === "OPEN_TRADES");
    if (t.length !== 1 || !rd.snap.readable.open) return notSent("جدول «معاملات باز» خوانده نمی‌شود");
    const table = t[0]!;
    const idx = table.snapshot.headers.findIndex((h) => norm(h) === "بستن معامله");
    if (idx < 0) return notSent("ستون «بستن معامله» پیدا نشد");
    const rowsWithKey = rd.snap.open.map((p, i) => ({ p, i })).filter((x) => positionKey(x.p) === slaveKey);
    if (rowsWithKey.length === 0) return { status: "ALREADY_CLOSED", detail: "ردیف کپی در Firefox دیگر وجود ندارد (احتمالاً حد سود/ضرر یا تسویهٔ سایت)" };
    if (rowsWithKey.length > 1) return notSent("دو ردیف با مشخصات یکسان؛ ردیف کپی قطعی نیست");
    const rowEl = table.rowEls[rowsWithKey[0]!.i];
    const cells = rowEl ? Array.from(rowEl.children).filter((c) => c.matches("td,th")) : [];
    const cell = cells[idx];
    if (!rowEl || cells.length !== table.snapshot.headers.length || !cell) return notSent("ساختار ردیف با سرستون نمی‌خواند");
    const btns = [cell, ...Array.from(cell.querySelectorAll("*"))].filter((e) => isButtonLike(e) && !e.closest("[data-dgsc-owned]"));
    if (btns.length !== 1) return notSent(`در ستون «بستن معامله» ${btns.length} دکمه هست (باید دقیقاً یکی باشد)`);
    const btn = btns[0] as HTMLElement;
    const text = norm(btn.textContent);
    if (text !== "" && !/^بستن( معامله)?$/.test(text)) return notSent(`متن دکمهٔ ستون بستن «${text.slice(0, 20)}» است`);
    if (denyReason(btn) !== null) return notSent("دکمه در فهرست ممنوع است");
    const historyBefore = rd.snap.history;
    const position = rowsWithKey[0]!.p;

    const armed = await this.d.arm(cmd.idempotencyKey, multiset(rd.snap.open));
    if (!armed.ok) return notSent(`پس‌زمینه اجازهٔ اجرا نداد: ${armed.reason ?? "?"}`);
    if (this.d.isHalted()) return notSent("توقف فعال است");
    if (this.pageCheck(cmd.market, allowReal)) return notSent("صفحه پیش از کلیک تغییر کرد");
    if (!btn.isConnected || !rowEl.isConnected) return notSent("ردیف پیش از کلیک تغییر کرد");

    const tClick = this.fire(btn);
    this.d.clicked(cmd.idempotencyKey, tClick);
    const gone = await waitFor(this.d.doc, confirmTimeoutMs, () => {
      const r = readPage(this.d.doc, this.d.href());
      if (!r.snap.readable.open) return null;
      return r.snap.open.some((p) => positionKey(p) === slaveKey) ? null : true;
    });
    if (!gone) return { status: "UNKNOWN", detail: `پس از کلیک «بستن معامله»، ردیف در ${confirmTimeoutMs} ms حذف نشد`, tClick };
    const tGone = this.d.now();
    // «تاریخچه» confirmation when that table is readable (confirm-only).
    const fromHistory = (h: ClosedTrade[]) => {
      const before = new Map<string, number>();
      for (const x of historyBefore ?? []) before.set(JSON.stringify(x), (before.get(JSON.stringify(x)) ?? 0) + 1);
      return h.filter((x) => {
        const k = JSON.stringify(x);
        const n = before.get(k) ?? 0;
        if (n > 0) {
          before.set(k, n - 1);
          return false;
        }
        return x.side === position.side && x.qty === position.qty && x.entryPrice === position.price && x.entryTime === position.time;
      });
    };
    if (historyBefore !== null) {
      const hit = await waitFor(this.d.doc, Math.min(3000, confirmTimeoutMs), () => {
        const ht = readPage(this.d.doc, this.d.href()).found.find((f) => f.kind === "HISTORY");
        const ph = ht ? parseHistory(ht.snapshot) : null;
        if (!ph || !ph.ok) return null;
        const m = fromHistory(ph.rows);
        return m.length === 1 ? m[0]! : null;
      });
      if (hit) return { status: "CONFIRMED", exitPrice: hit.exitPrice, tClick, tConfirm: tGone };
    }
    return { status: "CONFIRMED_ROW_GONE", detail: "ردیف حذف شد؛ تأیید «تاریخچه» در دسترس نبود", tClick, tConfirm: tGone };
  }
}
