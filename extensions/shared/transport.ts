/**
 * Transport between the two backgrounds.
 *  - NativeTransport: chrome.runtime.connectNative("ir.dgsc.copier_host") ⇄ dgsc-host.exe ⇄ pipe ⇄ other host.
 *    Push only (no polling). Reconnects with backoff when the host is missing or exits.
 *  - The FIXTURE E2E harness provides its own Transport (Playwright relay); it is never shipped.
 */
import { NATIVE_HOST_NAME } from "../../packages/core/src/constants";
import type { WireBody } from "../../packages/core/src/wire";

export interface TransportStatus {
  host: "connecting" | "connected" | "disconnected";
  peer: "up" | "down";
  pairing: string | null;
  error: string | null;
  hostVersion: string | null;
  rttMs: number | null;
  label: "NATIVE" | "FIXTURE";
}

export interface DeliverMeta {
  tHostIn?: number;
  tHostOut?: number;
}

export interface Transport {
  start(): void;
  send(body: WireBody): Promise<{ ok: true; tHostIn?: number } | { ok: false; error: string }>;
  onDeliver(cb: (body: unknown, meta: DeliverMeta) => void): void;
  onStatus(cb: (s: TransportStatus) => void): void;
  status(): TransportStatus;
  ping(): Promise<number | null>;
}

type HostMsg = { type: string; ref?: number; [k: string]: unknown };

export class NativeTransport implements Transport {
  private port: chrome.runtime.Port | null = null;
  private st: TransportStatus = { host: "disconnected", peer: "down", pairing: null, error: null, hostVersion: null, rttMs: null, label: "NATIVE" };
  private ref = 0;
  private waiting = new Map<number, (m: HostMsg) => void>();
  private deliverCbs: Array<(b: unknown, m: DeliverMeta) => void> = [];
  private statusCbs: Array<(s: TransportStatus) => void> = [];
  private backoff = 1000;
  private timer: ReturnType<typeof setTimeout> | null = null;

  status() {
    return { ...this.st };
  }
  onDeliver(cb: (b: unknown, m: DeliverMeta) => void) {
    this.deliverCbs.push(cb);
  }
  onStatus(cb: (s: TransportStatus) => void) {
    this.statusCbs.push(cb);
  }
  private set(p: Partial<TransportStatus>) {
    this.st = { ...this.st, ...p };
    for (const cb of this.statusCbs) cb(this.status());
  }

  start() {
    if (this.port) return;
    this.set({ host: "connecting" });
    let port: chrome.runtime.Port;
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
    } catch (e) {
      this.set({ host: "disconnected", peer: "down", error: String(e) });
      this.retry();
      return;
    }
    this.port = port;
    port.onMessage.addListener((m: HostMsg) => this.onHost(m));
    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError?.message ?? "host exited";
      this.port = null;
      for (const [, w] of this.waiting) w({ type: "error", error: "HOST_DISCONNECTED" });
      this.waiting.clear();
      this.set({ host: "disconnected", peer: "down", error: err });
      this.retry();
    });
    this.request({ type: "hello" }).then((m) => {
      if (m.type === "hello") {
        this.backoff = 1000;
        this.set({ host: "connected", peer: m["peer"] === "up" ? "up" : "down", pairing: (m["pairing"] as string) ?? null, error: (m["pairingError"] as string) ?? null, hostVersion: (m["version"] as string) ?? null });
      }
    });
  }

  private retry() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.start();
    }, this.backoff);
    this.backoff = Math.min(this.backoff * 2, 15000);
  }

  private onHost(m: HostMsg) {
    if (typeof m.ref === "number" && this.waiting.has(m.ref)) {
      const w = this.waiting.get(m.ref)!;
      this.waiting.delete(m.ref);
      w(m);
      return;
    }
    if (m.type === "peer") this.set({ peer: m["status"] === "up" ? "up" : "down" });
    else if (m.type === "deliver") for (const cb of this.deliverCbs) cb(m["body"], { tHostIn: m["tHostIn"] as number, tHostOut: m["tHostOut"] as number });
    else if (m.type === "error" && m["error"] === "PIPE_REJECT") this.set({ error: `PIPE_REJECT:${String(m["reason"])}` });
  }

  private request(msg: Record<string, unknown>, timeoutMs = 3000): Promise<HostMsg> {
    const port = this.port;
    if (!port) return Promise.resolve({ type: "error", error: "HOST_DISCONNECTED" });
    const ref = ++this.ref;
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        this.waiting.delete(ref);
        resolve({ type: "error", error: "HOST_TIMEOUT" });
      }, timeoutMs);
      this.waiting.set(ref, (m) => {
        clearTimeout(t);
        resolve(m);
      });
      try {
        port.postMessage({ ...msg, ref });
      } catch {
        clearTimeout(t);
        this.waiting.delete(ref);
        resolve({ type: "error", error: "HOST_DISCONNECTED" });
      }
    });
  }

  async send(body: WireBody) {
    const m = await this.request({ type: "send", body });
    if (m.type === "sent") return { ok: true as const, tHostIn: m["tHostIn"] as number };
    return { ok: false as const, error: String(m["error"] ?? "UNKNOWN") };
  }

  async ping(): Promise<number | null> {
    const t0 = Date.now();
    const m = await this.request({ type: "ping", t: t0 });
    if (m.type !== "pong") return null;
    const rtt = Date.now() - t0;
    this.set({ rttMs: rtt, peer: m["peer"] === "up" ? "up" : "down", pairing: (m["pairing"] as string) ?? this.st.pairing });
    return rtt;
  }
}
