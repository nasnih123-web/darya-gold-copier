import { describe, expect, it } from "vitest";
import { confirmOpen, gateCommand, haltsSlave, multiset, newRows, reconcileOpen, type SlaveGateInput } from "../src/slave-logic";
import { positionKey } from "../src/detect";
import type { OpenPosition } from "../src/tables";
import { computeStats, matchState, type TradeRecord } from "../src/stats";
import { normalizeSettings, DEFAULT_SETTINGS } from "../src/settings";
import { parseWireBody } from "../src/wire";

const pos = (o: Partial<OpenPosition> = {}): OpenPosition => ({ side: "BUY", origin: "MARKET", qty: 1, price: 53417, time: "13:44:12", tp: 70000, sl: 30000, pnl: 0, auctionPrice: null, ...o });
const spec = { side: "BUY" as const, qty: 1, tp: 70000, sl: 30000 };

describe("confirmOpen — only a NEW row with the exact spec", () => {
  const manual = pos({ time: "10:00:00" });
  const before = multiset([manual]);
  it("confirms the single new matching row", () => {
    const mine = pos({ time: "14:00:00", price: 53418 });
    const r = confirmOpen(spec, before, [manual, mine]);
    expect(r).toMatchObject({ status: "CONFIRMED", key: positionKey(mine) });
  });
  it("NOT_YET when nothing new; pre-existing identical-spec manual row is never taken", () => {
    expect(confirmOpen(spec, before, [manual])).toEqual({ status: "NOT_YET" });
  });
  it("MISMATCH when the new row has another volume / TP / SL", () => {
    expect(confirmOpen(spec, before, [manual, pos({ time: "14:00:00", qty: 2 })]).status).toBe("MISMATCH");
    expect(confirmOpen(spec, before, [manual, pos({ time: "14:00:00", tp: null })]).status).toBe("MISMATCH");
  });
  it("AMBIGUOUS when two new rows appear at once", () => {
    expect(confirmOpen(spec, before, [manual, pos({ time: "14:00:00" }), pos({ time: "14:00:01" })]).status).toBe("AMBIGUOUS");
    expect(confirmOpen(spec, before, [manual, pos({ time: "14:00:00" }), pos({ time: "14:00:01", side: "SELL" })]).status).toBe("AMBIGUOUS");
  });
  it("multiset: an existing duplicate key is consumed once", () => {
    expect(newRows(multiset([manual]), [manual, manual])).toHaveLength(1);
  });
});

describe("reconcileOpen after restart — never clicks again", () => {
  const pre = multiset([pos({ time: "10:00:00" })]);
  it("confirms the one unlinked new matching row", () => {
    const r = reconcileOpen(spec, pre, [pos({ time: "10:00:00" }), pos({ time: "14:00:00" })], new Set());
    expect(r.status).toBe("CONFIRMED");
  });
  it("FAILED_NOT_EXECUTED when no such row", () => {
    expect(reconcileOpen(spec, pre, [pos({ time: "10:00:00" })], new Set()).status).toBe("FAILED_NOT_EXECUTED");
  });
  it("ignores rows already linked to other copies; AMBIGUOUS when 2 candidates", () => {
    const a = pos({ time: "14:00:00" });
    const b = pos({ time: "14:00:05" });
    expect(reconcileOpen(spec, pre, [a, b], new Set([positionKey(a)])).status).toBe("CONFIRMED");
    expect(reconcileOpen(spec, pre, [a, b], new Set()).status).toBe("AMBIGUOUS");
  });
});

describe("gateCommand", () => {
  const g: SlaveGateInput = { active: true, halted: false, sessionId: "S", pageMarket: "DEMO", pageReady: true, realUnlocked: false, linkedOpenCount: 0, now: 10_000, settings: { maxOpenAgeMs: 5000, maxQty: 0, maxOpenCopies: 0 } };
  const open = { action: "OPEN_MARKET" as const, sessionId: "S", market: "DEMO" as const, qty: 1, stamps: { tDetect: 9_000 } };
  it("passes a fresh demo open", () => expect(gateCommand(open, g)).toBeNull());
  it("refuses in priority order", () => {
    expect(gateCommand(open, { ...g, halted: true })).toBe("HALTED");
    expect(gateCommand(open, { ...g, active: false })).toBe("NOT_ACTIVE");
    expect(gateCommand({ ...open, sessionId: "X" }, g)).toBe("SESSION");
    expect(gateCommand(open, { ...g, pageReady: false })).toBe("PAGE_NOT_READY");
    expect(gateCommand({ ...open, market: "REAL" }, g)).toBe("MARKET_MISMATCH");
    expect(gateCommand({ ...open, market: "REAL" }, { ...g, pageMarket: "REAL" })).toBe("REAL_LOCKED");
    expect(gateCommand({ ...open, market: "REAL" }, { ...g, pageMarket: "REAL", realUnlocked: true })).toBeNull();
    expect(gateCommand({ ...open, stamps: { tDetect: 4_000 } }, g)).toBe("STALE");
    expect(gateCommand({ ...open, stamps: {} }, g)).toBe("STALE");
    expect(gateCommand({ ...open, qty: 3 }, { ...g, settings: { ...g.settings, maxQty: 2 } })).toBe("QTY_LIMIT");
    expect(gateCommand(open, { ...g, linkedOpenCount: 2, settings: { ...g.settings, maxOpenCopies: 2 } })).toBe("OPEN_LIMIT");
  });
  it("a late CLOSE is still allowed (closing reduces exposure)", () => {
    expect(gateCommand({ action: "CLOSE", sessionId: "S", market: "DEMO", stamps: { tDetect: 0 } }, { ...g, linkedOpenCount: 9, settings: { ...g.settings, maxOpenCopies: 1 } })).toBeNull();
  });
});

describe("haltsSlave", () => {
  it("every non-confirmed open halts; consistent close outcomes do not", () => {
    expect(haltsSlave("OPEN_MARKET", "CONFIRMED")).toBe(false);
    for (const s of ["REFUSED", "FAILED_NOT_SENT", "UNKNOWN", "MISMATCH"] as const) expect(haltsSlave("OPEN_MARKET", s)).toBe(true);
    for (const s of ["CONFIRMED", "CONFIRMED_ROW_GONE", "ALREADY_CLOSED", "NO_LINK", "DUPLICATE"] as const) expect(haltsSlave("CLOSE", s)).toBe(false);
    expect(haltsSlave("CLOSE", "UNKNOWN")).toBe(true);
  });
});

describe("stats from recorded timings only", () => {
  const t = (o: Partial<TradeRecord>): TradeRecord => ({ correlationId: "c", sessionId: "s", market: "DEMO", side: "BUY", qty: 1, tp: null, sl: null, masterPrice: 1, masterTime: "", masterLeg: "OPEN", slaveLeg: "OPEN", open: {}, createdAt: 0, updatedAt: 0, ...o });
  it("median/P95/max and demo cycles", () => {
    const trades = [
      t({ openStatus: "CONFIRMED", open: { tDetect: 0, tSend: 1, tReceive: 3, tClick: 10, tConfirm: 400 }, masterLeg: "CLOSED", slaveLeg: "CLOSED", closeStatus: "CONFIRMED", close: { tDetect: 1000, tConfirm: 1300 } }),
      t({ openStatus: "CONFIRMED", open: { tDetect: 0, tConfirm: 500 } }),
      t({ openStatus: "UNKNOWN", slaveLeg: "UNKNOWN", open: { tDetect: 0 } }),
    ];
    const s = computeStats(trades);
    expect(s.copied).toBe(2);
    expect(s.failed).toBe(1);
    expect(s.openDetectToConfirm).toMatchObject({ count: 2, median: 450, p95: 500, max: 500 });
    expect(s.closeDetectToConfirm).toMatchObject({ count: 1, median: 300 });
    expect(s.sendToReceive).toMatchObject({ count: 1, median: 2 });
    expect(s.demoCycles).toBe(1);
    expect(s.diverged).toBe(1);
  });
  it("matchState", () => {
    expect(matchState({ masterLeg: "CLOSED", slaveLeg: "OPEN" })).toBe("DIVERGED");
    expect(matchState({ masterLeg: "CLOSE_SENT", slaveLeg: "OPEN" })).toBe("PENDING");
    expect(matchState({ masterLeg: "CLOSED", slaveLeg: "CLOSED_EXTERNALLY" })).toBe("MATCHED");
  });
});

describe("settings & wire validation", () => {
  it("clamps hand-edited values", () => {
    expect(normalizeSettings({ maxOpenAgeMs: 1, confirmTimeoutMs: 1e9, maxQty: -5, theme: "pink" })).toMatchObject({ maxOpenAgeMs: 1000, confirmTimeoutMs: 30000, maxQty: 0, theme: "dark" });
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });
  it("drops malformed bodies", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(parseWireBody({ kind: "cmd", v: 1, action: "OPEN_MARKET", sessionId: id, correlationId: id, idempotencyKey: `${id}:OPEN_MARKET:1`, eventId: id, market: "DEMO", side: "BUY", qty: 1, tp: null, sl: null, masterPrice: 1, masterTime: "", stamps: {} })).toBeNull();
    expect(parseWireBody({ kind: "cmd", v: 1, action: "OPEN_MARKET", sessionId: id, correlationId: id, idempotencyKey: `${id}:OPEN_MARKET:0`, eventId: id, market: "DEMO", side: "BUY", qty: 0, tp: null, sl: null, masterPrice: 1, masterTime: "", stamps: {} })).toBeNull();
    expect(parseWireBody({ kind: "ctl", op: "START", sessionId: id, at: 1 })).toBeNull(); // START needs market
    expect(parseWireBody({ kind: "ctl", op: "START", sessionId: id, market: "DEMO", at: 1 })).not.toBeNull();
    expect(parseWireBody({ kind: "evil" })).toBeNull();
  });
});
