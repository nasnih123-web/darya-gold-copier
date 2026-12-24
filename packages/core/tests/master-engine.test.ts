import { describe, expect, it } from "vitest";
import { MasterEngine, type EngineSnapshot } from "../src/master-engine";
import type { ClosedTrade, OpenPosition, PendingOrder } from "../src/tables";
import { parseWireBody } from "../src/wire";

const pos = (o: Partial<OpenPosition> = {}): OpenPosition => ({ side: "BUY", origin: "MARKET", qty: 1, price: 53417, time: "13:44:12", tp: 70000, sl: 30000, pnl: 0, auctionPrice: null, ...o });
const order = (o: Partial<PendingOrder> = {}): PendingOrder => ({ side: "BUY", origin: "ORDER", qty: 1, price: 53300, time: "13:50:00", tp: 53700, sl: 53100, ...o });
const closed = (p: OpenPosition, exit = 53500): ClosedTrade => ({ side: p.side, origin: p.origin, qty: p.qty, entryPrice: p.price, entryTime: p.time, exitPrice: exit, exitTime: "14:00:00", pnlToman: 1 });
const snap = (open: OpenPosition[], orders: PendingOrder[] = [], history: ClosedTrade[] | null = null): EngineSnapshot => ({
  open,
  orders,
  history,
  readable: { open: true, orders: true, history: history !== null },
});
const SID = "11111111-1111-4111-8111-111111111111";

function armed(rows: OpenPosition[] = [pos()], hist: ClosedTrade[] | null = []) {
  const e = new MasterEngine();
  expect(e.arm(SID, "DEMO", snap(rows, [], hist)).ok).toBe(true);
  return e;
}

describe("MasterEngine — start policy", () => {
  it("baseline rows are never copied, and their close is not a command", () => {
    const e = armed([pos()]);
    expect(e.onSnapshot(snap([]), 1).commands).toEqual([]);
  });
  it("refuses to arm when «معاملات باز» is not readable", () => {
    const e = new MasterEngine();
    expect(e.arm(SID, "DEMO", { open: [], orders: [], history: null, readable: { open: false, orders: false, history: false } })).toEqual({ ok: false, reason: "MASTER_OPEN_TABLE_UNREADABLE" });
  });
  it("nothing is emitted before arming or after disarm", () => {
    const e = new MasterEngine();
    expect(e.onSnapshot(snap([pos({ time: "14:00:01" })]), 1).commands).toEqual([]);
    const a = armed([]);
    a.disarm();
    expect(a.onSnapshot(snap([pos({ time: "14:00:01" })]), 2).commands).toEqual([]);
  });
});

describe("MasterEngine — market open / close", () => {
  it("a new «سریع» row ⇒ one valid OPEN_MARKET with exact volume, TP, SL and timestamps", () => {
    const e = armed([]);
    const p = pos({ side: "SELL", qty: 2, price: 53392, time: "14:01:05", tp: 53000, sl: 53600 });
    const out = e.onSnapshot(snap([p]), 1000);
    expect(out.halt).toBeNull();
    expect(out.commands).toHaveLength(1);
    const c = out.commands[0]!;
    expect(c).toMatchObject({ action: "OPEN_MARKET", side: "SELL", qty: 2, tp: 53000, sl: 53600, masterPrice: 53392, masterTime: "14:01:05", market: "DEMO", sessionId: SID });
    expect(c.stamps).toEqual({ tEventSiteClock: "14:01:05", tDetect: 1000 });
    expect(parseWireBody(c)).not.toBeNull();
    // the same snapshot again (mutation noise) produces nothing
    expect(e.onSnapshot(snap([p]), 1001).commands).toEqual([]);
  });
  it("TP/SL absent stay null (never invented)", () => {
    const e = armed([]);
    const out = e.onSnapshot(snap([pos({ tp: null, sl: null, time: "14:02:00" })]), 1);
    expect(out.commands[0]).toMatchObject({ tp: null, sl: null });
  });
  it("closing a copied row ⇒ CLOSE with the same correlation id; history row later confirms on master", () => {
    const e = armed([], []);
    const p = pos({ time: "14:03:00" });
    const open = e.onSnapshot(snap([p], [], []), 1).commands[0]!;
    const out = e.onSnapshot(snap([], [], []), 2);
    expect(out.commands).toHaveLength(1);
    expect(out.commands[0]).toMatchObject({ action: "CLOSE", correlationId: open.correlationId, idempotencyKey: `${open.correlationId}:CLOSE:0` });
    const conf = e.onSnapshot(snap([], [], [closed(p, 53550)]), 3);
    expect(conf.events).toContainEqual(expect.objectContaining({ type: "MASTER_CLOSE_CONFIRMED", correlationId: open.correlationId }));
    expect(e.st.pendingCloses).toHaveLength(0);
  });
  it("row leaves «معاملات باز» and enters «تاریخچه» in the same render ⇒ confirmed at once", () => {
    const e = armed([], []);
    const p = pos({ time: "14:03:30" });
    const open = e.onSnapshot(snap([p], [], []), 1).commands[0]!;
    const out = e.onSnapshot(snap([], [], [closed(p)]), 2);
    expect(out.commands[0]).toMatchObject({ action: "CLOSE", correlationId: open.correlationId });
    expect(out.events).toContainEqual(expect.objectContaining({ type: "MASTER_CLOSE_CONFIRMED", correlationId: open.correlationId }));
  });
  it("history hidden at close time (other tab) ⇒ confirmed once history becomes readable with a new row", () => {
    const e = armed([], null);
    const p = pos({ time: "14:04:00" });
    e.onSnapshot(snap([p]), 1);
    e.onSnapshot(snap([]), 2); // close detected, history unreadable
    const old = closed(pos({ time: "09:00:00" }));
    e.onSnapshot({ open: [], orders: [], history: [old], readable: { open: false, orders: false, history: true } }, 3);
    const out = e.onSnapshot({ open: [], orders: [], history: [closed(p), old], readable: { open: false, orders: false, history: true } }, 4);
    expect(out.events.some((x) => x.type === "MASTER_CLOSE_CONFIRMED")).toBe(true);
  });
  it("switching tab (open table unreadable) is not a close", () => {
    const e = armed([]);
    const p = pos({ time: "14:05:00" });
    e.onSnapshot(snap([p]), 1);
    const out = e.onSnapshot({ open: [], orders: [], history: [], readable: { open: false, orders: false, history: true } }, 2);
    expect(out.commands).toEqual([]);
    expect(e.onSnapshot(snap([p]), 3).commands).toEqual([]);
  });
  it("two quick opens in one batch ⇒ two commands with distinct correlation ids", () => {
    const e = armed([]);
    const out = e.onSnapshot(snap([pos({ time: "14:06:00" }), pos({ time: "14:06:01", side: "SELL" })]), 1);
    expect(out.commands).toHaveLength(2);
    expect(new Set(out.commands.map((c) => c.correlationId)).size).toBe(2);
  });
});

describe("MasterEngine — not yet supported ⇒ halt, nothing sent", () => {
  it("new pending order (اوردر) halts", () => {
    const e = armed([]);
    const out = e.onSnapshot(snap([], [order()]), 1);
    expect(out.halt).toBe("UNSUPPORTED_ORDER");
    expect(out.commands).toEqual([]);
    expect(e.st.active).toBe(false);
    expect(e.onSnapshot(snap([pos({ time: "14:10:00" })], [order()]), 2).commands).toEqual([]);
  });
  it("TP/SL edit of a copied row halts; of a baseline row is ignored", () => {
    const base = pos({ time: "09:00:00" });
    const e = armed([base]);
    const p = pos({ time: "14:07:00" });
    e.onSnapshot(snap([base, p]), 1);
    expect(e.onSnapshot(snap([{ ...base, tp: 71000 }, p]), 2).halt).toBeNull();
    expect(e.onSnapshot(snap([{ ...base, tp: 71000 }, { ...p, sl: 31000 }]), 3).halt).toBe("UNSUPPORTED_EDIT");
  });
  it("a filled order / unknown origin halts", () => {
    const e = armed([]);
    expect(e.onSnapshot(snap([pos({ origin: "ORDER", time: "14:08:00" })]), 1).halt).toBe("UNSUPPORTED_ORIGIN");
  });
  it("identical duplicate rows halt and drop the batch's commands", () => {
    const e = armed([]);
    const d = pos({ time: "14:09:00" });
    const out = e.onSnapshot(snap([d, d, pos({ time: "14:09:01" })]), 1);
    expect(out.halt).toBe("AMBIGUOUS_ROWS");
    expect(out.commands).toEqual([]);
  });
});
