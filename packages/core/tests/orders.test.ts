import { describe, expect, it } from "vitest";
import { identifyTable, parseHistory, parseOpenTrades, parseOrders } from "../src/tables";
import * as OR from "./fixtures/orders";

describe("«اوردرها» (pending orders)", () => {
  it("is identified by its exact header row", () => {
    expect(identifyTable(OR.HEADERS)).toEqual({ kind: "ORDERS" });
  });
  it("recognises the observed empty state", () => {
    expect(parseOrders(OR.EMPTY)).toEqual({ ok: true, rows: [] });
  });
  it("parses a (synthetic) pending buy order", () => {
    const r = parseOrders(OR.ONE_ORDER);
    expect(r).toEqual({ ok: true, rows: [{ side: "BUY", origin: "ORDER", qty: 2, price: 53300, time: "14:05:00", tp: 53700, sl: 53100 }] });
  });
  it("is not accepted by the other tables' parsers", () => {
    expect(parseOpenTrades(OR.ONE_ORDER).ok).toBe(false);
    expect(parseHistory(OR.ONE_ORDER).ok).toBe(false);
  });
});
