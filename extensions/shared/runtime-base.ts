/**
 * Shared background runtime pieces (both browsers): environment abstraction, settings, alerts, onboarding
 * and the real-market lock, the page port, and the view model the popup/options pages render.
 * The same classes run in the extension backgrounds and in the FIXTURE harness (tests) — only BgEnv differs.
 */
import { PRODUCT_NAME, STORAGE_PREFIX, VERSION } from "../../packages/core/src/constants";
import { evaluateRealLock, MIN_SIMULATION_CYCLES, REAL_LOCK_REASON_FA, type RealLockReason } from "../../packages/core/src/real-lock";
import { normalizeSettings, type Settings } from "../../packages/core/src/settings";
import { computeStats, type CopierStats, type TradeRecord } from "../../packages/core/src/stats";
import type { CopierState } from "../../packages/core/src/state";
import type { EngineSnapshot } from "../../packages/core/src/master-engine";
import type { PageKind } from "../../packages/core/src/url";
import type { AccountStatus, HbBody, Market, Role, StatusBody } from "../../packages/core/src/wire";
import type { AlertLevel, AlertRecord, CopierDB, EventRecord } from "./db";
import type { BgToPage, PageToBg, PortLike } from "./messages";
import type { Transport, TransportStatus } from "./transport";

export interface KV {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

export interface BgEnv {
  role: Role;
  fixture: boolean;
  now(): number;
  local: KV;
  session: KV;
  db: CopierDB;
  transport: Transport;
  notify(title: string, text: string): void;
  realPermission(): Promise<boolean>;
  ensureRealContentScript(granted: boolean): Promise<void>;
  changed(): void;
}

export const K = {
  settings: `${STORAGE_PREFIX}settings`,
  onboarding: `${STORAGE_PREFIX}onboarding`,
  master: `${STORAGE_PREFIX}master`,
  slave: `${STORAGE_PREFIX}slave`,
  alive: `${STORAGE_PREFIX}alive`,
} as const;

export interface OnboardingState {
  accountsConfirmedAt?: number;
  linkTestOkAt?: number;
  rulesDeclared: boolean;
  rulesDeclaredAt?: number;
  step7Phrase: string;
  step7At?: number;
}

export interface PeerInfo {
  body: HbBody | StatusBody;
  receivedAt: number;
}

export interface PageInfo {
  page: PageKind;
  snap: EngineSnapshot;
  errors: string[];
  duplicateInstance: boolean;
  at: number;
}

export type StepState = "done" | "current" | "todo" | "locked";
export interface ViewModel {
  product: string;
  role: Role;
  version: string;
  fixture: boolean;
  copier: { state: CopierState; sessionId: string | null; market: Market | null; startedAt: number | null; halted: boolean; haltReason: string | null };
  transport: TransportStatus;
  self: AccountStatus;
  peer: (PeerInfo & { fresh: boolean }) | null;
  canStart: { ok: boolean; reasons: string[] };
  activeCopies: number;
  pendingOrders: number | null;
  lastLatencyMs: number | null;
  lastOp: string | null;
  alerts: AlertRecord[];
  events: EventRecord[];
  trades: TradeRecord[];
  stats: CopierStats;
  settings: Settings;
  onboarding: { state: OnboardingState; steps: StepState[]; cycles: number; minCycles: number };
  lock: { locked: boolean; reasons: string[]; permission: boolean };
}

export const PEER_FRESH_MS = 6000;

export abstract class RuntimeBase {
  settings: Settings = normalizeSettings(undefined);
  onboarding: OnboardingState = { rulesDeclared: false, step7Phrase: "" };
  page: PageInfo | null = null;
  pagePort: PortLike<PageToBg, BgToPage> | null = null;
  peer: PeerInfo | null = null;
  realPermission = false;
  protected cyclesCache = 0;

  constructor(readonly env: BgEnv) {}

  async initBase(): Promise<void> {
    this.settings = normalizeSettings(await this.env.local.get(K.settings));
    this.onboarding = { rulesDeclared: false, step7Phrase: "", ...((await this.env.local.get<OnboardingState>(K.onboarding)) ?? {}) };
    this.realPermission = await this.env.realPermission();
    await this.env.ensureRealContentScript(this.realPermission);
    await this.env.db.prune(this.env.now() - this.settings.retentionDays * 86_400_000);
    this.cyclesCache = computeStats(await this.env.db.trades(5000)).demoCycles;
  }

  get market(): Market | null {
    if (this.page?.page === "DEMO_MAZANEH") return "DEMO";
    if (this.page?.page === "REAL_MAZANEH") return "REAL";
    return null;
  }

  realLock() {
    return evaluateRealLock({ step7Phrase: this.onboarding.step7Phrase, rulesDeclared: this.onboarding.rulesDeclared, simulationCyclesOk: this.cyclesCache, realHostPermissionGranted: this.realPermission });
  }

  async alert(level: AlertLevel, code: string, text: string, correlationId?: string): Promise<void> {
    await this.env.db.addAlert({ at: this.env.now(), level, code, text, ...(correlationId ? { correlationId } : {}) });
    if (level !== "info" && this.settings.notifications) this.env.notify(PRODUCT_NAME, text);
    this.env.changed();
  }
  async event(type: string, text: string, correlationId?: string): Promise<void> {
    await this.env.db.addEvent({ at: this.env.now(), type, text, ...(correlationId ? { correlationId } : {}) });
  }

  attachPage(port: PortLike<PageToBg, BgToPage>): void {
    this.pagePort = port;
    port.onMessage((m) => void this.onPageMessage(m));
    port.onDisconnect(() => {
      if (this.pagePort === port) {
        this.pagePort = null;
        this.page = null;
        void this.onPageGone();
        this.env.changed();
      }
    });
    port.post(this.pageConfig());
  }

  abstract pageConfig(): BgToPage;
  abstract onPageMessage(m: PageToBg): Promise<void>;
  protected async onPageGone(): Promise<void> {}

  selfStatus(linkedOpenCount: number): AccountStatus {
    const p = this.page;
    return {
      role: this.env.role,
      page: p ? p.page : "NONE",
      tablesReadable: p ? p.snap.readable : { open: false, orders: false, history: false },
      openCount: p?.snap.readable.open ? p.snap.open.length : null,
      ordersCount: p?.snap.readable.orders ? p.snap.orders.length : null,
      linkedOpenCount,
      parseErrors: p?.errors ?? [],
      duplicateInstance: p?.duplicateInstance ?? false,
      ...(this.env.role === "SLAVE" ? { realUnlocked: !this.realLock().locked } : {}),
      at: this.env.now(),
    };
  }

  peerFresh(): boolean {
    return !!this.peer && this.env.now() - this.peer.receivedAt < PEER_FRESH_MS;
  }

  async saveSettings(s: unknown): Promise<void> {
    this.settings = normalizeSettings({ ...this.settings, ...(s as object) });
    await this.env.local.set(K.settings, this.settings);
    this.env.changed();
  }

  async updateOnboarding(patch: Partial<OnboardingState>): Promise<void> {
    this.onboarding = { ...this.onboarding, ...patch };
    await this.env.local.set(K.onboarding, this.onboarding);
    this.env.changed();
  }

  async setRealPermission(granted: boolean): Promise<void> {
    this.realPermission = granted;
    await this.env.ensureRealContentScript(granted);
    this.env.changed();
  }

  async testLink(): Promise<{ ok: boolean; rttMs: number | null; reasons: string[] }> {
    const rtt = await this.env.transport.ping();
    const st = this.env.transport.status();
    const reasons: string[] = [];
    if (rtt === null) reasons.push("میزبان محلی پاسخ نداد (dgsc-host نصب نیست یا اجرا نشد)");
    if (st.peer !== "up") reasons.push("مرورگر دیگر به میزبان وصل نیست");
    if (!this.peerFresh()) reasons.push("وضعیت مرورگر دیگر دریافت نشده است");
    const peerPairing = this.peer?.body.pairing ?? null;
    if (st.pairing && peerPairing && st.pairing !== peerPairing) reasons.push("کد جفت‌سازی دو طرف یکی نیست");
    const ok = reasons.length === 0;
    if (ok) await this.updateOnboarding({ linkTestOkAt: this.env.now() });
    return { ok, rttMs: rtt, reasons };
  }

  steps(cycles: number): StepState[] {
    const peerSeen = !!this.peer;
    const loggedIn = !!this.page?.snap.readable.open && !!this.peer?.body.account.tablesReadable.open;
    const done = [
      this.env.role === "MASTER" ? true : peerSeen,
      this.env.role === "SLAVE" ? true : peerSeen,
      loggedIn,
      !!this.onboarding.accountsConfirmedAt,
      !!this.onboarding.linkTestOkAt,
      cycles >= MIN_SIMULATION_CYCLES,
      !this.realLock().locked,
    ];
    const first = done.findIndex((d) => !d);
    return done.map((d, i) => (d ? "done" : i === first ? (i === 6 ? "locked" : "current") : i === 6 ? "locked" : "todo"));
  }

  lockView() {
    const l = this.realLock();
    return { locked: l.locked, reasons: l.reasons.map((r: RealLockReason) => REAL_LOCK_REASON_FA[r]), permission: this.realPermission };
  }

  /** Marks this browser session as alive; false means the browser was restarted since the last run. */
  async markAlive(): Promise<boolean> {
    const was = await this.env.session.get<boolean>(K.alive);
    await this.env.session.set(K.alive, true);
    return !!was;
  }
}

export const ROLE_VERSION = VERSION;
