/**
 * The three «سفارش‌های من» tables are DIFFERENT tables and are modelled separately:
 *
 *  - «معاملات باز»  (live positions)  — the ONLY source of OPEN / CLOSE / SL-TP-EDIT events.
 *  - «اوردرها»      (pending orders)  — source of ORDER_PLACED / ORDER_CANCELLED / ORDER_FILLED.
 *  - «تاریخچه»      (closed trades)   — used ONLY to CONFIRM a close and read exit price/time.
 *                                       Never an event source for opening anything. Its rows are
 *                                       clickable on the site — the extension never clicks them.
 *
 * Headers observed read-only on 2026-12-24 (demo + real), see docs/reports/REAL_MARKET_OBSERVATION_2026-12-24.md.
 * Input is a DOM-free snapshot (header texts + cell texts) so the parsers are testable without a browser.
 */
import { parseClock, parseFaNumber, parseOptionalLevel } from "./digits";

export const OPEN_TRADES_HEADERS = ["نوع", "مقدار", "قیمت", "زمان", "سود/زیان", "قیمت حراج", "حد سود", "حد ضرر", "ویرایش", "بستن معامله"] as const;
export const ORDERS_HEADERS = ["نوع", "مقدار", "قیمت", "زمان", "حد سود", "حد ضرر", "لغو سفارش"] as const;
export const HISTORY_HEADERS_DEMO = ["نوع", "مقدار", "قیمت ورود", "زمان ورود", "قیمت خروج", "زمان خروج", "سود/زیان (تومان)"] as const;
export const HISTORY_HEADERS_REAL = [...HISTORY_HEADERS_DEMO, "اشتراک گذاری"] as const;

export const EMPTY_TEXT = {
  OPEN_TRADES: "شما هیچ معامله بازی ندارید",
  ORDERS: "لیست سفارش‌های در انتظار شما خالی است",
  HISTORY: "تاریخچه معاملات بسته شده شما خالی است",
} as const;

export type TableKind = "OPEN_TRADES" | "ORDERS" | "HISTORY";
export type Side = "BUY" | "SELL";
/** «سریع» = market, «اوردر» = filled from a pending order. Anything else ⇒ UNKNOWN (kept, not guessed). */
export type Origin = "MARKET" | "ORDER" | "UNKNOWN";

export interface RowSnapshot {
  /** Visible text of each cell, in header order. */
  cells: string[];
  /** Badge texts inside the «نوع» cell when the site renders badges (open trades: «خرید» + «سریع»). */
  kindBadges?: string[];
}
export interface TableSnapshot {
  headers: string[];
  rows: RowSnapshot[];
}

export interface OpenPosition {
  side: Side;
  origin: Origin;
  qty: number;
  price: number;
  time: string; // HH:MM:SS as shown (site clock, 1 s resolution)
  tp: number | null;
  sl: number | null;
  pnl: number | null; // live, not part of identity
  auctionPrice: number | null; // «قیمت حراج», live, not part of identity
}
export interface PendingOrder {
  side: Side;
  origin: Origin;
  qty: number;
  price: number;
  time: string;
  tp: number | null;
  sl: number | null;
}
export interface ClosedTrade {
  side: Side;
  origin: Origin;
  qty: number;
  entryPrice: number;
  entryTime: string;
  exitPrice: number;
  exitTime: string;
  pnlToman: number | null;
}

export type ParseResult<T> =
  | { ok: true; rows: T[]; variant?: "DEMO" | "REAL" }
  | { ok: false; reason: string; rowIndex?: number };

const norm = (s: string) => s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
const sameHeaders = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((h, i) => norm(h) === norm(b[i] ?? ""));

/** Identify a table purely by its exact header row. Unknown header sets ⇒ null (never guessed). */
export function identifyTable(headers: string[]): { kind: TableKind; variant?: "DEMO" | "REAL" } | null {
  if (sameHeaders(headers, OPEN_TRADES_HEADERS)) return { kind: "OPEN_TRADES" };
  if (sameHeaders(headers, ORDERS_HEADERS)) return { kind: "ORDERS" };
  if (sameHeaders(headers, HISTORY_HEADERS_REAL)) return { kind: "HISTORY", variant: "REAL" };
  if (sameHeaders(headers, HISTORY_HEADERS_DEMO)) return { kind: "HISTORY", variant: "DEMO" };
  return null;
}

/** «خرید» + «سریع» (badges) or «خرید سریع» (one string, history) ⇒ side + origin. Both sides present ⇒ null. */
export function parseKind(text: string, badges?: string[]): { side: Side; origin: Origin } | null {
  const parts = (badges && badges.length ? badges : [text]).map(norm).join(" ");
  const buy = parts.includes("خرید");
  const sell = parts.includes("فروش");
  if (buy === sell) return null;
  const origin: Origin = parts.includes("سریع") ? "MARKET" : parts.includes("اوردر") ? "ORDER" : "UNKNOWN";
  return { side: buy ? "BUY" : "SELL", origin };
}

function isEmptyState(t: TableSnapshot, text: string): boolean {
  return t.rows.length === 1 && t.rows[0]!.cells.length <= 1 && norm(t.rows[0]!.cells[0] ?? "") === text;
}

export function parseOpenTrades(t: TableSnapshot): ParseResult<OpenPosition> {
  if (!sameHeaders(t.headers, OPEN_TRADES_HEADERS)) return { ok: false, reason: "HEADERS_MISMATCH" };
  if (isEmptyState(t, EMPTY_TEXT.OPEN_TRADES) || t.rows.length === 0) return { ok: true, rows: [] };
  const rows: OpenPosition[] = [];
  for (const [i, r] of t.rows.entries()) {
    if (r.cells.length !== OPEN_TRADES_HEADERS.length) return { ok: false, reason: "CELL_COUNT", rowIndex: i };
    const c = r.cells;
    const kind = parseKind(c[0]!, r.kindBadges);
    const qty = parseFaNumber(c[1]);
    const price = parseFaNumber(c[2]);
    const time = parseClock(c[3]);
    const tp = parseOptionalLevel(c[6]);
    const sl = parseOptionalLevel(c[7]);
    if (!kind) return { ok: false, reason: "KIND", rowIndex: i };
    if (qty === null || qty <= 0 || price === null || time === null) return { ok: false, reason: "VALUE", rowIndex: i };
    if (tp === undefined || sl === undefined) return { ok: false, reason: "TP_SL", rowIndex: i };
    rows.push({ ...kind, qty, price, time, tp, sl, pnl: parseFaNumber(c[4]), auctionPrice: parseFaNumber(c[5]) });
  }
  return { ok: true, rows };
}

/** «اوردرها». Shape of a real row is UNVERIFIED (only headers + empty state observed). */
export function parseOrders(t: TableSnapshot): ParseResult<PendingOrder> {
  if (!sameHeaders(t.headers, ORDERS_HEADERS)) return { ok: false, reason: "HEADERS_MISMATCH" };
  if (isEmptyState(t, EMPTY_TEXT.ORDERS) || t.rows.length === 0) return { ok: true, rows: [] };
  const rows: PendingOrder[] = [];
  for (const [i, r] of t.rows.entries()) {
    if (r.cells.length !== ORDERS_HEADERS.length) return { ok: false, reason: "CELL_COUNT", rowIndex: i };
    const c = r.cells;
    const kind = parseKind(c[0]!, r.kindBadges);
    const qty = parseFaNumber(c[1]);
    const price = parseFaNumber(c[2]);
    const time = parseClock(c[3]);
    const tp = parseOptionalLevel(c[4]);
    const sl = parseOptionalLevel(c[5]);
    if (!kind) return { ok: false, reason: "KIND", rowIndex: i };
    if (qty === null || qty <= 0 || price === null || time === null) return { ok: false, reason: "VALUE", rowIndex: i };
    if (tp === undefined || sl === undefined) return { ok: false, reason: "TP_SL", rowIndex: i };
    rows.push({ ...kind, qty, price, time, tp, sl });
  }
  return { ok: true, rows };
}

/** «تاریخچه» — demo (7 columns) or real (8, extra «اشتراک گذاری»). Confirmation only. */
export function parseHistory(t: TableSnapshot): ParseResult<ClosedTrade> {
  const id = identifyTable(t.headers);
  if (!id || id.kind !== "HISTORY") return { ok: false, reason: "HEADERS_MISMATCH" };
  const width = id.variant === "REAL" ? HISTORY_HEADERS_REAL.length : HISTORY_HEADERS_DEMO.length;
  if (isEmptyState(t, EMPTY_TEXT.HISTORY) || t.rows.length === 0) return { ok: true, rows: [], variant: id.variant };
  const rows: ClosedTrade[] = [];
  for (const [i, r] of t.rows.entries()) {
    if (r.cells.length !== width) return { ok: false, reason: "CELL_COUNT", rowIndex: i };
    const c = r.cells;
    const kind = parseKind(c[0]!, r.kindBadges);
    const qty = parseFaNumber(c[1]);
    const entryPrice = parseFaNumber(c[2]);
    const entryTime = parseClock(c[3]);
    const exitPrice = parseFaNumber(c[4]);
    const exitTime = parseClock(c[5]);
    if (!kind) return { ok: false, reason: "KIND", rowIndex: i };
    if (qty === null || entryPrice === null || entryTime === null || exitPrice === null || exitTime === null)
      return { ok: false, reason: "VALUE", rowIndex: i };
    rows.push({ ...kind, qty, entryPrice, entryTime, exitPrice, exitTime, pnlToman: parseFaNumber(c[6]) });
  }
  return { ok: true, rows, variant: id.variant };
}
