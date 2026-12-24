import { describe, expect, it } from "vitest";
import { identifyTable, parseHistory, parseOpenTrades, parseOrders } from "../src/tables";
import * as H from "./fixtures/history";

describe("«تاریخچه» (closed trades — confirmation only)", () => {
  it("demo (7 columns) and real (8, with «اشتراک گذاری») are both identified", () => {
    expect(identifyTable(H.DEMO_HEADERS)).toEqual({ kind: "HISTORY", variant: "DEMO" });
    expect(identifyTable(H.REAL_HEADERS)).toEqual({ kind: "HISTORY", variant: "REAL" });
  });
  it("parses the single-string kind «خرید سریع» / «فروش سریع»", () => {
    const r = parseHistory(H.REAL_TWO_ROWS);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.variant).toBe("REAL");
    expect(r.rows[0]).toEqual({ side: "SELL", origin: "MARKET", qty: 1, entryPrice: 53350, entryTime: "11:02:33", exitPrice: 53310, exitTime: "11:20:00", pnlToman: 920000 });
    expect(r.rows[1]!.side).toBe("BUY");
  });
  it("recognises the demo empty state", () => {
    expect(parseHistory(H.DEMO_EMPTY)).toEqual({ ok: true, rows: [], variant: "DEMO" });
  });
  it("rejects a demo-width row under real headers", () => {
    const bad = { headers: H.REAL_HEADERS, rows: H.DEMO_CLOSED_OWNER_ROW.rows };
    expect(parseHistory(bad)).toMatchObject({ ok: false, reason: "CELL_COUNT" });
  });
  it("is never parsed as live positions or orders", () => {
    expect(parseOpenTrades(H.REAL_TWO_ROWS).ok).toBe(false);
    expect(parseOrders(H.REAL_TWO_ROWS).ok).toBe(false);
  });
});
