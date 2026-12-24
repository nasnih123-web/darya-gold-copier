/**
 * Firefox (slave) background runtime: receives commands, gates them, persists EXECUTING before every click
 * (idempotency), hands one command at a time to the page executor, records the result, answers the master,
 * and halts on anything that leaves the two accounts different.
 */
import { positionKey } from "../../packages/core/src/detect";
import { gateCommand, haltsSlave, multiset, reconcileOpen, REFUSE_FA } from "../../packages/core/src/slave-logic";
import { computeStats, type TradeRecord } from "../../packages/core/src/stats";
import type { CopierState } from "../../packages/core/src/state";
import { PRODUCT_NAME, VERSION } from "../../packages/core/src/constants";
import { parseWireBody, type AckBody, type Command, type CommandStatus, type CtlBody, type Market, type Stamps, type WireBody } from "../../packages/core/src/wire";
import type { CommandRecord } from "./db";
import type { BgToPage, ExecResult, PageToBg } from "./messages";
import { K, RuntimeBase, type BgEnv, type ViewModel } from "./runtime-base";
import type { DeliverMeta } from "./transport";

interface SlavePersist {
  state: CopierState;
  sessionId: string | null;
  market: Market | null;
  startedAt: number | null;
  halted: boolean;
  haltReason: string | null;
  baselineKeys: string[];
}

interface Pending {
  cmd: Command;
  stamps: Stamps;
}

export class SlaveRuntime extends RuntimeBase {
  p: SlavePersist = { state: "IDLE", sessionId: null, market: null, startedAt: null, halted: false, haltReason: null, baselineKeys: [] };
  private queue: Pending[] = [];
  private executing: { key: string; pending: Pending; guard: ReturnType<typeof setTimeout> } | null = null;
  private needsReconcile = false;
  private hbTimer: ReturnType<typeof setInterval> | null = null;
  private lastOp: string | null = null;

  constructor(env: BgEnv) {
    super(env);
  }

  async init(): Promise<void> {
    await this.initBase();
    const saved = await this.env.local.get<SlavePersist>(K.slave);
    const alive = await this.markAlive();
    if (saved) {
      this.p = saved;
      if (saved.state === "ACTIVE" || saved.state === "ARMING") {
        this.p.state = "STOPPED";
        this.p.haltReason = alive ? "پس‌زمینهٔ Firefox دوباره راه‌اندازی شد" : "Firefox دوباره باز شد";
        await this.alert("warn", "RESTART", `${this.p.haltReason}؛ کپی متوقف شد.`);
      }
    }
    // Commands that never reached the page are NOT executed late; EXECUTING ones are reconciled on the next page read.
    for (const c of await this.env.db.commandsInPhase("RECEIVED")) {
      await this.finishCommand(c.key, c.cmd, c.stamps, { status: "REFUSED", detail: "پس از راه‌اندازی دوباره اجرا نشد (کهنه)" }, false);
    }
    this.needsReconcile = (await this.env.db.commandsInPhase("EXECUTING")).length > 0;
    await this.persist();
    this.env.transport.onDeliver((b, m) => void this.onDeliver(b, m));
    this.env.transport.onStatus((s) => {
      if (s.peer === "down" && this.p.state === "ACTIVE") {
        this.p.state = "STOPPED";
        this.p.haltReason = "ارتباط با Chrome قطع شد";
        void this.alert("error", "LINK_LOST", "ارتباط با Chrome قطع شد؛ کپی در Firefox متوقف شد. معاملات باز دست نخوردند.");
        void this.persist();
      }
      this.env.changed();
    });
    this.env.transport.start();
    this.hbTimer = setInterval(() => void this.sendStatus(), 2000);
  }

  dispose(): void {
    if (this.hbTimer) clearInterval(this.hbTimer);
  }

  private async persist(): Promise<void> {
    await this.env.local.set(K.slave, this.p);
    this.env.changed();
  }

  pageConfig(): BgToPage {
    return { type: "config", allowExecute: true, allowReal: !this.realLock().locked, halted: this.p.halted };
  }

  private async linkedOpen(): Promise<TradeRecord[]> {
    return (await this.env.db.trades(5000)).filter((t) => t.slaveLeg === "OPEN" && t.slaveKey);
  }

  private async statusBody(): Promise<WireBody> {
    return {
      kind: "status",
      role: "SLAVE",
      at: this.env.now(),
      account: this.selfStatus((await this.linkedOpen()).length),
      copier: { state: this.p.state, sessionId: this.p.sessionId, halted: this.p.halted, haltReason: this.p.haltReason },
      pairing: this.env.transport.status().pairing,
      extVersion: VERSION,
    };
  }

  async sendStatus(): Promise<void> {
    if (this.env.transport.status().peer === "up") await this.env.transport.send(await this.statusBody());
  }

  private async ack(a: Omit<AckBody, "kind">): Promise<void> {
    await this.env.transport.send({ kind: "ack", ...a });
  }

  async halt(reason: string, code = "HALT"): Promise<void> {
    this.p.halted = true;
    this.p.haltReason = reason;
    if (this.p.state === "ACTIVE" || this.p.state === "ARMING") this.p.state = "STOPPED";
    this.queue = [];
    this.pagePort?.post({ type: "halt", halted: true });
    await this.persist();
    await this.alert("error", code, `Firefox متوقف شد: ${reason}`);
    await this.sendStatus();
  }

  // ── page ──

  async onPageMessage(m: PageToBg): Promise<void> {
    switch (m.type) {
      case "snapshot":
        this.page = { page: m.page, snap: m.snap, errors: m.errors, duplicateInstance: m.duplicateInstance, at: this.env.now() };
        if (this.needsReconcile && m.snap.readable.open) await this.reconcile();
        await this.detectExternalCloses();
        this.env.changed();
        void this.pump();
        return;
      case "arm":
        return this.onArm(m.key, m.preKeys);
      case "clicked": {
        const c = await this.env.db.getCommand(m.key);
        if (c) await this.env.db.putCommand({ ...c, stamps: { ...c.stamps, tClick: m.tClick }, updatedAt: this.env.now() });
        return;
      }
      case "result":
        return this.onResult(m.key, m.result);
    }
  }

  protected override async onPageGone(): Promise<void> {
    if (this.executing) {
      const { key, pending } = this.executing;
      clearTimeout(this.executing.guard);
      this.executing = null;
      const c = await this.env.db.getCommand(key);
      if (c?.phase === "EXECUTING") {
        // The page went away mid-execution: unknown outcome. Reconcile when it comes back; never click again.
        this.needsReconcile = true;
        await this.halt("صفحهٔ DaryaGold در حین اجرای فرمان بسته یا بارگذاری شد؛ نتیجه نامعلوم است و پس از بازگشت صفحه تطبیق داده می‌شود");
      } else if (c?.phase === "RECEIVED") {
        await this.finishCommand(key, pending.cmd, pending.stamps, { status: "FAILED_NOT_SENT", detail: "صفحه پیش از اجرا بسته شد" });
      }
    }
  }

  private async onArm(key: string, preKeys: Record<string, number>): Promise<void> {
    const c = await this.env.db.getCommand(key);
    const deny = (reason: string) => this.pagePort?.post({ type: "armed", key, ok: false, reason });
    if (!this.executing || this.executing.key !== key || !c) return void deny("فرمان در حال اجرا نیست");
    if (c.phase !== "RECEIVED") return void deny(`فرمان قبلاً ${c.phase} است`);
    if (this.p.halted) return void deny("توقف فعال است");
    if (this.p.state !== "ACTIVE") return void deny("کپی فعال نیست");
    await this.env.db.putCommand({ ...c, phase: "EXECUTING", preKeys, updatedAt: this.env.now() });
    this.pagePort?.post({ type: "armed", key, ok: true });
  }

  private async onResult(key: string, r: ExecResult): Promise<void> {
    if (!this.executing || this.executing.key !== key) return;
    const { pending, guard } = this.executing;
    clearTimeout(guard);
    this.executing = null;
    const stamps = { ...pending.stamps, ...(r.tClick !== undefined ? { tClick: r.tClick } : {}), ...(r.tConfirm !== undefined ? { tConfirm: r.tConfirm } : {}) };
    await this.finishCommand(key, pending.cmd, stamps, r);
    void this.pump();
  }

  /** Records the final status on command + trade, answers the master, halts when the accounts may differ. */
  private async finishCommand(key: string, cmd: Command, stamps: Stamps, r: ExecResult, sendAck = true): Promise<void> {
    const now = this.env.now();
    const old = await this.env.db.getCommand(key);
    await this.env.db.putCommand({ ...(old ?? { key, correlationId: cmd.correlationId, action: cmd.action, cmd, receivedAt: now }), phase: "DONE", status: r.status, ...(r.detail ? { detail: r.detail } : {}), stamps, updatedAt: now } as CommandRecord);
    if (cmd.action === "OPEN_MARKET") {
      const existing = await this.env.db.getTrade(cmd.correlationId);
      const base: TradeRecord = existing ?? { correlationId: cmd.correlationId, sessionId: cmd.sessionId, market: cmd.market, side: cmd.side, qty: cmd.qty, tp: cmd.tp, sl: cmd.sl, masterPrice: cmd.masterPrice, masterTime: cmd.masterTime, masterLeg: "OPEN", slaveLeg: "PENDING", open: {}, createdAt: now, updatedAt: now };
      await this.env.db.putTrade({
        ...base,
        slaveLeg: r.status === "CONFIRMED" ? "OPEN" : r.status === "UNKNOWN" || r.status === "MISMATCH" ? "UNKNOWN" : "FAILED",
        openStatus: r.status,
        ...(r.slaveKey ? { slaveKey: r.slaveKey } : {}),
        ...(r.slavePrice !== undefined ? { slavePrice: r.slavePrice } : {}),
        ...(r.slaveTime ? { slaveTime: r.slaveTime } : {}),
        open: stamps,
        ...(r.detail ? { detail: r.detail } : {}),
        updatedAt: now,
      });
      this.lastOp = r.status === "CONFIRMED" ? `کپی ${cmd.side === "BUY" ? "خرید" : "فروش"} مقدار ${cmd.qty} باز شد` : `کپی باز نشد: ${r.status}`;
    } else {
      await this.env.db.updateTrade(cmd.correlationId, (t) => ({
        ...t,
        masterLeg: "CLOSE_SENT",
        slaveLeg: r.status === "CONFIRMED" || r.status === "CONFIRMED_ROW_GONE" ? "CLOSED" : r.status === "ALREADY_CLOSED" ? "CLOSED_EXTERNALLY" : r.status === "NO_LINK" ? t.slaveLeg : "UNKNOWN",
        closeStatus: r.status,
        ...(r.exitPrice !== undefined ? { slaveExitPrice: r.exitPrice } : {}),
        close: stamps,
        ...(r.detail ? { detail: r.detail } : {}),
        updatedAt: now,
      }));
      this.lastOp = r.status.startsWith("CONFIRMED") ? "کپی بسته شد" : `بستن کپی: ${r.status}`;
    }
    await this.event(`${cmd.action}_${r.status}`, `${this.lastOp}${r.detail ? ` — ${r.detail}` : ""}`, cmd.correlationId);
    this.cyclesCache = computeStats(await this.env.db.trades(5000)).demoCycles;
    if (sendAck) {
      const trade = await this.env.db.getTrade(cmd.correlationId);
      await this.ack({
        ref: key,
        sessionId: cmd.sessionId,
        correlationId: cmd.correlationId,
        action: cmd.action,
        status: r.status,
        ...(r.detail ? { detail: r.detail } : {}),
        ...(r.slavePrice !== undefined ? { slavePrice: r.slavePrice } : {}),
        ...(r.slaveTime ? { slaveTime: r.slaveTime } : {}),
        ...(r.exitPrice !== undefined ? { exitPrice: r.exitPrice } : {}),
        stamps: cmd.action === "OPEN_MARKET" ? (trade?.open ?? stamps) : stamps,
      });
    }
    if (haltsSlave(cmd.action, r.status) && !this.p.halted) await this.halt(`${cmd.action === "OPEN_MARKET" ? "بازکردن" : "بستن"}: ${r.status}${r.detail ? ` — ${r.detail}` : ""}`, `EXEC_${r.status}`);
    else if (r.status === "ALREADY_CLOSED") await this.alert("warn", "ALREADY_CLOSED", r.detail ?? "ردیف کپی قبلاً بسته شده بود", cmd.correlationId);
    this.env.changed();
  }

  // ── transport ──

  async onDeliver(raw: unknown, meta: DeliverMeta): Promise<void> {
    const b = parseWireBody(raw);
    if (!b) return;
    if (b.kind === "hb" || b.kind === "status") {
      if (b.role === "MASTER") this.peer = { body: b, receivedAt: this.env.now() };
      this.env.changed();
      return;
    }
    if (b.kind === "ctl") return this.onCtl(b);
    if (b.kind === "cmd") return this.onCommand(b, meta);
  }

  private async onCtl(c: CtlBody): Promise<void> {
    const now = this.env.now();
    const ackCtl = (status: AckBody["status"], detail?: string) => this.ack({ ref: c.op, sessionId: c.sessionId, action: c.op, status, ...(detail ? { detail } : {}), stamps: { tReceive: now } });
    switch (c.op) {
      case "START": {
        const why = this.startRefusal(c.market!);
        if (why) {
          await ackCtl("REFUSED", why);
          await this.alert("warn", "START_REFUSED", `شروع کپی پذیرفته نشد: ${why}`);
          return;
        }
        this.p = { ...this.p, state: "ACTIVE", sessionId: c.sessionId, market: c.market!, startedAt: now, haltReason: null, baselineKeys: this.page!.snap.open.map(positionKey) };
        await this.env.db.putSession({ sessionId: c.sessionId!, market: c.market!, startedAt: now });
        await this.persist();
        await this.event("ACTIVE", `کپی فعال شد؛ ${this.p.baselineKeys.length} ردیف موجود Firefox به‌عنوان وضعیت اولیه ثبت شد و هرگز لمس نمی‌شود`);
        await ackCtl("BASELINE_RECORDED");
        return;
      }
      case "STOP":
        if (this.p.state === "ACTIVE" || this.p.state === "ARMING") this.p.state = "STOPPED";
        this.queue = [];
        await this.persist();
        await this.event("STOP", "کپی متوقف شد (از Chrome)؛ معاملات باز دست نخوردند");
        await ackCtl("OK");
        return;
      case "EMERGENCY_STOP":
        this.p.state = "EMERGENCY_STOP";
        await this.halt("توقف اضطراری از Chrome", "EMERGENCY");
        await ackCtl("OK");
        return;
      case "RESET":
        await this.reset();
        await ackCtl("OK");
        return;
    }
  }

  startRefusal(market: Market): string | null {
    if (this.p.halted) return `Firefox متوقف است (${this.p.haltReason ?? ""}) — ابتدا رفع توقف`;
    if (!this.page || !this.page.snap.readable.open) return REFUSE_FA.PAGE_NOT_READY;
    if (this.page.duplicateInstance) return "نسخهٔ دیگری از افزونه روی صفحهٔ Firefox فعال است";
    if (this.market !== market) return REFUSE_FA.MARKET_MISMATCH;
    if (market === "REAL" && this.realLock().locked) return REFUSE_FA.REAL_LOCKED;
    if (this.executing || this.needsReconcile) return "یک فرمان قبلی هنوز تطبیق نشده است";
    return null;
  }

  private async onCommand(cmd: Command, meta: DeliverMeta): Promise<void> {
    const now = this.env.now();
    const stamps: Stamps = { ...cmd.stamps, ...(meta.tHostIn !== undefined ? { tHostIn: meta.tHostIn } : {}), ...(meta.tHostOut !== undefined ? { tHostOut: meta.tHostOut } : {}), tReceive: now };
    const prior = await this.env.db.getCommand(cmd.idempotencyKey);
    if (prior) {
      await this.ack({ ref: cmd.idempotencyKey, sessionId: cmd.sessionId, correlationId: cmd.correlationId, action: cmd.action, status: "DUPLICATE", detail: `قبلاً: ${prior.status ?? prior.phase}`, stamps: { tReceive: now } });
      return;
    }
    const linked = await this.linkedOpen();
    const refuse = gateCommand(
      { action: cmd.action, sessionId: cmd.sessionId, market: cmd.market, ...(cmd.action === "OPEN_MARKET" ? { qty: cmd.qty } : {}), stamps: cmd.stamps },
      {
        active: this.p.state === "ACTIVE",
        halted: this.p.halted,
        sessionId: this.p.sessionId,
        pageMarket: this.market,
        pageReady: !!this.pagePort && !!this.page?.snap.readable.open,
        realUnlocked: !this.realLock().locked,
        linkedOpenCount: linked.length,
        now,
        settings: this.settings,
      },
    );
    await this.env.db.putCommand({ key: cmd.idempotencyKey, correlationId: cmd.correlationId, action: cmd.action, phase: "RECEIVED", cmd, stamps, receivedAt: now, updatedAt: now });
    if (refuse) {
      const age = cmd.stamps.tDetect !== undefined ? ` (${now - cmd.stamps.tDetect} ms)` : "";
      await this.finishCommand(cmd.idempotencyKey, cmd, stamps, { status: "REFUSED", detail: `${REFUSE_FA[refuse]}${refuse === "STALE" ? age : ""}` });
      return;
    }
    this.queue.push({ cmd, stamps });
    void this.pump();
  }

  private pumping = false;

  /** One command at a time; re-entrant calls (snapshot, new command, result) are coalesced by `pumping`. */
  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (!this.executing && this.pagePort && this.queue.length > 0) {
        const next = this.queue.shift()!;
        const { cmd } = next;
        if (this.p.halted || this.p.state !== "ACTIVE") {
          await this.finishCommand(cmd.idempotencyKey, cmd, next.stamps, { status: "REFUSED", detail: this.p.halted ? REFUSE_FA.HALTED : REFUSE_FA.NOT_ACTIVE });
          continue;
        }
        let slaveKey: string | undefined;
        if (cmd.action === "CLOSE") {
          const t = await this.env.db.getTrade(cmd.correlationId);
          if (!t || !t.slaveKey || t.slaveLeg !== "OPEN") {
            const status: CommandStatus = t?.slaveLeg === "CLOSED_EXTERNALLY" ? "ALREADY_CLOSED" : "NO_LINK";
            await this.finishCommand(cmd.idempotencyKey, cmd, next.stamps, { status, detail: status === "NO_LINK" ? "کپی این معامله در Firefox باز نشده بود؛ چیزی برای بستن نیست" : "ردیف کپی قبلاً بسته شده بود" });
            continue;
          }
          slaveKey = t.slaveKey;
        }
        const port = this.pagePort;
        if (!port) {
          this.queue.unshift(next);
          break;
        }
        const guard = setTimeout(() => {
          if (this.executing?.key === cmd.idempotencyKey) {
            this.executing = null;
            void this.finishCommand(cmd.idempotencyKey, cmd, next.stamps, { status: "UNKNOWN", detail: "صفحه در مهلت پاسخی نداد" }).then(() => this.pump());
          }
        }, this.settings.confirmTimeoutMs + 6000);
        this.executing = { key: cmd.idempotencyKey, pending: next, guard };
        port.post({ type: "exec", cmd, ...(slaveKey ? { slaveKey } : {}), confirmTimeoutMs: this.settings.confirmTimeoutMs, allowReal: !this.realLock().locked });
      }
    } finally {
      this.pumping = false;
    }
  }

  /** After a restart / page loss: EXECUTING commands are resolved from the real table, never re-clicked. */
  private async reconcile(): Promise<void> {
    this.needsReconcile = false;
    const open = this.page!.snap.open;
    const linkedKeys = new Set((await this.linkedOpen()).map((t) => t.slaveKey!));
    for (const c of await this.env.db.commandsInPhase("EXECUTING")) {
      if (c.cmd.action === "OPEN_MARKET") {
        const r = reconcileOpen({ side: c.cmd.side, qty: c.cmd.qty, tp: c.cmd.tp, sl: c.cmd.sl }, c.preKeys ?? multiset([]), open, linkedKeys);
        if (r.status === "CONFIRMED") {
          linkedKeys.add(r.key);
          await this.finishCommand(c.key, c.cmd, c.stamps, { status: "CONFIRMED", slaveKey: r.key, slavePrice: r.row.price, slaveTime: r.row.time, detail: "با تطبیق پس از قطع تأیید شد" });
          await this.alert("warn", "RECONCILED", "فرمان بازکردنِ نیمه‌کاره با تطبیق جدول Firefox تأیید شد (دوباره کلیک نشد)", c.correlationId);
        } else
          await this.finishCommand(c.key, c.cmd, c.stamps, {
            status: r.status === "AMBIGUOUS" ? "MISMATCH" : "FAILED_NOT_SENT",
            detail: r.status === "AMBIGUOUS" ? "تطبیق پس از قطع مبهم بود" : "تطبیق پس از قطع: معامله در Firefox باز نشده بود (دوباره اجرا نمی‌شود)",
          });
      } else {
        const t = await this.env.db.getTrade(c.correlationId);
        const still = t?.slaveKey && open.some((p) => positionKey(p) === t.slaveKey);
        await this.finishCommand(c.key, c.cmd, c.stamps, still ? { status: "UNKNOWN", detail: "تطبیق پس از قطع: ردیف هنوز باز است" } : { status: "CONFIRMED_ROW_GONE", detail: "تطبیق پس از قطع: ردیف بسته شده است" });
      }
    }
  }

  /** A copied row that vanished without our close (site TP/SL, settlement): record it, alert, no action. */
  private async detectExternalCloses(): Promise<void> {
    if (!this.page?.snap.readable.open) return;
    const keys = new Set(this.page.snap.open.map(positionKey));
    const busyCorr = this.executing?.pending.cmd.correlationId;
    for (const t of await this.linkedOpen()) {
      if (keys.has(t.slaveKey!) || t.correlationId === busyCorr) continue;
      await this.env.db.updateTrade(t.correlationId, (x) => ({ ...x, slaveLeg: "CLOSED_EXTERNALLY", updatedAt: this.env.now() }));
      await this.alert("warn", "CLOSED_EXTERNALLY", "معاملهٔ کپی‌شده در Firefox بدون فرمان کپی‌کننده بسته شد (حد سود/ضرر یا تسویهٔ سایت)", t.correlationId);
    }
  }

  // ── local UI actions ──

  async stop(): Promise<void> {
    if (this.p.state === "ACTIVE" || this.p.state === "ARMING") this.p.state = "STOPPED";
    this.queue = [];
    await this.persist();
    await this.event("STOP", "کپی در Firefox متوقف شد؛ معاملات باز دست نخوردند");
    await this.sendStatus();
  }

  async emergency(): Promise<void> {
    this.p.state = "EMERGENCY_STOP";
    await this.halt("توقف اضطراری توسط کاربر در Firefox", "EMERGENCY");
  }

  async reset(): Promise<void> {
    if (this.executing || this.needsReconcile) {
      await this.alert("warn", "RESET_REFUSED", "یک فرمان هنوز تطبیق نشده؛ صفحهٔ DaryaGold را در Firefox باز کنید تا تطبیق انجام شود");
      return;
    }
    this.p.halted = false;
    this.p.haltReason = null;
    if (this.p.state === "EMERGENCY_STOP" || this.p.state === "STOPPED") this.p.state = "IDLE";
    this.pagePort?.post({ type: "halt", halted: false });
    await this.persist();
    await this.event("RESET", "توقف Firefox برداشته شد");
    await this.sendStatus();
  }

  async viewModel(): Promise<ViewModel> {
    const trades = await this.env.db.trades(300);
    const stats = computeStats(await this.env.db.trades(5000));
    this.cyclesCache = stats.demoCycles;
    const last = trades.find((t) => t.openStatus === "CONFIRMED" && t.open.tDetect !== undefined && t.open.tConfirm !== undefined);
    const linked = trades.filter((t) => t.slaveLeg === "OPEN").length;
    return {
      product: PRODUCT_NAME,
      role: "SLAVE",
      version: VERSION,
      fixture: this.env.fixture,
      copier: { state: this.p.state, sessionId: this.p.sessionId, market: this.p.market, startedAt: this.p.startedAt, halted: this.p.halted, haltReason: this.p.haltReason },
      transport: this.env.transport.status(),
      self: this.selfStatus(linked),
      peer: this.peer ? { ...this.peer, fresh: this.peerFresh() } : null,
      canStart: { ok: false, reasons: ["شروع کپی از پنجرهٔ افزونه در Chrome انجام می‌شود"] },
      activeCopies: linked,
      pendingOrders: this.peer?.body.account.ordersCount ?? null,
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
