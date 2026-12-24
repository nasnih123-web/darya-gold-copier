/**
 * Slave (Firefox) decision core — pure functions used by the background and the page executor.
 *
 * Idempotency and "never blind repeat" (spec §6):
 *  - each idempotencyKey is executed at most once; the record is written EXECUTING (with the multiset of
 *    «معاملات باز» keys seen right before the click) BEFORE the click;
 *  - an OPEN is confirmed only by a NEW row (not in that pre-click multiset) with the same side, «مقدار»,
 *    «حد سود», «حد ضرر» and origin «سریع»;
 *  - after a restart, an EXECUTING record is reconciled against the real table with the same rule; it is
 *    never clicked again. Zero candidates ⇒ FAILED_NOT_EXECUTED, two or more ⇒ ambiguous ⇒ halt;
 *  - a CLOSE only ever targets the row recorded at open confirmation (its key). Manual Firefox rows are never
 *    in a link, so they can never be targeted.
 */
import { positionKey } from "./detect";
import type { OpenPosition } from "./tables";
import type { Settings } from "./settings";
import type { CommandStatus, Market, OpenMarketCmd } from "./wire";

export type Multiset = Record<string, number>;

export function multiset(rows: OpenPosition[]): Multiset {
  const m: Multiset = {};
  for (const r of rows) {
    const k = positionKey(r);
    m[k] = (m[k] ?? 0) + 1;
  }
  return m;
}

/** Rows of `after` not explained by `before` (multiset difference). */
export function newRows(before: Multiset, after: OpenPosition[]): OpenPosition[] {
  const left = { ...before };
  const out: OpenPosition[] = [];
  for (const r of after) {
    const k = positionKey(r);
    if ((left[k] ?? 0) > 0) left[k]! -= 1;
    else out.push(r);
  }
  return out;
}

export interface OpenSpec {
  side: OpenMarketCmd["side"];
  qty: number;
  tp: number | null;
  sl: number | null;
}

export type OpenConfirmation =
  | { status: "CONFIRMED"; row: OpenPosition; key: string }
  | { status: "NOT_YET" }
  | { status: "MISMATCH"; rows: OpenPosition[] }
  | { status: "AMBIGUOUS"; rows: OpenPosition[] };

const matches = (r: OpenPosition, s: OpenSpec) => r.side === s.side && r.qty === s.qty && r.tp === s.tp && r.sl === s.sl && r.origin === "MARKET";

export function confirmOpen(spec: OpenSpec, before: Multiset, after: OpenPosition[]): OpenConfirmation {
  const fresh = newRows(before, after);
  if (fresh.length === 0) return { status: "NOT_YET" };
  const m = fresh.filter((r) => matches(r, spec));
  if (m.length === 1 && fresh.length === 1) return { status: "CONFIRMED", row: m[0]!, key: positionKey(m[0]!) };
  if (m.length > 1) return { status: "AMBIGUOUS", rows: m };
  if (m.length === 1) return { status: "AMBIGUOUS", rows: fresh }; // another row appeared at the same moment (manual?) — do not decide
  return { status: "MISMATCH", rows: fresh };
}

/** Reconciliation of an EXECUTING open after a restart: never clicks again. */
export function reconcileOpen(spec: OpenSpec, preClick: Multiset, now: OpenPosition[], linkedKeys: Set<string>): { status: "CONFIRMED"; key: string; row: OpenPosition } | { status: "FAILED_NOT_EXECUTED" } | { status: "AMBIGUOUS" } {
  const fresh = newRows(preClick, now).filter((r) => !linkedKeys.has(positionKey(r)) && matches(r, spec));
  if (fresh.length === 1) return { status: "CONFIRMED", key: positionKey(fresh[0]!), row: fresh[0]! };
  if (fresh.length === 0) return { status: "FAILED_NOT_EXECUTED" };
  return { status: "AMBIGUOUS" };
}

export type RefuseCode = "NOT_ACTIVE" | "HALTED" | "SESSION" | "STALE" | "MARKET_MISMATCH" | "REAL_LOCKED" | "QTY_LIMIT" | "OPEN_LIMIT" | "PAGE_NOT_READY" | "BUSY";

export const REFUSE_FA: Record<RefuseCode, string> = {
  NOT_ACTIVE: "کپی در Firefox فعال نیست",
  HALTED: "Firefox در حالت توقف است",
  SESSION: "فرمان متعلق به جلسهٔ کپی دیگری است",
  STALE: "فرمان کهنه است (دیرتر از حد مجاز رسید)؛ برای جلوگیری از ورود با قیمت دیگر اجرا نشد",
  MARKET_MISMATCH: "بازار فرمان (دمو/واقعی) با صفحهٔ باز Firefox یکی نیست",
  REAL_LOCKED: "بازار واقعی در Firefox قفل است (مرحلهٔ ۷ راهنما)",
  QTY_LIMIT: "حجم از سقف تنظیم‌شده بیشتر است",
  OPEN_LIMIT: "تعداد معاملات کپی‌شدهٔ باز به سقف تنظیم‌شده رسیده است",
  PAGE_NOT_READY: "صفحهٔ DaryaGold در Firefox آماده نیست (جدول «معاملات باز» خوانده نمی‌شود)",
  BUSY: "فرمان دیگری در حال اجراست",
};

export interface SlaveGateInput {
  active: boolean;
  halted: boolean;
  sessionId: string | null;
  pageMarket: Market | null;
  pageReady: boolean;
  realUnlocked: boolean;
  linkedOpenCount: number;
  now: number;
  settings: Pick<Settings, "maxOpenAgeMs" | "maxQty" | "maxOpenCopies">;
}

/** Checks done by the background before a command reaches the page. Closes skip the age/limit checks. */
export function gateCommand(cmd: { action: "OPEN_MARKET" | "CLOSE"; sessionId: string; market: Market; qty?: number; stamps: { tDetect?: number } }, g: SlaveGateInput): RefuseCode | null {
  if (g.halted) return "HALTED";
  if (!g.active) return "NOT_ACTIVE";
  if (cmd.sessionId !== g.sessionId) return "SESSION";
  if (!g.pageReady || !g.pageMarket) return "PAGE_NOT_READY";
  if (cmd.market !== g.pageMarket) return "MARKET_MISMATCH";
  if (cmd.market === "REAL" && !g.realUnlocked) return "REAL_LOCKED";
  if (cmd.action === "OPEN_MARKET") {
    if (cmd.stamps.tDetect === undefined || g.now - cmd.stamps.tDetect > g.settings.maxOpenAgeMs) return "STALE";
    if (g.settings.maxQty > 0 && (cmd.qty ?? 0) > g.settings.maxQty) return "QTY_LIMIT";
    if (g.settings.maxOpenCopies > 0 && g.linkedOpenCount >= g.settings.maxOpenCopies) return "OPEN_LIMIT";
  }
  return null;
}

/**
 * Any outcome that leaves the two accounts different stops the slave until the user resets it
 * («توقف و هشدار در هر عدم تطبیق»). For an OPEN that is everything except CONFIRMED/DUPLICATE; for a CLOSE
 * the accounts still agree when the row was already gone or was never opened.
 */
export function haltsSlave(action: "OPEN_MARKET" | "CLOSE", status: CommandStatus): boolean {
  if (status === "DUPLICATE") return false;
  if (action === "OPEN_MARKET") return status !== "CONFIRMED";
  return !["CONFIRMED", "CONFIRMED_ROW_GONE", "ALREADY_CLOSED", "NO_LINK"].includes(status);
}
