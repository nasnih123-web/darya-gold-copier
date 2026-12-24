/**
 * Master-side change detection between two snapshots of the three tables.
 *
 * Rules (docs/PHASE2_ARCHITECTURE.fa.md §3):
 *  - The site shows no row id. Identity = fingerprint (side|origin|qty|price|time). Live columns
 *    (سود/زیان, قیمت حراج) are not part of identity. TP/SL change on the same identity ⇒ SLTP_CHANGED.
 *  - Duplicate fingerprints inside one snapshot ⇒ AMBIGUOUS (never guessed).
 *  - OPEN / CLOSE / SLTP events come ONLY from «معاملات باز».
 *  - A position that disappeared is "CLOSE_PENDING_CONFIRMATION" until a matching NEW row appears in
 *    «تاریخچه» (same side, مقدار, قیمت ورود = قیمت, زمان ورود = زمان) ⇒ confirmed close.
 *  - «تاریخچه» never produces an open.
 *  - Pending order removed + new open position with same side/qty/TP/SL ⇒ ORDER_FILLED (no new OPEN).
 */
import type { ClosedTrade, OpenPosition, PendingOrder } from "./tables";

export function positionKey(p: Pick<OpenPosition, "side" | "origin" | "qty" | "price" | "time">): string {
  return `${p.side}|${p.origin}|${p.qty}|${p.price}|${p.time}`;
}
export function orderKey(o: PendingOrder): string {
  return `${o.side}|${o.qty}|${o.price}|${o.time}`;
}
export function historyKey(h: ClosedTrade): string {
  return `${h.side}|${h.qty}|${h.entryPrice}|${h.entryTime}|${h.exitPrice}|${h.exitTime}`;
}

export interface MasterSnapshot {
  open: OpenPosition[];
  orders: PendingOrder[];
  /** null when the «تاریخچه» tab is not currently readable (e.g. another tab is shown). */
  history: ClosedTrade[] | null;
}

export type DetectedChange =
  | { type: "TRADE_OPENED"; position: OpenPosition }
  | { type: "SLTP_CHANGED"; position: OpenPosition; before: { tp: number | null; sl: number | null } }
  | { type: "CLOSE_PENDING_CONFIRMATION"; position: OpenPosition }
  | { type: "ORDER_PLACED"; order: PendingOrder }
  | { type: "ORDER_CANCELLED"; order: PendingOrder }
  | { type: "ORDER_FILLED"; order: PendingOrder; position: OpenPosition }
  | { type: "AMBIGUOUS"; table: "OPEN_TRADES" | "ORDERS"; key: string };

function indexUnique<T>(rows: T[], key: (r: T) => string): { map: Map<string, T>; dups: string[] } {
  const map = new Map<string, T>();
  const dups: string[] = [];
  for (const r of rows) {
    const k = key(r);
    if (map.has(k)) dups.push(k);
    else map.set(k, r);
  }
  return { map, dups };
}

const sameLevels = (a: { tp: number | null; sl: number | null }, b: { tp: number | null; sl: number | null }) => a.tp === b.tp && a.sl === b.sl;

export function detectChanges(prev: MasterSnapshot, next: MasterSnapshot): DetectedChange[] {
  const out: DetectedChange[] = [];
  const P = indexUnique(prev.open, positionKey);
  const N = indexUnique(next.open, positionKey);
  const PO = indexUnique(prev.orders, orderKey);
  const NO = indexUnique(next.orders, orderKey);
  const ambiguous = new Set<string>();
  for (const k of [...P.dups, ...N.dups]) {
    ambiguous.add(k);
    out.push({ type: "AMBIGUOUS", table: "OPEN_TRADES", key: k });
  }
  for (const k of [...PO.dups, ...NO.dups]) out.push({ type: "AMBIGUOUS", table: "ORDERS", key: k });
  const ambiguousOrders = new Set([...PO.dups, ...NO.dups]);

  const removedOrders = [...PO.map].filter(([k]) => !NO.map.has(k) && !ambiguousOrders.has(k)).map(([, o]) => o);
  const addedOrders = [...NO.map].filter(([k]) => !PO.map.has(k) && !ambiguousOrders.has(k)).map(([, o]) => o);
  const newPositions = [...N.map].filter(([k]) => !P.map.has(k) && !ambiguous.has(k)).map(([, p]) => p);

  // Pending order → open position (fill). Match on side + qty + TP + SL; exactly one candidate each way, else ambiguous.
  const consumedOrders = new Set<PendingOrder>();
  const filledPositions = new Set<OpenPosition>();
  for (const pos of newPositions) {
    const cands = removedOrders.filter((o) => !consumedOrders.has(o) && o.side === pos.side && o.qty === pos.qty && sameLevels(o, pos));
    if (cands.length === 1) {
      consumedOrders.add(cands[0]!);
      filledPositions.add(pos);
      out.push({ type: "ORDER_FILLED", order: cands[0]!, position: pos });
    } else if (cands.length > 1) {
      filledPositions.add(pos);
      out.push({ type: "AMBIGUOUS", table: "ORDERS", key: positionKey(pos) });
    }
  }
  for (const o of addedOrders) out.push({ type: "ORDER_PLACED", order: o });
  for (const o of removedOrders) if (!consumedOrders.has(o)) out.push({ type: "ORDER_CANCELLED", order: o });

  for (const pos of newPositions) if (!filledPositions.has(pos)) out.push({ type: "TRADE_OPENED", position: pos });
  for (const [k, before] of P.map) {
    if (ambiguous.has(k)) continue;
    const after = N.map.get(k);
    if (!after) out.push({ type: "CLOSE_PENDING_CONFIRMATION", position: before });
    else if (!sameLevels(before, after)) out.push({ type: "SLTP_CHANGED", position: after, before: { tp: before.tp, sl: before.sl } });
  }
  return out;
}

export type CloseConfirmation =
  | { status: "CONFIRMED"; closed: ClosedTrade }
  | { status: "NOT_YET" }
  | { status: "AMBIGUOUS"; candidates: number }
  | { status: "HISTORY_UNREADABLE" };

/**
 * Confirm a close: the position must have a NEW row in «تاریخچه» (absent in the baseline history)
 * with same side, مقدار, قیمت ورود = قیمت, زمان ورود = زمان.
 */
export function confirmClose(position: OpenPosition, historyBefore: ClosedTrade[] | null, historyAfter: ClosedTrade[] | null): CloseConfirmation {
  if (!historyBefore || !historyAfter) return { status: "HISTORY_UNREADABLE" };
  const seen = new Map<string, number>();
  for (const h of historyBefore) seen.set(historyKey(h), (seen.get(historyKey(h)) ?? 0) + 1);
  const fresh: ClosedTrade[] = [];
  for (const h of historyAfter) {
    const k = historyKey(h);
    const n = seen.get(k) ?? 0;
    if (n > 0) seen.set(k, n - 1);
    else fresh.push(h);
  }
  const m = fresh.filter((h) => h.side === position.side && h.qty === position.qty && h.entryPrice === position.price && h.entryTime === position.time);
  if (m.length === 1) return { status: "CONFIRMED", closed: m[0]! };
  if (m.length > 1) return { status: "AMBIGUOUS", candidates: m.length };
  return { status: "NOT_YET" };
}
