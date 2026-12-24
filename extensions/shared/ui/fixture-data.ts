/** FIXTURE view model — sample data for the clearly labelled demo mode (options.html?fixture=1). Not real. */
import { computeStats, type TradeRecord } from "../../../packages/core/src/stats";
import { DEFAULT_SETTINGS } from "../../../packages/core/src/settings";
import { PRODUCT_NAME, VERSION } from "../../../packages/core/src/constants";
import type { ViewModel } from "../runtime-base";
import type { Role } from "../../../packages/core/src/wire";

export function fixtureViewModel(role: Role): ViewModel {
  const now = Date.now();
  const t = (i: number, o: Partial<TradeRecord>): TradeRecord => ({
    correlationId: `0000000${i}-fixt-4000-8000-00000000000${i}`,
    sessionId: "fixture",
    market: "DEMO",
    side: "BUY",
    qty: 1,
    tp: 70000,
    sl: 30000,
    masterPrice: 53417,
    masterTime: "13:44:12",
    masterLeg: "OPEN",
    slaveLeg: "OPEN",
    slavePrice: 53418,
    slaveTime: "13:44:12",
    openStatus: "CONFIRMED",
    open: { tDetect: now - 60_000 * i, tSend: now - 60_000 * i + 2, tHostIn: now - 60_000 * i + 3, tHostOut: now - 60_000 * i + 4, tReceive: now - 60_000 * i + 5, tClick: now - 60_000 * i + 25, tConfirm: now - 60_000 * i + 400 + i * 13, tAck: now - 60_000 * i + 405 + i * 13 },
    createdAt: now - 60_000 * i,
    updatedAt: now - 60_000 * i,
    ...o,
  });
  const trades = [
    t(1, {}),
    t(2, { side: "SELL", qty: 2, masterPrice: 53392, slavePrice: 53392, tp: 53000, sl: 53600 }),
    t(3, { masterLeg: "CLOSED", slaveLeg: "CLOSED", closeStatus: "CONFIRMED", close: { tDetect: now - 100_000, tConfirm: now - 99_640 }, masterExitPrice: 53500, slaveExitPrice: 53499 }),
    t(4, { masterLeg: "CLOSED", slaveLeg: "OPEN", detail: "نمونهٔ عدم تطبیق (FIXTURE)" }),
  ];
  const account = (r: Role) => ({ role: r, page: "DEMO_MAZANEH" as const, tablesReadable: { open: true, orders: true, history: false }, openCount: 3, ordersCount: 0, linkedOpenCount: 2, parseErrors: [], duplicateInstance: false, at: now });
  return {
    product: PRODUCT_NAME,
    role,
    version: VERSION,
    fixture: true,
    copier: { state: "ACTIVE", sessionId: "fixture", market: "DEMO", startedAt: now - 3_600_000, halted: false, haltReason: null },
    transport: { host: "connected", peer: "up", link: { state: "UP", pipe: "\\\\.\\pipe\\dgsc-copier-S-1-5-21-FIXTURE", mode: "server", attempts: 1, peerPairing: "3f9a-1c0d" }, pairing: "3f9a-1c0d", error: null, hostVersion: "FIXTURE", rttMs: 1, label: "FIXTURE" },
    self: account(role),
    peer: { body: { kind: "hb", role: role === "MASTER" ? "SLAVE" : "MASTER", at: now, account: account(role === "MASTER" ? "SLAVE" : "MASTER"), copier: { state: "ACTIVE", sessionId: "fixture", halted: false, haltReason: null }, pairing: "3f9a-1c0d" }, receivedAt: now, fresh: true },
    canStart: { ok: false, reasons: ["کپی همین حالا فعال است"] },
    activeCopies: 2,
    pendingOrders: 0,
    lastLatencyMs: 413,
    lastOp: "کپی باز شد در Firefox (413 ms) — FIXTURE",
    alerts: [{ at: now - 50_000, level: "warn", code: "FIXTURE", text: "نمونهٔ هشدار (FIXTURE)" }],
    events: [{ at: now - 60_000, type: "ACK_OPEN_MARKET", text: "کپی باز شد در Firefox (413 ms) — FIXTURE" }],
    trades,
    stats: computeStats(trades),
    settings: DEFAULT_SETTINGS,
    onboarding: { state: { rulesDeclared: false, step7Phrase: "", accountsConfirmedAt: now }, steps: ["done", "done", "done", "done", "done", "current", "locked"], cycles: 1, minCycles: 3 },
    lock: { locked: true, reasons: ["عبارت تأیید مرحلهٔ ۷ تایپ نشده است"], permission: false },
  };
}
