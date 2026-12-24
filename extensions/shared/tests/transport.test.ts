/**
 * NativeTransport against a fake chrome.runtime.connectNative port (no real host): the peer/link state the
 * UI shows must follow the host's pushes AND be re-queried, so a missed "peer up" push cannot leave
 * «مرورگر دیگر: وصل نیست» on screen (owner's Windows report, 0.4.0).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NativeTransport } from "../transport";
import { linkSummary } from "../ui/views";

type Msg = Record<string, unknown> & { type: string; ref?: number };

class FakePort {
  sent: Msg[] = [];
  private msgCbs: Array<(m: Msg) => void> = [];
  onMessage = { addListener: (cb: (m: Msg) => void) => void this.msgCbs.push(cb) };
  onDisconnect = { addListener: () => undefined };
  constructor(private answer: (m: Msg) => Msg | null) {}
  postMessage(m: Msg) {
    this.sent.push(m);
    const r = this.answer(m);
    if (r) queueMicrotask(() => this.push({ ...r, ref: m.ref }));
  }
  push(m: Msg) {
    for (const cb of this.msgCbs) cb(m);
  }
}

let hostPeer = "down";
let hostLink: Record<string, unknown> = { state: "LISTENING", pipe: "\\\\.\\pipe\\dgsc-copier-S-1-5-21-1", mode: "server", attempts: 1 };
let supportsStatus = true;
let port: FakePort;

function answer(m: Msg): Msg | null {
  const base = { peer: hostPeer, link: hostLink, pairing: "9efa-9a47", version: "0.4.1", role: "MASTER" };
  if (m.type === "hello") return { type: "hello", ...base };
  if (m.type === "ping") return { type: "pong", ...base };
  if (m.type === "status") return supportsStatus ? { type: "status", ...base } : { type: "error", error: "UNSUPPORTED" };
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  hostPeer = "down";
  supportsStatus = true;
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      connectNative: () => {
        port = new FakePort(answer);
        return port;
      },
      lastError: undefined,
    },
  };
});
afterEach(() => {
  vi.useRealTimers();
});

describe("NativeTransport peer/link state", () => {
  it("takes link state from hello and from link pushes", async () => {
    const t = new NativeTransport();
    t.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(t.status().host).toBe("connected");
    expect(t.status().link?.state).toBe("LISTENING");
    port.push({ type: "link", link: { state: "LISTENING", pipe: "p", lastError: "handshake: read hello: i/o timeout" } });
    expect(t.status().link?.lastError).toContain("i/o timeout");
    expect(linkSummary(t.status())).toContain("آخرین خطا");
    port.push({ type: "link", link: { state: "UP", pipe: "p" } });
    expect(t.status().peer).toBe("up");
  });

  it("re-queries the host, so a lost 'peer up' push is corrected within one poll", async () => {
    const t = new NativeTransport();
    t.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(t.status().peer).toBe("down");
    hostPeer = "up"; // the link came up but the push never reached us
    hostLink = { state: "UP", pipe: "p" };
    await vi.advanceTimersByTimeAsync(NativeTransport.STATUS_POLL_MS + 10);
    expect(t.status().peer).toBe("up");
    expect(t.status().rttMs).not.toBeNull();
    expect(port.sent.some((m) => m.type === "status")).toBe(true);
  });

  it("falls back to ping for a 0.4.0 host without the status query", async () => {
    supportsStatus = false;
    const t = new NativeTransport();
    t.start();
    await vi.advanceTimersByTimeAsync(10);
    hostPeer = "up";
    await vi.advanceTimersByTimeAsync(NativeTransport.STATUS_POLL_MS + 10);
    expect(t.status().peer).toBe("up");
    expect(port.sent.some((m) => m.type === "ping")).toBe(true);
  });
});
