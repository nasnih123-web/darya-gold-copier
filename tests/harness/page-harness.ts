/**
 * FIXTURE E2E harness, injected into a simulated DaryaGold page in Playwright. It runs the REAL runtime
 * classes (MasterRuntime / SlaveRuntime), the REAL content runtime and executor, and the page's real
 * IndexedDB — only the transport is replaced: bodies leave through window.__dgscOut (a Playwright binding
 * that relays to the other browser context) and arrive through window.__dgscIn. Labelled FIXTURE everywhere.
 */
import { CopierDB } from "../../extensions/shared/db";
import { MasterRuntime } from "../../extensions/shared/master-runtime";
import { SlaveRuntime } from "../../extensions/shared/slave-runtime";
import { runContent } from "../../extensions/shared/content-runtime";
import { Executor } from "../../extensions/shared/executor";
import type { BgToPage, PageToBg } from "../../extensions/shared/messages";
import { FixtureTransport, memKV, portPair } from "./fixture-env";
import type { Role, WireBody } from "../../packages/core/src/wire";

declare global {
  interface Window {
    __dgscOut: (body: WireBody, tHostIn: number) => Promise<void>;
    __dgscIn: (body: unknown, tHostIn: number) => void;
    __dgsc: { role: Role; rt: MasterRuntime | SlaveRuntime; transport: FixtureTransport; ready: boolean; notes: string[] };
  }
}

export async function startHarness(role: Role): Promise<void> {
  const transport = new FixtureTransport(role, (body, t) => void window.__dgscOut(body, t));
  window.__dgscIn = (body, t) => transport.deliver(body, t);
  const notes: string[] = [];
  const env = {
    role,
    fixture: true,
    now: () => Date.now(),
    local: memKV(),
    session: memKV(),
    db: await CopierDB.open(`dgsc-e2e-${role}-${Date.now()}`),
    transport,
    notify: (_t: string, m: string) => void notes.push(m),
    realPermission: async () => false,
    ensureRealContentScript: async () => undefined,
    changed: () => undefined,
  };
  const rt = role === "MASTER" ? new MasterRuntime(env) : new SlaveRuntime(env);
  await rt.init();
  const [bgEnd, pageEnd] = portPair<PageToBg, BgToPage>();
  rt.attachPage(bgEnd);
  runContent(role, pageEnd, { doc: document, win: window, now: () => Date.now(), href: () => location.href }, role === "SLAVE" ? (d) => new Executor(d) : undefined);
  window.__dgsc = { role, rt, transport, ready: true, notes };
}
