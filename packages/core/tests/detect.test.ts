import { describe, expect, it } from "vitest";
import { confirmClose, detectChanges, type MasterSnapshot } from "../src/detect";
import { parseHistory, parseOpenTrades, parseOrders, type OpenPosition } from "../src/tables";
import * as OT from "./fixtures/open-trades";
import * as OR from "./fixtures/orders";
import * as H from "./fixtures/history";

const open = (t: Parameters<typeof parseOpenTrades>[0]) => {
  const r = parseOpenTrades(t);
  if (!r.ok) throw new Error(r.reason);
  return r.rows;
};
const orders = (t: Parameters<typeof parseOrders>[0]) => {
  const r = parseOrders(t);
  if (!r.ok) throw new Error(r.reason);
  return r.rows;
};
const hist = (t: Parameters<typeof parseHistory>[0]) => {
  const r = parseHistory(t);
  if (!r.ok) throw new Error(r.reason);
  return r.rows;
};
const snap = (o: OpenPosition[], p = orders(OR.EMPTY), h: MasterSnapshot["history"] = hist(H.DEMO_EMPTY)): MasterSnapshot => ({ open: o, orders: p, history: h });

describe("detectChanges — events only from «معاملات باز» / «اوردرها»", () => {
  it("new live row ⇒ TRADE_OPENED", () => {
    const ch = detectChanges(snap(open(OT.EMPTY)), snap(open(OT.ONE_ROW)));
    expect(ch).toEqual([{ type: "TRADE_OPENED", position: open(OT.ONE_ROW)[0] }]);
  });
  it("live P/L and auction price changes are not events", () => {
    const moved = open(OT.ONE_ROW).map((p) => ({ ...p, pnl: 123, auctionPrice: 1 }));
    expect(detectChanges(snap(open(OT.ONE_ROW)), snap(moved))).toEqual([]);
  });
  it("TP/SL edit on the same row ⇒ SLTP_CHANGED with before values", () => {
    const edited = open(OT.ONE_ROW).map((p) => ({ ...p, tp: 60000 }));
    expect(detectChanges(snap(open(OT.ONE_ROW)), snap(edited))).toEqual([{ type: "SLTP_CHANGED", position: edited[0], before: { tp: 70000, sl: 30000 } }]);
  });
  it("row disappears ⇒ CLOSE_PENDING_CONFIRMATION (not a confirmed close yet)", () => {
    const ch = detectChanges(snap(open(OT.TWO_ROWS)), snap(open(OT.ONE_ROW)));
    expect(ch.map((c) => c.type)).toEqual(["CLOSE_PENDING_CONFIRMATION"]);
  });
  it("a new «تاریخچه» row alone never produces an open", () => {
    expect(detectChanges(snap(open(OT.EMPTY)), snap(open(OT.EMPTY), undefined, hist(H.REAL_TWO_ROWS)))).toEqual([]);
  });
  it("duplicate fingerprints ⇒ AMBIGUOUS, never guessed", () => {
    const row = open(OT.ONE_ROW)[0]!;
    const ch = detectChanges(snap([]), snap([row, { ...row }]));
    expect(ch).toEqual([{ type: "AMBIGUOUS", table: "OPEN_TRADES", key: "BUY|MARKET|1|53417|13:44:12" }]);
  });
  it("pending order placed / cancelled", () => {
    expect(detectChanges(snap([]), snap([], orders(OR.ONE_ORDER))).map((c) => c.type)).toEqual(["ORDER_PLACED"]);
    expect(detectChanges(snap([], orders(OR.ONE_ORDER)), snap([])).map((c) => c.type)).toEqual(["ORDER_CANCELLED"]);
  });
  it("order removed + matching new live row ⇒ ORDER_FILLED, no extra TRADE_OPENED", () => {
    const o = orders(OR.ONE_ORDER)[0]!;
    const filled: OpenPosition = { side: "BUY", origin: "ORDER", qty: 2, price: 53300, time: "14:09:41", tp: 53700, sl: 53100, pnl: 0, auctionPrice: null };
    const ch = detectChanges(snap([], [o]), snap([filled]));
    expect(ch).toEqual([{ type: "ORDER_FILLED", order: o, position: filled }]);
  });
});

describe("confirmClose — via a NEW matching «تاریخچه» row", () => {
  const pos = open(OT.ONE_ROW)[0]!;
  it("confirms when side, مقدار, قیمت ورود = قیمت and زمان ورود = زمان match", () => {
    const r = confirmClose(pos, hist(H.DEMO_EMPTY), hist(H.DEMO_CLOSED_OWNER_ROW));
    expect(r.status).toBe("CONFIRMED");
    expect(r.status === "CONFIRMED" && r.closed.exitPrice).toBe(53320);
  });
  it("an already-present history row does not confirm", () => {
    expect(confirmClose(pos, hist(H.DEMO_CLOSED_OWNER_ROW), hist(H.DEMO_CLOSED_OWNER_ROW)).status).toBe("NOT_YET");
  });
  it("different side or time does not confirm", () => {
    const other = { ...pos, side: "SELL" as const };
    expect(confirmClose(other, hist(H.DEMO_EMPTY), hist(H.DEMO_CLOSED_OWNER_ROW)).status).toBe("NOT_YET");
    expect(confirmClose({ ...pos, time: "13:44:13" }, hist(H.DEMO_EMPTY), hist(H.DEMO_CLOSED_OWNER_ROW)).status).toBe("NOT_YET");
  });
  it("unreadable history tab ⇒ HISTORY_UNREADABLE (no assumption)", () => {
    expect(confirmClose(pos, null, hist(H.DEMO_CLOSED_OWNER_ROW)).status).toBe("HISTORY_UNREADABLE");
  });
  it("two identical fresh rows ⇒ AMBIGUOUS", () => {
    const two = { ...H.DEMO_CLOSED_OWNER_ROW, rows: [...H.DEMO_CLOSED_OWNER_ROW.rows, ...H.DEMO_CLOSED_OWNER_ROW.rows] };
    expect(confirmClose(pos, hist(H.DEMO_EMPTY), hist(two))).toEqual({ status: "AMBIGUOUS", candidates: 2 });
  });
});
