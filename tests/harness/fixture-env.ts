/**
 * FIXTURE plumbing shared by the vitest integration test and the Playwright E2E harness. Never shipped.
 *  - portPair: an in-page stand-in for chrome.runtime.Port (async delivery like the real one).
 *  - FixtureTransport: a Transport whose wire is supplied by the test (in-memory link or Playwright relay).
 *    It applies the same one-way kind table as dgsc-host so a test cannot pass what the host would refuse.
 *  - memKV: storage stand-in.
 */
import type { WireBody, Role } from "../../packages/core/src/wire";
import type { PortLike } from "../../extensions/shared/messages";
import type { DeliverMeta, Transport, TransportStatus } from "../../extensions/shared/transport";
import type { KV } from "../../extensions/shared/runtime-base";

export function portPair<A, B>(): [PortLike<A, B>, PortLike<B, A>] {
  const aCbs: Array<(m: A) => void> = [];
  const bCbs: Array<(m: B) => void> = [];
  const aDis: Array<() => void> = [];
  const bDis: Array<() => void> = [];
  const clone = <T>(m: T): T => JSON.parse(JSON.stringify(m)) as T;
  const a: PortLike<A, B> = { post: (m) => queueMicrotask(() => bCbs.forEach((cb) => cb(clone(m)))), onMessage: (cb) => aCbs.push(cb), onDisconnect: (cb) => aDis.push(cb) };
  const b: PortLike<B, A> = { post: (m) => queueMicrotask(() => aCbs.forEach((cb) => cb(clone(m)))), onMessage: (cb) => bCbs.push(cb), onDisconnect: (cb) => bDis.push(cb) };
  (a as unknown as { disconnect: () => void }).disconnect = () => [...aDis, ...bDis].forEach((cb) => cb());
  return [a, b];
}

export const ALLOWED: Record<Role, string[]> = { MASTER: ["cmd", "ctl", "hb"], SLAVE: ["ack", "status", "hb"] };

export class FixtureTransport implements Transport {
  private deliverCbs: Array<(b: unknown, m: DeliverMeta) => void> = [];
  private statusCbs: Array<(s: TransportStatus) => void> = [];
  private st: TransportStatus = { host: "connected", peer: "up", link: null, pairing: "FIXT-URE0", error: null, hostVersion: "FIXTURE", rttMs: 0, label: "FIXTURE" };
  sent: WireBody[] = [];
  constructor(
    private readonly role: Role,
    private readonly wire: (body: WireBody, tHostIn: number) => void,
  ) {}
  start() {}
  status() {
    return { ...this.st };
  }
  onDeliver(cb: (b: unknown, m: DeliverMeta) => void) {
    this.deliverCbs.push(cb);
  }
  onStatus(cb: (s: TransportStatus) => void) {
    this.statusCbs.push(cb);
  }
  setPeer(up: boolean) {
    this.st = { ...this.st, peer: up ? "up" : "down" };
    this.statusCbs.forEach((cb) => cb(this.status()));
  }
  async send(body: WireBody) {
    if (!ALLOWED[this.role].includes(body.kind)) return { ok: false as const, error: "DIRECTION" };
    if (this.st.peer !== "up") return { ok: false as const, error: "NO_PEER" };
    const tHostIn = Date.now();
    this.sent.push(body);
    this.wire(JSON.parse(JSON.stringify(body)) as WireBody, tHostIn);
    return { ok: true as const, tHostIn };
  }
  /** Called by the test wire with a body from the other side. */
  deliver(body: unknown, tHostIn: number) {
    const meta = { tHostIn, tHostOut: Date.now() };
    this.deliverCbs.forEach((cb) => cb(body, meta));
  }
  async ping() {
    return this.st.peer === "up" ? 0 : null;
  }
}

export function memKV(): KV & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = {};
  return {
    data,
    get: async <T>(k: string) => (k in data ? (JSON.parse(JSON.stringify(data[k])) as T) : undefined),
    set: async (k, v) => {
      data[k] = JSON.parse(JSON.stringify(v));
    },
  };
}
