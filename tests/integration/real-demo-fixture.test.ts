// @vitest-environment jsdom
/**
 * FIXTURE E2E on OBSERVED-SANITIZED markup: MasterRuntime + SlaveRuntime + IndexedDB (fake-indexeddb) +
 * in-memory transport (label FIXTURE), with the SLAVE content runtime and executor acting on the REAL demo
 * page markup the owner saved (fixtures/real-demo-2026-12-24, numbers replaced). The site's server is a
 * SYNTHETIC responder (tests/fixtures/real-demo.ts): it adds/removes open-trade rows whose DOM is SYNTHETIC
 * (the real row markup is UNKNOWN — the saved page had no open trade). The master side is fed parsed
 * snapshots directly.
 */
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FixtureTransport, memKV, portPair } from "../harness/fixture-env";
import { loadRealDemo, startResponder, tabButtons, type Responder } from "../fixtures/real-demo";
import { CopierDB } from "../../extensions/shared/db";
import { MasterRuntime } from "../../extensions/shared/master-runtime";
import { SlaveRuntime } from "../../extensions/shared/slave-runtime";
import { runContent } from "../../extensions/shared/content-runtime";
import { Executor } from "../../extensions/shared/executor";
import type { BgEnv } from "../../extensions/shared/runtime-base";
import type { BgToPage, PageToBg } from "../../extensions/shared/messages";
import type { EngineSnapshot } from "../../packages/core/src/master-engine";
import type { OpenPosition } from "../../packages/core/src/tables";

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
async function env(role: "MASTER" | "SLAVE", transport: FixtureTransport): Promise<BgEnv> {
  return {
    role,
    fixture: true,
    now: () => Date.now(),
    local: memKV(),
    session: memKV(),
    db: await CopierDB.open(`dgsc-real-${role}-${++dbSeq}`),
    transport,
    notify: () => undefined,
    realPermission: async () => false,
    ensureRealContentScript: async () => undefined,
    changed: () => undefined,
  };
}
const pos = (o: Partial<OpenPosition>): OpenPosition => ({ side: "BUY", origin: "MARKET", qty: 1, price: 50000, time: "14:00:00", tp: null, sl: null, pnl: 0, auctionPrice: null, ...o });
const snap = (open: OpenPosition[]): EngineSnapshot => ({ open, orders: [], history: null, readable: { open: true, orders: true, history: false } });

interface World {
  master: MasterRuntime;
  slave: SlaveRuntime;
  site: Responder;
  masterSnap: (open: OpenPosition[]) => Promise<void>;
  stop: () => void;
}
let world: World | null = null;

async function makeWorld(): Promise<World> {
  loadRealDemo(document);
  const site = startResponder(document);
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
  const [bgEnd, pageEnd] = portPair<PageToBg, BgToPage>();
  slave.attachPage(bgEnd);
  const content = runContent("SLAVE", pageEnd, { doc: document, win: window, now: () => Date.now(), href: () => DEMO }, (x) => new Executor(x));
  const [mBg] = portPair<PageToBg, BgToPage>();
  master.attachPage(mBg);
  const masterSnap = async (open: OpenPosition[]) => master.onPageMessage({ type: "snapshot", page: "DEMO_MAZANEH", snap: snap(open), errors: [], duplicateInstance: false, tDetect: Date.now() });
  await masterSnap([]);
  await until(() => !!slave.page?.snap.readable.open);
  await master.sendHb();
  await slave.sendStatus();
  await until(() => master.peerFresh() && slave.peerFresh());
  world = {
    master,
    slave,
    site,
    masterSnap,
    stop: () => {
      content.stop();
      site.stop();
    },
  };
  return world;
}
async function startCopy(w: World) {
  expect(await w.master.start()).toEqual({ ok: true, reasons: [] });
  await until(() => w.master.p.state === "ACTIVE" && w.slave.p.state === "ACTIVE");
}

beforeEach(() => document.documentElement.removeAttribute("data-dgsc-instance"));
afterEach(() => {
  world?.master.dispose();
  world?.slave.dispose();
  world?.stop();
  world = null;
});

describe("FIXTURE E2E on OBSERVED-SANITIZED real demo markup", () => {
  it("the owner's case: demo buy qty 1 (no TP/SL) on Chrome ⇒ one click on «خرید» in Firefox, confirmed; then the close", async () => {
    const w = await makeWorld();
    await startCopy(w);
    await w.masterSnap([pos({ side: "BUY", qty: 1, time: "14:00:01" })]);
    await until(() => w.site.rows.length === 1);
    expect(w.site.clicks).toEqual({ buy: 1 });
    expect(w.site.rows[0]).toMatchObject({ side: "BUY", qty: 1, tp: null, sl: null });
    await until(async () => (await w.master.env.db.trades())[0]?.slaveLeg === "OPEN");
    expect((await w.master.env.db.trades())[0]!.openStatus).toBe("CONFIRMED");

    await w.masterSnap([]);
    await until(() => w.site.rows.length === 0);
    expect(w.site.clicks["close-row"]).toBe(1);
    await until(async () => (await w.master.env.db.trades())[0]?.slaveLeg === "CLOSED");
    expect(w.slave.p.halted).toBe(false);
  });

  it("sell with TP/SL: exact values written into the real inputs", async () => {
    const w = await makeWorld();
    await startCopy(w);
    await w.masterSnap([pos({ side: "SELL", qty: 2, time: "14:00:02", tp: 49000, sl: 51000 })]);
    await until(() => w.site.rows.length === 1);
    expect(w.site.clicks).toEqual({ sell: 1 });
    expect(w.site.rows[0]).toMatchObject({ side: "SELL", qty: 2, tp: 49000, sl: 51000 });
  });

  it("«اوردر» selected on the real markup ⇒ FAILED_NOT_SENT, nothing clicked, halt", async () => {
    const w = await makeWorld();
    const { quick, order } = tabButtons(document);
    const c = quick.getAttribute("class")!;
    quick.setAttribute("class", order.getAttribute("class")!);
    order.setAttribute("class", c);
    await startCopy(w);
    await w.masterSnap([pos({ time: "14:00:03" })]);
    await until(() => w.slave.p.halted);
    expect(w.site.clicks).toEqual({});
    const t = (await w.slave.env.db.trades())[0];
    expect(t?.openStatus).toBe("FAILED_NOT_SENT");
  });

  it("ambiguous tab styling ⇒ FAILED_NOT_SENT, nothing clicked", async () => {
    const w = await makeWorld();
    const { quick, order } = tabButtons(document);
    order.setAttribute("class", quick.getAttribute("class")!);
    await startCopy(w);
    await w.masterSnap([pos({ time: "14:00:04" })]);
    await until(() => w.slave.p.halted);
    expect(w.site.clicks).toEqual({});
  });
});
