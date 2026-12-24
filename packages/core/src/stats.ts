/**
 * One record per copied trade (IndexedDB store `trades`, key correlationId) and the statistics computed
 * from them. Statistics use only recorded timestamps; a missing stamp is a missing sample, never filled in.
 */
import { summarize, type LatencySummary } from "./latency";
import type { Side } from "./tables";
import type { CommandStatus, Market, Stamps } from "./wire";

export type SlaveLeg = "PENDING" | "OPEN" | "CLOSED" | "FAILED" | "UNKNOWN" | "CLOSED_EXTERNALLY";
export type MasterLeg = "OPEN" | "CLOSE_SENT" | "CLOSED";
export type MatchState = "MATCHED" | "PENDING" | "DIVERGED";

export interface TradeRecord {
  correlationId: string;
  sessionId: string;
  market: Market;
  side: Side;
  qty: number;
  tp: number | null;
  sl: number | null;
  masterPrice: number;
  masterTime: string;
  masterLeg: MasterLeg;
  masterExitPrice?: number;
  slaveLeg: SlaveLeg;
  slavePrice?: number;
  slaveTime?: string;
  /** Key of the slave row created by the copier (slave side only). */
  slaveKey?: string;
  slaveExitPrice?: number;
  openStatus?: CommandStatus;
  closeStatus?: CommandStatus;
  open: Stamps;
  close?: Stamps;
  detail?: string;
  createdAt: number;
  updatedAt: number;
}

export function matchState(t: Pick<TradeRecord, "masterLeg" | "slaveLeg">): MatchState {
  if (t.slaveLeg === "PENDING") return "PENDING";
  if (t.masterLeg === "OPEN" && t.slaveLeg === "OPEN") return "MATCHED";
  if (t.masterLeg !== "OPEN" && (t.slaveLeg === "CLOSED" || t.slaveLeg === "CLOSED_EXTERNALLY")) return "MATCHED";
  if (t.masterLeg === "CLOSE_SENT" && t.slaveLeg === "OPEN") return "PENDING";
  return "DIVERGED";
}

const seg = (a?: number, b?: number) => (a !== undefined && b !== undefined && b >= a ? b - a : undefined);

export interface CopierStats {
  copied: number;
  succeeded: number;
  failed: number;
  pending: number;
  diverged: number;
  openDetectToConfirm: LatencySummary;
  closeDetectToConfirm: LatencySummary;
  sendToReceive: LatencySummary;
  clickToConfirm: LatencySummary;
  /** Demo cycles with both the copied open and the copied close confirmed (real-market lock input). */
  demoCycles: number;
}

export function computeStats(trades: TradeRecord[]): CopierStats {
  const okOpen = (t: TradeRecord) => t.openStatus === "CONFIRMED";
  const okClose = (t: TradeRecord) => t.closeStatus === "CONFIRMED" || t.closeStatus === "CONFIRMED_ROW_GONE";
  const bad = (s?: CommandStatus) => s !== undefined && !["CONFIRMED", "CONFIRMED_ROW_GONE", "ALREADY_CLOSED", "DUPLICATE"].includes(s);
  const openD: number[] = [];
  const closeD: number[] = [];
  const s2r: number[] = [];
  const c2c: number[] = [];
  const push = (arr: number[], v?: number) => v !== undefined && arr.push(v);
  for (const t of trades) {
    if (okOpen(t)) push(openD, seg(t.open.tDetect, t.open.tConfirm));
    if (t.close && okClose(t)) push(closeD, seg(t.close.tDetect, t.close.tConfirm));
    for (const s of [t.open, t.close]) {
      if (!s) continue;
      push(s2r, seg(s.tSend, s.tReceive));
      push(c2c, seg(s.tClick, s.tConfirm));
    }
  }
  return {
    copied: trades.filter(okOpen).length,
    succeeded: trades.filter(okOpen).length + trades.filter(okClose).length,
    failed: trades.filter((t) => bad(t.openStatus)).length + trades.filter((t) => bad(t.closeStatus)).length,
    pending: trades.filter((t) => matchState(t) === "PENDING").length,
    diverged: trades.filter((t) => matchState(t) === "DIVERGED").length,
    openDetectToConfirm: summarize(openD),
    closeDetectToConfirm: summarize(closeD),
    sendToReceive: summarize(s2r),
    clickToConfirm: summarize(c2c),
    demoCycles: trades.filter((t) => t.market === "DEMO" && okOpen(t) && okClose(t)).length,
  };
}
