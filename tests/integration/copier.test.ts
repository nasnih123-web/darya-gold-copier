// @vitest-environment jsdom
/**
 * FIXTURE integration: MasterRuntime + SlaveRuntime + IndexedDB (fake-indexeddb) + in-memory transport,
 * with the SLAVE executor acting on the simulated DaryaGold page (tests/fixtures/site-sim.ts) in jsdom.
 * The master side is fed parsed snapshots directly (its DOM path is covered by the Playwright E2E).
 */
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountSite, type Sim } from "../fixtures/site-sim";
import { FixtureTransport, memKV, portPair } from "../harness/fixture-env";
import { CopierDB } from "../../extensions/shared/db";
import { MasterRuntime } from "../../extensions/shared/master-runtime";
import { SlaveRuntime } from "../../extensions/shared/slave-runtime";
import { runContent } from "../../extensions/shared/content-runtime";
import { Executor } from "../../extensions/shared/executor";
import type { BgEnv } from "../../extensions/shared/runtime-base";
import type { BgToPage, PageToBg } from "../../extensions/shared/messages";
import type { EngineSnapshot } from "../../packages/core/src/master-engine";
import type { OpenPosition } from "../../packages/core/src/tables";
import type { WireBody } from "../../packages/core/src/wire";

const DEMO = "https://daryagold.com/market/demo/mazaneh";
let dbSeq = 0;
const until = async (f: () => boolean | Promise<boolean>, ms = 6000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await f()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("timeout");
};

async function env(role: "MASTER" | "SLAVE", transport: FixtureTransport, local = memKV(), session = memKV()): Promise<BgEnv & { notes: string[] }> {
  const notes: string[] = [];
  return {
    role,
    fixture: true,
    now: () => Date.now(),
    local,
    session,
    db: await CopierDB.open(`dgsc-test-${role}-${++dbSeq}`),
    transport,
    notify: (_t, m) => notes.push(m),
    realPermission: async () => false,
    ensureRealContentScript: async () => undefined,
    changed: () => undefined,
    notes,
  };
}

const pos = (o: Partial<OpenPosition>): OpenPosition => ({ side: "BUY", origin: "MARKET", qty: 1, price: 53417, time: "14:00:00", tp: 70000, sl: 30000, pnl: 0, auctionPrice: null, ...o });
const snap = (open: OpenPosition[]): EngineSnapshot => ({ open, orders: [], history: null, readable: { open: true, orders: true, history: false } });

interface World {
  sim: Sim;
  master: MasterRuntime;
  slave: SlaveRuntime;
  mt: FixtureTransport;
  st: FixtureTransport;
  masterSnap: (open: OpenPosition[]) => Promise<void>;
  stopContent: () => void;
}

let world: World | null = null;

async function makeWorld(opts: { manualRows?: boolean } = {}): Promise<World> {
  const sim = mountSite(document, { variant: "demo", tick: false, serverDelayMs: 40 });
  if (opts.manualRows) {
    sim.rows.push({ id: 900, side: "BUY", qty: 1, price: 53000, time: "09:00:00", tp: 70000, sl: 30000 });
    sim.render();
  }
  const link: { mt?: FixtureTransport; st?: FixtureTransport } = {};
  const mt = new FixtureTransport("MASTER", (b, t) => setTimeout(() => link.st!.deliver(b, t), 1));
  const st = new FixtureTransport("SLAVE", (b, t) => setTimeout(() => link.mt!.deliver(b, t), 1));
  link.mt = mt;
  link.st = st;
  const master = new MasterRuntime(await env("MASTER", mt));
  const slave = new SlaveRuntime(await env("SLAVE", st));
  await master.init();
  await slave.init();
  await slave.saveSettings({ confirmTimeoutMs: 2000 });
  // slave page
  const [bgEnd, pageEnd] = portPair<PageToBg, BgToPage>();
  slave.attachPage(bgEnd);
  const content = runContent("SLAVE", pageEnd, { doc: document, win: window, now: () => Date.now(), href: () => DEMO }, (x) => new Executor(x));
  // master page (synthetic snapshots)
  const [mBg] = portPair<PageToBg, BgToPage>();
  master.attachPage(mBg);
  const masterSnap = async (open: OpenPosition[]) => master.onPageMessage({ type: "snapshot", page: "DEMO_MAZANEH", snap: snap(open), errors: [], duplicateInstance: false, tDetect: Date.now() });
  await masterSnap([]);
  await until(() => !!slave.page?.snap.readable.open);
  await master.sendHb();
  await slave.sendStatus();
  await until(() => master.peerFresh() && slave.peerFresh());
  world = { sim, master, slave, mt, st, masterSnap, stopContent: content.stop };
  return world;
}

async function startCopy(w: World) {
  const r = await w.master.start();
  expect(r).toEqual({ ok: true, reasons: [] });
  await until(() => w.master.p.state === "ACTIVE" && w.slave.p.state === "ACTIVE");
}

beforeEach(() => {
  document.documentElement.removeAttribute("data-dgsc-instance");
});
afterEach(() => {
  world?.master.dispose();
  world?.slave.dispose();
  world?.stopContent();
  world = null;
});

describe("FIXTURE copier — market open and close", () => {
  it("copies an open with exact volume/TP/SL, then the close; records latency; manual Firefox row untouched", async () => {
    const w = await makeWorld({ manualRows: true });
    await startCopy(w);
    expect(w.slave.p.baselineKeys).toHaveLength(1); // the manual row is baseline, never touched
    const mrow = pos({ side: "SELL", qty: 2, price: 53392, time: "14:01:05", tp: 53000, sl: 53600 });
    await w.masterSnap([mrow]);
    await until(() => w.sim.rows.length === 2);
    const copy = w.sim.rows.find((r) => r.id !== 900)!;
    expect(copy).toMatchObject({ side: "SELL", qty: 2, tp: 53000, sl: 53600 });
    expect(w.sim.clicks).toEqual({ sell: 1 });
    await until(async () => (await w.master.env.db.trades())[0]?.slaveLeg === "OPEN");
    const t = (await w.master.env.db.trades())[0]!;
    expect(t.openStatus).toBe("CONFIRMED");
    for (const k of ["tDetect", "tSend", "tHostIn", "tHostOut", "tReceive", "tClick", "tConfirm", "tAck"] as const) expect(t.open[k], k).toBeTypeOf("number");
    expect(t.open.tConfirm! - t.open.tDetect!).toBeGreaterThan(0);

    await w.masterSnap([]); // owner closed on Chrome
    await until(() => w.sim.rows.length === 1);
    expect(w.sim.rows[0]!.id).toBe(900); // manual row still there
    expect(w.sim.clicks["close-row"]).toBe(1);
    await until(async () => (await w.master.env.db.trades())[0]?.slaveLeg === "CLOSED");
    const vm = await w.master.viewModel();
    expect(vm.stats.copied).toBe(1);
    expect(vm.stats.demoCycles).toBe(1);
    expect(vm.stats.openDetectToConfirm.count).toBe(1);
    // denylisted controls were never touched
    for (const k of Object.keys(w.sim.clicks)) expect(["sell", "close-row"]).toContain(k);
  });

  it("duplicate command delivery ⇒ DUPLICATE, no second click", async () => {
    const w = await makeWorld();
    await startCopy(w);
    await w.masterSnap([pos({ time: "14:02:00" })]);
    await until(() => w.sim.rows.length === 1);
    await until(async () => (await w.master.env.db.trades())[0]?.slaveLeg === "OPEN");
    const cmd = w.mt.sent.find((b): b is Extract<WireBody, { kind: "cmd" }> => b.kind === "cmd")!;
    const acks: WireBody[] = [];
    w.mt.onDeliver((b) => acks.push(b as WireBody));
    w.st.deliver(cmd, Date.now()); // replayed by a broken relay
    await until(() => acks.some((a) => a.kind === "ack" && a.status === "DUPLICATE"));
    expect(w.sim.clicks.buy).toBe(1);
    expect(w.sim.rows).toHaveLength(1);
  });

  it("no row after the click ⇒ UNKNOWN, slave halts, next command refused, nothing retried", async () => {
    const w = await makeWorld();
    await startCopy(w);
    w.sim.failNext = true;
    await w.masterSnap([pos({ time: "14:03:00" })]);
    await until(() => w.slave.p.halted, 8000);
    expect(w.sim.clicks.buy).toBe(1);
    await until(async () => (await w.master.env.db.trades())[0]?.openStatus === "UNKNOWN");
    await until(() => w.master.p.state === "STOPPED");
    expect(w.sim.rows).toHaveLength(0);
    expect(w.sim.clicks.buy).toBe(1);
  });

  it("site opens a different volume ⇒ MISMATCH ⇒ halt", async () => {
    const w = await makeWorld();
    await startCopy(w);
    w.sim.qtyOverrideNext = 3;
    await w.masterSnap([pos({ time: "14:04:00" })]);
    await until(() => w.slave.p.halted);
    expect((await w.slave.env.db.trades())[0]?.openStatus).toBe("MISMATCH");
  });

  it("stale command (detected long ago) is refused, never executed late", async () => {
    const w = await makeWorld();
    await startCopy(w);
    await w.master.onPageMessage({ type: "snapshot", page: "DEMO_MAZANEH", snap: snap([pos({ time: "14:05:00" })]), errors: [], duplicateInstance: false, tDetect: Date.now() - 60_000 });
    await until(() => w.slave.p.halted);
    expect(w.sim.clicks.buy ?? 0).toBe(0);
    expect((await w.slave.env.db.trades())[0]?.detail).toMatch(/کهنه/);
  });

  it("emergency stop on Firefox ⇒ master stops; later opens are not sent", async () => {
    const w = await makeWorld();
    await startCopy(w);
    await w.slave.emergency();
    await until(() => w.master.p.state === "STOPPED");
    await w.masterSnap([pos({ time: "14:06:00" })]);
    await new Promise((r) => setTimeout(r, 200));
    expect(w.mt.sent.filter((b) => b.kind === "cmd")).toHaveLength(0);
    expect(w.sim.clicks.buy ?? 0).toBe(0);
  });

  it("«اوردر» tab selected on Firefox ⇒ FAILED_NOT_SENT (no click), halt", async () => {
    const w = await makeWorld();
    await startCopy(w);
    const [q, o] = Array.from(document.querySelectorAll("section.order [role=tab]"));
    q!.setAttribute("aria-selected", "false");
    o!.setAttribute("aria-selected", "true");
    await w.masterSnap([pos({ time: "14:07:00" })]);
    await until(() => w.slave.p.halted);
    expect(w.sim.clicks.buy ?? 0).toBe(0);
    expect((await w.slave.env.db.trades())[0]?.openStatus).toBe("FAILED_NOT_SENT");
  });

  it("pending order on master ⇒ halt, nothing sent («به‌زودی — نیاز به کالیبره»)", async () => {
    const w = await makeWorld();
    await startCopy(w);
    await w.master.onPageMessage({
      type: "snapshot",
      page: "DEMO_MAZANEH",
      snap: { open: [], orders: [{ side: "BUY", origin: "ORDER", qty: 1, price: 53000, time: "14:08:00", tp: null, sl: null }], history: null, readable: { open: true, orders: true, history: false } },
      errors: [],
      duplicateInstance: false,
      tDetect: Date.now(),
    });
    expect(w.master.p.state).toBe("STOPPED");
    expect(w.mt.sent.filter((b) => b.kind === "cmd")).toHaveLength(0);
    expect((await w.master.env.db.alerts())[0]?.code).toBe("UNSUPPORTED_ORDER");
  });

  it("copied row closed by the site (TP/SL) on Firefox ⇒ CLOSED_EXTERNALLY; master close ⇒ ALREADY_CLOSED, no click", async () => {
    const w = await makeWorld();
    await startCopy(w);
    await w.masterSnap([pos({ time: "14:09:00" })]);
    await until(() => w.sim.rows.length === 1);
    await until(async () => (await w.slave.env.db.trades())[0]?.slaveLeg === "OPEN");
    w.sim.siteClose(w.sim.rows[0]!.id);
    await until(async () => (await w.slave.env.db.trades())[0]?.slaveLeg === "CLOSED_EXTERNALLY");
    await w.masterSnap([]);
    await until(async () => (await w.master.env.db.trades())[0]?.slaveLeg === "CLOSED_EXTERNALLY");
    expect(w.sim.clicks["close-row"] ?? 0).toBe(0);
    expect(w.slave.p.halted).toBe(false);
  });

  it("link lost ⇒ both sides stop; open positions untouched", async () => {
    const w = await makeWorld();
    await startCopy(w);
    await w.masterSnap([pos({ time: "14:10:00" })]);
    await until(() => w.sim.rows.length === 1);
    w.mt.setPeer(false);
    w.st.setPeer(false);
    await until(() => w.master.p.state === "STOPPED" && w.slave.p.state === "STOPPED");
    expect(w.sim.rows).toHaveLength(1);
  });
});

describe("FIXTURE recovery after restart", () => {
  it("an EXECUTING open is reconciled from the real table (confirmed), never clicked again", async () => {
    const sim = mountSite(document, { variant: "demo", tick: false });
    const st = new FixtureTransport("SLAVE", () => undefined);
    const e = await env("SLAVE", st);
    const id = "22222222-2222-4222-8222-222222222222";
    const cmd = { kind: "cmd" as const, v: 1 as const, action: "OPEN_MARKET" as const, sessionId: id, correlationId: id, idempotencyKey: `${id}:OPEN_MARKET:0`, eventId: id, market: "DEMO" as const, side: "BUY" as const, qty: 1, tp: 70000, sl: 30000, masterPrice: 53417, masterTime: "14:00:00", stamps: { tDetect: 1 } };
    await e.db.putCommand({ key: cmd.idempotencyKey, correlationId: id, action: "OPEN_MARKET", phase: "EXECUTING", preKeys: {}, cmd, stamps: {}, receivedAt: 1, updatedAt: 1 });
    // the click happened before the crash: the row exists
    sim.rows.push({ id: 1, side: "BUY", qty: 1, price: 53418, time: "14:00:01", tp: 70000, sl: 30000 });
    sim.render();
    const s = new SlaveRuntime(e);
    await s.init();
    const [bgEnd, pageEnd] = portPair<PageToBg, BgToPage>();
    s.attachPage(bgEnd);
    const c = runContent("SLAVE", pageEnd, { doc: document, win: window, now: () => Date.now(), href: () => DEMO }, (x) => new Executor(x));
    await until(async () => (await e.db.getCommand(cmd.idempotencyKey))?.phase === "DONE");
    expect((await e.db.getCommand(cmd.idempotencyKey))?.status).toBe("CONFIRMED");
    expect((await e.db.getTrade(id))?.slaveLeg).toBe("OPEN");
    expect(sim.clicks).toEqual({});
    s.dispose();
    c.stop();
  });

  it("an EXECUTING open with no new row ⇒ FAILED_NOT_SENT (not executed), never retried", async () => {
    const sim = mountSite(document, { variant: "demo", tick: false });
    const e = await env("SLAVE", new FixtureTransport("SLAVE", () => undefined));
    const id = "33333333-3333-4333-8333-333333333333";
    const cmd = { kind: "cmd" as const, v: 1 as const, action: "OPEN_MARKET" as const, sessionId: id, correlationId: id, idempotencyKey: `${id}:OPEN_MARKET:0`, eventId: id, market: "DEMO" as const, side: "BUY" as const, qty: 1, tp: null, sl: null, masterPrice: 1, masterTime: "", stamps: {} };
    await e.db.putCommand({ key: cmd.idempotencyKey, correlationId: id, action: "OPEN_MARKET", phase: "EXECUTING", preKeys: {}, cmd, stamps: {}, receivedAt: 1, updatedAt: 1 });
    const s = new SlaveRuntime(e);
    await s.init();
    const [bgEnd, pageEnd] = portPair<PageToBg, BgToPage>();
    s.attachPage(bgEnd);
    const c = runContent("SLAVE", pageEnd, { doc: document, win: window, now: () => Date.now(), href: () => DEMO }, (x) => new Executor(x));
    await until(async () => (await e.db.getCommand(cmd.idempotencyKey))?.phase === "DONE");
    expect((await e.db.getCommand(cmd.idempotencyKey))?.status).toBe("FAILED_NOT_SENT");
    expect(sim.clicks).toEqual({});
    expect(s.p.halted).toBe(true);
    s.dispose();
    c.stop();
  });

  it("browser restart while ACTIVE ⇒ STOPPED with alert (never resumes silently)", async () => {
    const local = memKV();
    const e1 = await env("MASTER", new FixtureTransport("MASTER", () => undefined), local);
    await e1.local.set("dgsc.master", { state: "ACTIVE", sessionId: null, market: "DEMO", startedAt: 1, haltReason: null, engine: { sessionId: null, market: null, active: true, baselineKeys: [], prev: null, lastHistory: null, links: {}, pendingCloses: [] } });
    const m = new MasterRuntime(e1);
    await m.init();
    expect(m.p.state).toBe("STOPPED");
    expect((await e1.db.alerts())[0]?.code).toBe("RESTART");
    m.dispose();
  });
});
