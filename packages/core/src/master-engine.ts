/**
 * Master (Chrome) decision core — pure and JSON-serialisable so the MV3 service worker can persist it.
 *
 * Start policy (spec §4): arm() records the current rows as the baseline. Baseline rows are never copied
 * and their later changes never produce commands. Only rows that appear after arming are copied.
 *
 * What it emits (Phase 4 scope):
 *  - new «معاملات باز» row with origin «سریع» ⇒ OPEN_MARKET command (new correlation id).
 *  - a copied row disappears ⇒ CLOSE command at once (latency), and the close is later CONFIRMED on the
 *    master side when a matching new «تاریخچه» row appears (confirm-only; history never opens anything).
 *  - «اوردرها» changes, a filled pending order, a TP/SL edit of a copied row, an ambiguous duplicate row
 *    or an unknown origin ⇒ HALT with an alert: pending orders, «ویرایش» and cancel are not calibrated yet
 *    («به‌زودی — نیاز به کالیبره»). Nothing is guessed and nothing is sent for them.
 */
import { confirmClose, detectChanges, positionKey, type MasterSnapshot } from "./detect";
import { idempotencyKey, newId } from "./ids";
import type { ClosedTrade, OpenPosition } from "./tables";
import type { CloseCmd, Market, OpenMarketCmd } from "./wire";

export interface EngineSnapshot extends MasterSnapshot {
  readable: { open: boolean; orders: boolean; history: boolean };
}

export interface PendingClose {
  correlationId: string;
  position: OpenPosition;
  historyBefore: ClosedTrade[] | null;
  detectedAt: number;
}

export interface MasterEngineState {
  sessionId: string | null;
  market: Market | null;
  active: boolean;
  baselineKeys: string[];
  prev: MasterSnapshot | null;
  /** Latest readable «تاریخچه» (the history tab may be hidden while «معاملات باز» is shown). */
  lastHistory: ClosedTrade[] | null;
  /** positionKey ⇒ correlationId, for rows opened after arming and copied. */
  links: Record<string, string>;
  pendingCloses: PendingClose[];
}

export type HaltCode = "UNSUPPORTED_ORDER" | "UNSUPPORTED_EDIT" | "UNSUPPORTED_ORIGIN" | "AMBIGUOUS_ROWS";

export const HALT_FA: Record<HaltCode, string> = {
  UNSUPPORTED_ORDER: "سفارش «اوردر» (در انتظار) در حساب اصلی دیده شد. کپی سفارش در انتظار، لغو و پرشدن آن هنوز کالیبره نشده (به‌زودی — نیاز به کالیبره)؛ کپی متوقف شد و در Firefox کاری انجام نشد.",
  UNSUPPORTED_EDIT: "حد سود/ضرر یک معاملهٔ کپی‌شده در حساب اصلی تغییر کرد. کپی «ویرایش» هنوز کالیبره نشده (به‌زودی — نیاز به کالیبره)؛ کپی متوقف شد. حد سود/ضرر معاملهٔ متناظر Firefox را خودتان بررسی کنید.",
  UNSUPPORTED_ORIGIN: "ردیف جدیدی در «معاملات باز» با نوعی غیر از «سریع» دیده شد (احتمالاً اوردر پرشده)؛ کپی متوقف شد.",
  AMBIGUOUS_ROWS: "دو ردیف کاملاً یکسان در جدول حساب اصلی دیده شد؛ تشخیص قطعی ممکن نیست و کپی متوقف شد.",
};

export type MasterEvent =
  | { type: "OPEN_DETECTED"; correlationId: string; position: OpenPosition; tDetect: number }
  | { type: "CLOSE_DETECTED"; correlationId: string; position: OpenPosition; tDetect: number }
  | { type: "MASTER_CLOSE_CONFIRMED"; correlationId: string; closed: ClosedTrade }
  | { type: "MASTER_CLOSE_AMBIGUOUS"; correlationId: string }
  | { type: "BASELINE_ROW_CHANGED"; key: string }
  | { type: "HALT"; code: HaltCode; detail: string };

export interface EngineOutput {
  commands: Array<OpenMarketCmd | CloseCmd>;
  events: MasterEvent[];
  halt: HaltCode | null;
}

export function initialEngineState(): MasterEngineState {
  return { sessionId: null, market: null, active: false, baselineKeys: [], prev: null, lastHistory: null, links: {}, pendingCloses: [] };
}

function effective(prev: MasterSnapshot | null, s: EngineSnapshot): MasterSnapshot {
  return {
    open: s.readable.open ? s.open : (prev?.open ?? []),
    orders: s.readable.orders ? s.orders : (prev?.orders ?? []),
    history: s.readable.history ? s.history : null,
  };
}

export class MasterEngine {
  constructor(public st: MasterEngineState = initialEngineState()) {}

  /** Record the baseline and start copying new rows. Requires «معاملات باز» to be readable. */
  arm(sessionId: string, market: Market, snap: EngineSnapshot): { ok: boolean; reason?: string } {
    if (!snap.readable.open) return { ok: false, reason: "MASTER_OPEN_TABLE_UNREADABLE" };
    const eff = effective(null, snap);
    this.st = {
      sessionId,
      market,
      active: true,
      baselineKeys: eff.open.map(positionKey),
      prev: eff,
      lastHistory: eff.history,
      links: {},
      pendingCloses: [],
    };
    return { ok: true };
  }

  /** Stop: no more commands. Links and pending close confirmations are kept for reporting. */
  disarm(): void {
    this.st.active = false;
  }

  onSnapshot(snap: EngineSnapshot, tDetect: number): EngineOutput {
    const out: EngineOutput = { commands: [], events: [], halt: null };
    const eff = effective(this.st.prev, snap);
    const prev = this.st.prev;
    const historyBefore = this.st.lastHistory;
    if (eff.history) this.st.lastHistory = eff.history;
    this.st.prev = eff;
    if (!prev || !this.st.sessionId) return out;

    if (this.st.active) this.applyChanges(prev, eff, historyBefore, tDetect, out);
    this.confirmCloses(eff, out);
    return out;
  }

  private applyChanges(prev: MasterSnapshot, eff: MasterSnapshot, historyBefore: ClosedTrade[] | null, tDetect: number, out: EngineOutput): void {

    const halt = (code: HaltCode) => {
      if (!out.halt) {
        out.halt = code;
        out.events.push({ type: "HALT", code, detail: HALT_FA[code] });
      }
    };
    const baseline = new Set(this.st.baselineKeys);
    const sessionId = this.st.sessionId!;
    const market = this.st.market ?? "DEMO";

    for (const c of detectChanges(prev, eff)) {
      switch (c.type) {
        case "TRADE_OPENED": {
          if (c.position.origin !== "MARKET") {
            halt("UNSUPPORTED_ORIGIN");
            break;
          }
          const correlationId = newId();
          const key = positionKey(c.position);
          this.st.links[key] = correlationId;
          out.events.push({ type: "OPEN_DETECTED", correlationId, position: c.position, tDetect });
          out.commands.push({
            kind: "cmd",
            v: 1,
            action: "OPEN_MARKET",
            sessionId,
            correlationId,
            idempotencyKey: idempotencyKey(correlationId, "OPEN_MARKET"),
            eventId: newId(),
            market,
            side: c.position.side,
            qty: c.position.qty,
            tp: c.position.tp,
            sl: c.position.sl,
            masterPrice: c.position.price,
            masterTime: c.position.time,
            stamps: { tEventSiteClock: c.position.time, tDetect },
          });
          break;
        }
        case "CLOSE_PENDING_CONFIRMATION": {
          const key = positionKey(c.position);
          const correlationId = this.st.links[key];
          if (!correlationId) {
            if (baseline.has(key)) out.events.push({ type: "BASELINE_ROW_CHANGED", key });
            break;
          }
          delete this.st.links[key];
          this.st.pendingCloses.push({ correlationId, position: c.position, historyBefore, detectedAt: tDetect });
          out.events.push({ type: "CLOSE_DETECTED", correlationId, position: c.position, tDetect });
          out.commands.push({
            kind: "cmd",
            v: 1,
            action: "CLOSE",
            sessionId,
            correlationId,
            idempotencyKey: idempotencyKey(correlationId, "CLOSE"),
            eventId: newId(),
            market,
            stamps: { tEventSiteClock: c.position.time, tDetect },
          });
          break;
        }
        case "SLTP_CHANGED": {
          const key = positionKey(c.position);
          if (this.st.links[key]) halt("UNSUPPORTED_EDIT");
          else out.events.push({ type: "BASELINE_ROW_CHANGED", key });
          break;
        }
        case "ORDER_PLACED":
        case "ORDER_FILLED":
          halt("UNSUPPORTED_ORDER");
          break;
        case "ORDER_CANCELLED":
          // A baseline order being cancelled does not concern the copier; a new one would already have halted.
          break;
        case "AMBIGUOUS":
          halt("AMBIGUOUS_ROWS");
          break;
      }
    }
    if (out.halt) {
      this.st.active = false;
      // Commands produced in the same batch as the halt are dropped: never act on a partially understood change.
      out.commands = [];
    }
  }

  /**
   * Master-side close confirmation from «تاریخچه» (runs after the changes of the same snapshot, so a row that
   * leaves «معاملات باز» and enters «تاریخچه» in one render is confirmed at once; also runs after a stop).
   */
  private confirmCloses(eff: MasterSnapshot, out: EngineOutput): void {
    if (eff.history) {
      this.st.pendingCloses = this.st.pendingCloses.filter((pc) => {
        const r = confirmClose(pc.position, pc.historyBefore, eff.history);
        if (r.status === "CONFIRMED") out.events.push({ type: "MASTER_CLOSE_CONFIRMED", correlationId: pc.correlationId, closed: r.closed });
        else if (r.status === "AMBIGUOUS") out.events.push({ type: "MASTER_CLOSE_AMBIGUOUS", correlationId: pc.correlationId });
        else if (r.status === "HISTORY_UNREADABLE" && pc.historyBefore === null) {
          pc.historyBefore = eff.history; // first readable history after the close: a later new row can still confirm it
          return true;
        } else return true;
        return false;
      });
    }
  }
}
