/**
 * FIXTURE E2E — two Chromium browser contexts: context A plays the Chrome MASTER account, context B the
 * Firefox SLAVE account (Chromium stands in for Firefox here). Each loads the simulated DaryaGold page at the
 * exact production URL (Playwright route), with the real runtimes injected; the native host is replaced by a
 * Playwright relay (FixtureTransport, label FIXTURE). The owner's trades on the master are real Playwright
 * typing/clicks on the simulated form. Latency figures measured here include the Playwright relay and are
 * NOT production numbers.
 */
import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { summarize } from "../packages/core/src/latency";

const DEMO = "https://daryagold.com/market/demo/mazaneh";
const REAL = "https://daryagold.com/market/mazaneh";
const OUT = join(process.cwd(), "test-results");
mkdirSync(OUT, { recursive: true });

const bundle = buildSync({ entryPoints: ["tests/harness/entries.ts"], bundle: true, format: "iife", write: false, target: ["chrome120"], logLevel: "error" }).outputFiles[0]!.text;
const html = (role: string, variant: string, layout: string) =>
  `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>x</title></head><body><script>window.__dgscBoot=${JSON.stringify({ role, variant, layout })}</script><script>${bundle.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;

interface Pair {
  ctxM: BrowserContext;
  ctxS: BrowserContext;
  m: Page;
  s: Page;
}

async function pair(browser: Browser, opts: { variant?: "demo" | "real"; layout?: "tabs" | "all" } = {}): Promise<Pair> {
  const variant = opts.variant ?? "demo";
  const layout = opts.layout ?? "tabs";
  const ctxM = await browser.newContext({ locale: "fa-IR" });
  const ctxS = await browser.newContext({ locale: "fa-IR" });
  for (const [ctx, role] of [
    [ctxM, "MASTER"],
    [ctxS, "SLAVE"],
  ] as const) {
    await ctx.route("https://daryagold.com/**", (r) => (r.request().resourceType() === "document" ? r.fulfill({ contentType: "text/html; charset=utf-8", body: html(role, variant, layout) }) : r.fulfill({ status: 404, body: "" })));
  }
  const m = await ctxM.newPage();
  const s = await ctxS.newPage();
  // The relay = the FIXTURE stand-in for dgsc-host + named pipe.
  await m.exposeFunction("__dgscOut", async (body: unknown, t: number) => void (await s.evaluate(([b, tt]) => window.__dgscIn(b, tt), [body, t] as const)));
  await s.exposeFunction("__dgscOut", async (body: unknown, t: number) => void (await m.evaluate(([b, tt]) => window.__dgscIn(b, tt), [body, t] as const)));
  const url = variant === "demo" ? DEMO : REAL;
  await Promise.all([m.goto(url), s.goto(url)]);
  await m.waitForFunction(() => window.__dgsc?.ready);
  await s.waitForFunction(() => window.__dgsc?.ready);
  await m.evaluate(() => (window.__dgsc.rt as unknown as { sendHb(): Promise<void> }).sendHb());
  await s.evaluate(() => (window.__dgsc.rt as unknown as { sendStatus(): Promise<void> }).sendStatus());
  await m.waitForFunction(() => window.__dgsc.rt.peerFresh());
  await s.waitForFunction(() => window.__dgsc.rt.peerFresh());
  return { ctxM, ctxS, m, s };
}

/** The account owner types into «ثبت سفارش» and presses «خرید»/«فروش» (real Playwright input). */
async function ownerTrade(p: Page, side: "BUY" | "SELL", qty: number, tp: number | null, sl: number | null) {
  const field = (label: string) => p.locator("section.order .field", { has: p.locator("label", { hasText: new RegExp(`^${label}$`) }) }).locator("input");
  await field("حجم").fill(String(qty));
  await field("حد سود").fill(tp === null ? "" : String(tp));
  await field("حد ضرر").fill(sl === null ? "" : String(sl));
  await p.locator("section.order button", { hasText: side === "BUY" ? /^خرید$/ : /^فروش$/ }).click();
}
const rowCount = (p: Page) => p.evaluate(() => window.__sim.rows.length);
const simRows = (p: Page) => p.evaluate(() => window.__sim.rows.map((r) => ({ id: r.id, side: r.side, qty: r.qty, tp: r.tp, sl: r.sl })));
const clicks = (p: Page) => p.evaluate(() => ({ ...window.__sim.clicks }));
const masterTrades = (p: Page) => p.evaluate(() => window.__dgsc.rt.env.db.trades());
const slaveTrades = (p: Page) => p.evaluate(() => window.__dgsc.rt.env.db.trades());
async function start(m: Page) {
  const r = await m.evaluate(() => (window.__dgsc.rt as unknown as { start(): Promise<{ ok: boolean; reasons: string[] }> }).start());
  expect(r, JSON.stringify(r)).toEqual({ ok: true, reasons: [] });
  await m.waitForFunction(() => (window.__dgsc.rt as unknown as { p: { state: string } }).p.state === "ACTIVE");
}
async function closeMasterRow(m: Page, id: number) {
  await m.locator(`tr[data-sim-id="${id}"] button.lock`).click();
}

test.describe("FIXTURE E2E — Chrome master ⇄ Firefox slave (two Chromium contexts)", () => {
  test("demo: copied opens/closes with exact volume/TP/SL, manual Firefox row untouched, latency recorded", async ({ browser }) => {
    test.setTimeout(120_000);
    const { m, s, ctxM, ctxS } = await pair(browser);
    // A manual trade the owner made in Firefox BEFORE starting: must never be touched.
    await ownerTrade(s, "BUY", 1, 70000, 30000);
    await expect.poll(() => rowCount(s)).toBe(1);
    const manualId = (await simRows(s))[0]!.id;
    // Rows have no site id: identity is side|origin|qty|price|time (1 s). A copy identical to the manual row in
    // the same second would be ambiguous and the slave would (correctly) halt — keep them apart in this test.
    await s.waitForTimeout(1100);
    await start(m);

    const plan: Array<[("BUY" | "SELL"), number, number | null, number | null]> = [
      ["BUY", 1, 70000, 30000],
      ["SELL", 2, 53000, 53600],
      ["BUY", 3, null, 52000],
      ["SELL", 1, null, null],
      ["BUY", 2, 54000, null],
      ["BUY", 1, 70000, 30000], // same spec as the manual Firefox row
    ];
    for (const [side, qty, tp, sl] of plan) {
      await ownerTrade(m, side, qty, tp, sl);
      await expect.poll(() => rowCount(s), { timeout: 10_000 }).toBe(2);
      const copy = (await simRows(s)).find((r) => r.id !== manualId)!;
      expect(copy).toMatchObject({ side, qty, tp, sl });
      await expect.poll(async () => (await masterTrades(m))[0]?.slaveLeg, { timeout: 10_000 }).toBe("OPEN");
      const mid = (await m.evaluate(() => window.__sim.rows.map((r) => r.id)))[0]!;
      await closeMasterRow(m, mid);
      await expect.poll(() => rowCount(s), { timeout: 10_000 }).toBe(1).catch(async (e) => {
        console.log("DIAGNOSTICS", side, qty, tp, sl, JSON.stringify(await s.evaluate(async () => ({ alerts: await window.__dgsc.rt.env.db.alerts(), trades: await window.__dgsc.rt.env.db.trades(), events: await window.__dgsc.rt.env.db.events() }))), JSON.stringify(await masterTrades(m)));
        throw e;
      });
      await expect.poll(async () => (await masterTrades(m))[0]?.slaveLeg, { timeout: 10_000 }).toBe("CLOSED");
    }
    // Rapid successive trades on the master (second order placed before the first copy is confirmed).
    await ownerTrade(m, "BUY", 1, null, null);
    await ownerTrade(m, "SELL", 2, null, null);
    await expect.poll(() => rowCount(s), { timeout: 15_000 }).toBe(3);
    await expect.poll(async () => (await masterTrades(m)).filter((t) => t.slaveLeg === "OPEN").length, { timeout: 15_000 }).toBe(2);
    for (const id of await m.evaluate(() => window.__sim.rows.map((r) => r.id))) await closeMasterRow(m, id);
    await expect.poll(() => rowCount(s), { timeout: 15_000 }).toBe(1);

    expect((await simRows(s))[0]!.id).toBe(manualId);
    const sc = await clicks(s);
    expect(sc["close-row"]).toBe(plan.length + 2);
    expect((sc.buy ?? 0) + (sc.sell ?? 0)).toBe(1 + plan.length + 2); // 1 = the owner's manual trade
    for (const k of Object.keys(sc)) expect(["buy", "sell", "close-row"]).toContain(k); // never a denylisted control
    const trades = await masterTrades(m);
    expect(trades).toHaveLength(plan.length + 2);
    expect(trades.every((t) => t.openStatus === "CONFIRMED" && (t.closeStatus === "CONFIRMED" || t.closeStatus === "CONFIRMED_ROW_GONE"))).toBe(true);

    const seg = (a?: number, b?: number) => (a !== undefined && b !== undefined ? b - a : undefined);
    const openL = trades.map((t) => seg(t.open.tDetect, t.open.tConfirm)).filter((x): x is number => x !== undefined);
    const closeL = trades.map((t) => seg(t.close?.tDetect, t.close?.tConfirm)).filter((x): x is number => x !== undefined);
    const relay = trades.map((t) => seg(t.open.tSend, t.open.tReceive)).filter((x): x is number => x !== undefined);
    const clickToConfirm = trades.map((t) => seg(t.open.tClick, t.open.tConfirm)).filter((x): x is number => x !== undefined);
    const report = {
      label: "FIXTURE (two Chromium contexts, Playwright relay instead of dgsc-host, simulated site with 120 ms server delay)",
      samples: trades.length,
      openDetectToConfirmMs: summarize(openL),
      closeDetectToConfirmMs: summarize(closeL),
      sendToReceiveMs: summarize(relay),
      clickToConfirmMs: summarize(clickToConfirm),
    };
    writeFileSync(join(OUT, "e2e-latency.json"), JSON.stringify(report, null, 2));
    console.log("E2E latency (FIXTURE):", JSON.stringify(report));
    expect(report.openDetectToConfirmMs.count).toBe(plan.length + 2);
    const vm = await m.evaluate(() => (window.__dgsc.rt as unknown as { viewModel(): Promise<{ stats: { demoCycles: number; diverged: number } }> }).viewModel());
    expect(vm.stats.demoCycles).toBe(plan.length + 2);
    expect(vm.stats.diverged).toBe(0);
    expect((await slaveTrades(s)).every((t) => t.slaveKey)).toBe(true);
    await ctxM.close();
    await ctxS.close();
  });

  test("history visible (all tables shown): Firefox close confirmed by a new «تاریخچه» row", async ({ browser }) => {
    const { m, s, ctxM, ctxS } = await pair(browser, { layout: "all" });
    await start(m);
    await ownerTrade(m, "SELL", 1, 53000, 54000);
    await expect.poll(() => rowCount(s), { timeout: 10_000 }).toBe(1);
    await expect.poll(async () => (await masterTrades(m))[0]?.slaveLeg).toBe("OPEN");
    await closeMasterRow(m, (await m.evaluate(() => window.__sim.rows[0]!.id)));
    await expect.poll(async () => (await slaveTrades(s))[0]?.closeStatus, { timeout: 10_000 }).toBe("CONFIRMED");
    expect(typeof (await slaveTrades(s))[0]?.slaveExitPrice).toBe("number");
    await expect.poll(async () => (await masterTrades(m))[0]?.masterLeg, { timeout: 10_000 }).toBe("CLOSED"); // master «تاریخچه» confirm
    await ctxM.close();
    await ctxS.close();
  });

  test("real-page variant: tables incl. «اشتراک گذاری» history are read, but copying stays locked (no click)", async ({ browser }) => {
    const { m, s, ctxM, ctxS } = await pair(browser, { variant: "real", layout: "all" });
    const page = await s.evaluate(() => window.__dgsc.rt.page);
    expect(page?.page).toBe("REAL_MAZANEH");
    expect(page?.snap.readable).toEqual({ open: true, orders: true, history: true });
    const r = await m.evaluate(() => (window.__dgsc.rt as unknown as { start(): Promise<{ ok: boolean; reasons: string[] }> }).start());
    expect(r.ok).toBe(false);
    expect(r.reasons.join(" ")).toMatch(/بازار واقعی در Chrome قفل است/);
    expect(r.reasons.join(" ")).toMatch(/بازار واقعی در Firefox قفل است/);
    await ownerTrade(m, "BUY", 1, null, null);
    await s.waitForTimeout(800);
    expect(await rowCount(s)).toBe(0);
    expect(await clicks(s)).toEqual({});
    await ctxM.close();
    await ctxS.close();
  });

  test("emergency stop on Firefox stops the master; later master trades are not copied; positions stay open", async ({ browser }) => {
    const { m, s, ctxM, ctxS } = await pair(browser);
    await start(m);
    await ownerTrade(m, "BUY", 1, null, null);
    await expect.poll(() => rowCount(s), { timeout: 10_000 }).toBe(1);
    await s.evaluate(() => window.__dgsc.rt.emergency());
    await m.waitForFunction(() => (window.__dgsc.rt as unknown as { p: { state: string } }).p.state === "STOPPED");
    await ownerTrade(m, "SELL", 1, null, null);
    await m.waitForTimeout(800);
    expect(await rowCount(s)).toBe(1);
    expect(await clicks(s)).toEqual({ buy: 1 });
    await ctxM.close();
    await ctxS.close();
  });

  test("pending order on the master halts copying; Firefox untouched", async ({ browser }) => {
    const { m, s, ctxM, ctxS } = await pair(browser, { layout: "all" });
    await start(m);
    await m.evaluate(() => window.__sim.addPendingOrder());
    await m.waitForFunction(() => (window.__dgsc.rt as unknown as { p: { state: string } }).p.state === "STOPPED");
    const alerts = await m.evaluate(() => window.__dgsc.rt.env.db.alerts());
    expect(alerts[0]?.code).toBe("UNSUPPORTED_ORDER");
    await ownerTrade(m, "BUY", 1, null, null);
    await m.waitForTimeout(600);
    expect(await clicks(s)).toEqual({});
    await ctxM.close();
    await ctxS.close();
  });
});

test.describe("UI (FIXTURE mode, built extension pages)", () => {
  for (const [dir, label] of [
    ["chrome-master", "master"],
    ["firefox-slave", "slave"],
  ] as const) {
    test(`options pages render without overflow — ${label}`, async ({ page }) => {
      for (const view of ["home", "accounts", "trades", "stats", "settings", "onboarding"]) {
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(`file://${process.cwd()}/dist/${dir}/options.html?fixture=1#${view}`);
        await expect(page.locator("[data-fixture]").first()).toBeVisible();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${view} horizontal overflow`).toBeLessThanOrEqual(1);
        await page.screenshot({ path: join(OUT, `ui-${label}-${view}.png`), fullPage: true });
      }
      await page.setViewportSize({ width: 400, height: 640 });
      await page.goto(`file://${process.cwd()}/dist/${dir}/popup.html?fixture=1`);
      await expect(page.locator("[data-testid=copier-state]")).toHaveText("کپی معاملات فعال است");
      await page.screenshot({ path: join(OUT, `ui-${label}-popup.png`) });
    });
  }
});
