import { describe, expect, it } from "vitest";
import { identifyTable, parseHistory, parseOpenTrades, parseOrders } from "../src/tables";
import * as OT from "./fixtures/open-trades";

describe("«معاملات باز» (live positions)", () => {
  it("is identified by its exact header row", () => {
    expect(identifyTable(OT.HEADERS)).toEqual({ kind: "OPEN_TRADES" });
  });
  it("parses the owner's observed demo row (badges «خرید» + «سریع», Persian digits)", () => {
    const r = parseOpenTrades(OT.ONE_ROW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rows).toEqual([{ side: "BUY", origin: "MARKET", qty: 1, price: 53417, time: "13:44:12", tp: 70000, sl: 30000, pnl: -1909000, auctionPrice: 53280 }]);
  });
  it("recognises the empty state", () => {
    expect(parseOpenTrades(OT.EMPTY)).toEqual({ ok: true, rows: [] });
  });
  it("is not accepted by the other tables' parsers", () => {
    expect(parseOrders(OT.ONE_ROW).ok).toBe(false);
    expect(parseHistory(OT.ONE_ROW).ok).toBe(false);
  });
  it("fails closed on a changed header, wrong cell count, unreadable kind or value", () => {
    expect(parseOpenTrades({ ...OT.ONE_ROW, headers: OT.HEADERS.slice(0, 9) })).toEqual({ ok: false, reason: "HEADERS_MISMATCH" });
    expect(parseOpenTrades({ headers: OT.HEADERS, rows: [{ cells: OT.OWNER_ROW_2026_12_24.cells.slice(0, 9) }] })).toMatchObject({ ok: false, reason: "CELL_COUNT" });
    const noSide = { cells: ["سریع", ...OT.OWNER_ROW_2026_12_24.cells.slice(1)], kindBadges: ["سریع"] };
    expect(parseOpenTrades({ headers: OT.HEADERS, rows: [noSide] })).toMatchObject({ ok: false, reason: "KIND" });
    const badPrice = { cells: OT.OWNER_ROW_2026_12_24.cells.map((c, i) => (i === 2 ? "؟" : c)) };
    expect(parseOpenTrades({ headers: OT.HEADERS, rows: [badPrice] })).toMatchObject({ ok: false, reason: "VALUE" });
  });
  it("an empty TP cell means 'not set'", () => {
    const row = { cells: OT.OWNER_ROW_2026_12_24.cells.map((c, i) => (i === 6 ? "—" : c)), kindBadges: ["خرید", "سریع"] };
    const r = parseOpenTrades({ headers: OT.HEADERS, rows: [row] });
    expect(r.ok && r.rows[0]!.tp).toBeNull();
  });
});
