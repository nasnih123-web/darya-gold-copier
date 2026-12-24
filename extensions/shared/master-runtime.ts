/**
 * Chrome (master) background runtime: observes, decides (MasterEngine), sends, records. It has no code path
 * that clicks or types on any page (validate.mjs checks the built master bundle for that).
 */
import { HALT_FA, MasterEngine, initialEngineState, type MasterEngineState } from "../../packages/core/src/master-engine";
import { newId } from "../../packages/core/src/ids";
import { step, type CopierState } from "../../packages/core/src/state";
import { computeStats, type TradeRecord } from "../../packages/core/src/stats";
import { VERSION, PRODUCT_NAME } from "../../packages/core/src/constants";
import { parseWireBody, type AckBody, type Command, type CtlOp, type Market, type WireBody } from "../../packages/core/src/wire";
import type { BgToPage, PageToBg } from "./messages";
import { K, RuntimeBase, type BgEnv, type ViewModel } from "./runtime-base";
import type { DeliverMeta } from "./transport";

interface MasterPersist {
  state: CopierState;
  sessionId: string | null;
  market: Market | null;
  startedAt: number | null;
  haltReason: string | null;
  engine: MasterEngineState;
}

const START_ACK_TIMEOUT_MS = 5000;

export class MasterRuntime extends RuntimeBase {
  engine = new MasterEngine();
  p: MasterPersist = { state: "IDLE", sessionId: null, market: null, startedAt: null, haltReason: null, engine: initialEngineState() };
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private lastOp: string | null = null;
  private hbTimer: ReturnType<typeof setInterval> | null = null;

  constructor(env: BgEnv) {
    super(env);
  }

  async init(): Promise<void> {
    await this.initBase();
    const saved = await this.env.local.get<MasterPersist>(K.master);
    const alive = await this.markAlive();
    if (saved) {
      this.p = saved;
      this.engine = new MasterEngine(saved.engine);
      if (saved.state === "ACTIVE" || saved.state === "ARMING") {
        // Never resume silently: the link and the slave baseline may be gone. The user starts again.
        this.p.state = "STOPPED";
        this.p.haltReason = alive ? "پس‌زمینهٔ Chrome دوباره راه‌اندازی شد؛ کپی متوقف شد" : "Chrome دوباره باز شد؛ کپی متوقف ماند";
        this.engine.disarm();
        await this.persist();
        await this.alert("warn", "RESTART", `${this.p.haltReason}. برای ادامه دوباره «شروع کپی» را بزنید (فقط معاملات جدید کپی می‌شوند).`);
      }
    }
    this.env.transport.onDeliver((b, m) => void this.onDeliver(b, m));
    this.env.transport.onStatus((s) => {
      if (s.peer === "down" && (this.p.state === "ACTIVE" || this.p.state === "ARMING")) void this.linkLost();
      this.env.changed();
    });
    this.env.transport.start();
    this.hbTimer = setInterval(() => void this.sendHb(), 2000);
  }

  dispose(): void {
    if (this.hbTimer) clearInterval(this.hbTimer);
    if (this.startTimer) clearTimeout(this.startTimer);
  }

  private async persist(): Promise<void> {
    this.p.engine = this.engine.st;
    await this.env.local.set(K.master, this.p);
    this.env.changed();
  }

  pageConfig(): BgToPage {
    return { type: "config", allowExecute: false, allowReal: this.realPermission, halted: this.p.state === "EMERGENCY_STOP" };
  }

  private async send(body: WireBody): Promise<{ ok: boolean; tHostIn?: number; error?: string }> {
    return this.env.transport.send(body);
  }

  private hbBody(): WireBody {
    return {
      kind: "hb",
      role: "MASTER",
      at: this.env.now(),
      account: this.selfStatus(Object.keys(this.engine.st.links).length),
      copier: { state: this.p.state, sessionId: this.p.sessionId, halted: this.p.state === "EMERGENCY_STOP", haltReason: this.p.haltReason },
      pairing: this.env.transport.status().pairing,
      extVersion: VERSION,
    };
  }

  async sendHb(): Promise<void> {
    if (this.env.transport.status().peer === "up") await this.send(this.hbBody());
  }

  async onPageMessage(m: PageToBg): Promise<void> {
    if (m.type !== "snapshot") return;
    this.page = { page: m.page, snap: m.snap, errors: m.errors, duplicateInstance: m.duplicateInstance, at: this.env.now() };
    const out = this.engine.onSnapshot(m.snap, m.tDetect);
    // Commands first (latency, and so a close confirmed by «تاریخچه» in the same render ends as CLOSED, not CLOSE_SENT).
    for (const c of out.commands) await this.dispatch(c);
    for (const e of out.events) {
      if (e.type === "MASTER_CLOSE_CONFIRMED") {
        await this.env.db.updateTrade(e.correlationId, (t) => ({ ...t, masterLeg: "CLOSED", masterExitPrice: e.closed.exitPrice, updatedAt: this.env.now() }));
        await this.event("MASTER_CLOSE_CONFIRMED", `بستن در حساب اصلی با «تاریخچه» تأیید شد (خروج ${e.closed.exitPrice})`, e.correlationId);
      } else if (e.type === "HALT") {
        this.p.state = "STOPPED";
        this.p.haltReason = e.detail;
        await this.send(this.ctl("STOP"));
        await this.alert("error", e.code, e.detail);
        await this.event("HALT", e.detail);
      }
    }
    await this.persist();
  }

  private async dispatch(c: Command): Promise<void> {
    const now = this.env.now();
    c.stamps.tSend = now;
    if (c.action === "OPEN_MARKET") {
      const t: TradeRecord = {
        correlationId: c.correlationId,
        sessionId: c.sessionId,
        market: c.market,
        side: c.side,
        qty: c.qty,
        tp: c.tp,
        sl: c.sl,
        masterPrice: c.masterPrice,
        masterTime: c.masterTime,
        masterLeg: "OPEN",
        slaveLeg: "PENDING",
        open: { ...c.stamps },
        createdAt: now,
        updatedAt: now,
      };
      await this.env.db.putTrade(t);
      this.lastOp = `باز شدن ${c.side === "BUY" ? "خرید" : "فروش"} سریع مقدار ${c.qty} در حساب اصلی — فرمان ارسال شد`;
      await this.event("OPEN_SENT", this.lastOp, c.correlationId);
    } else {
      await this.env.db.updateTrade(c.correlationId, (t) => ({ ...t, masterLeg: "CLOSE_SENT", close: { ...c.stamps }, updatedAt: now }));
      this.lastOp = "بستن معامله در حساب اصلی — فرمان بستن ارسال شد";
      await this.event("CLOSE_SENT", this.lastOp, c.correlationId);
    }
    const r = await this.send(c);
    if (!r.ok) {
      await this.env.db.updateTrade(c.correlationId, (t) => ({ ...t, detail: `ارسال نشد: ${r.error}`, updatedAt: this.env.now() }));
      await this.alert("error", "SEND_FAILED", `فرمان به Firefox نرسید (${r.error}). کپی متوقف شد؛ وضعیت دو حساب را بررسی کنید.`, c.correlationId);
      await this.linkLost();
    }
  }

  private ctl(op: CtlOp): WireBody {
    return { kind: "ctl", op, sessionId: this.p.sessionId, ...(op === "START" && this.p.market ? { market: this.p.market } : {}), at: this.env.now() };
  }

  private async linkLost(): Promise<void> {
    const t = step(this.p.state, { type: "LINK_LOST" });
    if (!t.accepted) return;
    this.p.state = t.state;
    this.p.haltReason = "ارتباط با Firefox قطع شد";
    this.engine.disarm();
    await this.alert("error", "LINK_LOST", "ارتباط با Firefox قطع شد؛ کپی متوقف شد. معاملات باز دست نخوردند.");
    await this.persist();
  }

  startReadiness(): string[] {
    const r: string[] = [];
    const st = this.env.transport.status();
    if (this.p.state === "EMERGENCY_STOP") r.push("توقف اضطراری فعال است؛ ابتدا «رفع توقف اضطراری» را بزنید");
    if (this.p.state === "ACTIVE" || this.p.state === "ARMING") r.push("کپی همین حالا فعال است");
    if (st.host !== "connected") r.push(`میزبان محلی وصل نیست${st.error ? ` (${st.error})` : ""}`);
    else if (st.peer !== "up") r.push("Firefox به میزبان محلی وصل نیست (افزونهٔ Firefox باز و فعال باشد)");
    const m = this.market;
    if (!this.page) r.push("صفحهٔ مظنهٔ DaryaGold در Chrome باز نیست");
    else if (!m) r.push("صفحهٔ باز در Chrome صفحهٔ مظنهٔ شناخته‌شده نیست");
    else if (!this.page.snap.readable.open) r.push("جدول «معاملات باز» در Chrome خوانده نمی‌شود (وارد حساب شوید و زبانهٔ «معاملات باز» را باز نگه دارید)");
    if (this.page?.duplicateInstance) r.push("نسخهٔ دیگری از افزونه روی صفحهٔ Chrome فعال است");
    if (m === "REAL" && this.realLock().locked) r.push("بازار واقعی در Chrome قفل است (مرحلهٔ ۷)");
    if (!this.peerFresh()) r.push("وضعیت Firefox دریافت نشده است");
    else {
      const a = this.peer!.body.account;
      const pm = a.page === "DEMO_MAZANEH" ? "DEMO" : a.page === "REAL_MAZANEH" ? "REAL" : null;
      if (!pm) r.push("صفحهٔ مظنهٔ DaryaGold در Firefox باز نیست");
      else if (m && pm !== m) r.push("یکی از مرورگرها روی دمو و دیگری روی بازار واقعی است");
      if (!a.tablesReadable.open) r.push("جدول «معاملات باز» در Firefox خوانده نمی‌شود");
      if (this.peer!.body.copier.halted) r.push(`Firefox متوقف است: ${this.peer!.body.copier.haltReason ?? ""}`);
      if (m === "REAL" && !a.realUnlocked) r.push("بازار واقعی در Firefox قفل است (مرحلهٔ ۷ در Firefox)");
    }
    return r;
  }

  async start(): Promise<{ ok: boolean; reasons: string[] }> {
    const reasons = this.startReadiness();
    if (reasons.length) return { ok: false, reasons };
    const t = step(this.p.state, { type: "START", masterReady: true, slaveReady: true, hostReady: true });
    if (!t.accepted) return { ok: false, reasons: [t.reason ?? "?"] };
    const sessionId = newId();
    const market = this.market!;
    const armed = this.engine.arm(sessionId, market, this.page!.snap);
    if (!armed.ok) return { ok: false, reasons: [armed.reason ?? "?"] };
    this.p = { ...this.p, state: "ARMING", sessionId, market, startedAt: this.env.now(), haltReason: null };
    await this.env.db.putSession({ sessionId, market, startedAt: this.env.now() });
    await this.persist();
    const r = await this.send(this.ctl("START"));
    if (!r.ok) {
      await this.toStopped(`ارسال شروع به Firefox ناموفق بود (${r.error})`);
      return { ok: false, reasons: [`ارسال شروع به Firefox ناموفق بود (${r.error})`] };
    }
    if (this.startTimer) clearTimeout(this.startTimer);
    this.startTimer = setTimeout(() => {
      if (this.p.state === "ARMING" && this.p.sessionId === sessionId) void this.toStopped("Firefox در ۵ ثانیه وضعیت اولیه را ثبت نکرد");
    }, START_ACK_TIMEOUT_MS);
    return { ok: true, reasons: [] };
  }

  private async toStopped(reason: string): Promise<void> {
    this.p.state = "STOPPED";
    this.p.haltReason = reason;
    this.engine.disarm();
    await this.alert("warn", "STOPPED", reason);
    await this.persist();
  }

  async stop(): Promise<void> {
    const t = step(this.p.state, { type: "STOP" });
    if (!t.accepted) return;
    this.p.state = t.state;
    this.p.haltReason = null;
    this.engine.disarm();
    await this.send(this.ctl("STOP"));
    await this.event("STOP", "کپی متوقف شد (معاملات باز دست نخوردند)");
    await this.persist();
  }

  async emergency(): Promise<void> {
    this.p.state = "EMERGENCY_STOP";
    this.p.haltReason = "توقف اضطراری توسط کاربر";
    this.engine.disarm();
    await this.persist();
    await this.send(this.ctl("EMERGENCY_STOP"));
    await this.alert("warn", "EMERGENCY", "توقف اضطراری فعال شد؛ هیچ فرمان تازه‌ای ارسال یا اجرا نمی‌شود. معاملات باز بسته نشدند.");
  }

  async reset(): Promise<void> {
    const t = step(this.p.state, { type: "RESET" });
    if (!t.accepted) return;
    this.p.state = t.state;
    this.p.haltReason = null;
    await this.send(this.ctl("RESET"));
    await this.event("RESET", "توقف برداشته شد (کپی هنوز شروع نشده است)");
    await this.persist();
  }

  async onDeliver(raw: unknown, meta: DeliverMeta): Promise<void> {
    const b = parseWireBody(raw);
    if (!b) return;
    if (b.kind === "status" || b.kind === "hb") {
      if (b.role !== "SLAVE") return;
      this.peer = { body: b, receivedAt: this.env.now() };
      if (b.copier.halted && (this.p.state === "ACTIVE" || this.p.state === "ARMING")) await this.toStopped(`Firefox متوقف شد: ${b.copier.haltReason ?? "بدون دلیل"}`);
      else if ((b.copier.state === "STOPPED" || b.copier.state === "IDLE") && this.p.state === "ACTIVE" && b.copier.sessionId === this.p.sessionId) await this.toStopped("کپی در Firefox متوقف شد");
      this.env.changed();
      return;
    }
    if (b.kind !== "ack") return;
    await this.onAck(b, meta);
  }

  private async onAck(a: AckBody, meta: DeliverMeta): Promise<void> {
    const now = this.env.now();
    if (a.ref === "START") {
      if (this.p.state !== "ARMING" || a.sessionId !== this.p.sessionId) return;
      if (a.status === "BASELINE_RECORDED") {
        this.p.state = "ACTIVE";
        if (this.startTimer) clearTimeout(this.startTimer);
        await this.event("ACTIVE", `کپی فعال شد (${this.p.market === "REAL" ? "بازار واقعی" : "دمو"}). فقط معاملات جدید کپی می‌شوند.`);
        await this.persist();
      } else await this.toStopped(`Firefox شروع را نپذیرفت: ${a.detail ?? a.status}`);
      return;
    }
    if (!a.correlationId) return;
    const stamps = { ...a.stamps, tAck: now };
    void meta;
    if (a.action === "OPEN_MARKET") {
      const slaveLeg = a.status === "CONFIRMED" ? "OPEN" : a.status === "UNKNOWN" || a.status === "MISMATCH" ? "UNKNOWN" : a.status === "DUPLICATE" ? undefined : "FAILED";
      const t = await this.env.db.updateTrade(a.correlationId, (t) => ({
        ...t,
        ...(slaveLeg ? { slaveLeg } : {}),
        openStatus: a.status === "DUPLICATE" ? t.openStatus : (a.status as TradeRecord["openStatus"]),
        ...(a.slavePrice !== undefined ? { slavePrice: a.slavePrice } : {}),
        ...(a.slaveTime ? { slaveTime: a.slaveTime } : {}),
        open: { ...t.open, ...stamps },
        ...(a.detail ? { detail: a.detail } : {}),
        updatedAt: now,
      }));
      this.lastOp = a.status === "CONFIRMED" ? `کپی باز شد در Firefox${t?.open.tDetect && a.stamps.tConfirm ? ` (${a.stamps.tConfirm - t.open.tDetect} ms)` : ""}` : `کپی باز نشد: ${a.status}`;
    } else if (a.action === "CLOSE") {
      const slaveLeg = a.status === "CONFIRMED" || a.status === "CONFIRMED_ROW_GONE" ? "CLOSED" : a.status === "ALREADY_CLOSED" ? "CLOSED_EXTERNALLY" : a.status === "NO_LINK" || a.status === "DUPLICATE" ? undefined : "UNKNOWN";
      await this.env.db.updateTrade(a.correlationId, (t) => ({
        ...t,
        ...(slaveLeg ? { slaveLeg } : {}),
        closeStatus: a.status === "DUPLICATE" ? t.closeStatus : (a.status as TradeRecord["closeStatus"]),
        ...(a.exitPrice !== undefined ? { slaveExitPrice: a.exitPrice } : {}),
        close: { ...(t.close ?? {}), ...stamps },
        ...(a.detail ? { detail: a.detail } : {}),
        updatedAt: now,
      }));
      this.lastOp = a.status.startsWith("CONFIRMED") ? "کپی بسته شد در Firefox" : `بستن کپی: ${a.status}`;
    }
    await this.event(`ACK_${a.action}`, `${this.lastOp}${a.detail ? ` — ${a.detail}` : ""}`, a.correlationId);
    if (a.action === "OPEN_MARKET" || a.action === "CLOSE") {
      const ok = ["CONFIRMED", "CONFIRMED_ROW_GONE", "ALREADY_CLOSED", "NO_LINK", "DUPLICATE"].includes(a.status);
      if (!ok) await this.alert("error", `SLAVE_${a.status}`, `Firefox: ${a.status}${a.detail ? ` — ${a.detail}` : ""}`, a.correlationId);
      else if (a.status === "ALREADY_CLOSED") await this.alert("warn", "ALREADY_CLOSED", a.detail ?? "ردیف کپی قبلاً بسته شده بود", a.correlationId);
    }
    const trades = await this.env.db.trades(5000);
    this.cyclesCache = computeStats(trades).demoCycles;
    this.env.changed();
  }

  async viewModel(): Promise<ViewModel> {
    const trades = await this.env.db.trades(300);
    const stats = computeStats(await this.env.db.trades(5000));
    this.cyclesCache = stats.demoCycles;
    const last = trades.find((t) => t.openStatus === "CONFIRMED" && t.open.tDetect !== undefined && t.open.tConfirm !== undefined);
    const reasons = this.startReadiness();
    return {
      product: PRODUCT_NAME,
      role: "MASTER",
      version: VERSION,
      fixture: this.env.fixture,
      copier: { state: this.p.state, sessionId: this.p.sessionId, market: this.p.market, startedAt: this.p.startedAt, halted: this.p.state === "EMERGENCY_STOP", haltReason: this.p.haltReason },
      transport: this.env.transport.status(),
      self: this.selfStatus(Object.keys(this.engine.st.links).length),
      peer: this.peer ? { ...this.peer, fresh: this.peerFresh() } : null,
      canStart: { ok: reasons.length === 0, reasons },
      activeCopies: trades.filter((t) => t.slaveLeg === "OPEN").length,
      pendingOrders: this.page?.snap.readable.orders ? this.page.snap.orders.length : null,
      lastLatencyMs: last ? last.open.tConfirm! - last.open.tDetect! : null,
      lastOp: this.lastOp ?? (await this.env.db.events(1))[0]?.text ?? null,
      alerts: await this.env.db.alerts(50),
      events: await this.env.db.events(100),
      trades,
      stats,
      settings: this.settings,
      onboarding: { state: this.onboarding, steps: this.steps(stats.demoCycles), cycles: stats.demoCycles, minCycles: 3 },
      lock: this.lockView(),
    };
  }
}

export { HALT_FA };
