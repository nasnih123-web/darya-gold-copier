/**
 * Content-script runtime shared by both extensions (and the FIXTURE harness).
 *  - Event-driven: a MutationObserver batches DOM changes; a snapshot is posted only when identity-relevant
 *    data changed (live «سود/زیان» ticks are ignored). No DOM polling. A 20 s keepalive message keeps a
 *    non-persistent background awake while the page is open; it reads nothing.
 *  - SLAVE only: hosts the Executor, which acts solely on {type:"exec"} from its own background.
 */
import { DOM_PREFIX } from "../../packages/core/src/constants";
import type { Role } from "../../packages/core/src/wire";
import type { Executor, ExecutorDeps } from "./executor";
import type { BgToPage, PageToBg, PortLike } from "./messages";
import { readPage } from "./page-read";

export interface ContentDeps {
  doc: Document;
  win: Window;
  now: () => number;
  href: () => string;
}

/**
 * `makeExecutor` is passed only by the SLAVE entry, so the master bundle contains no executor code at all
 * (scripts/validate.mjs checks the built master content script for click/typing code).
 */
export function runContent(role: Role, port: PortLike<BgToPage, PageToBg>, d: ContentDeps, makeExecutor?: (deps: ExecutorDeps) => Executor): { executor: Executor | null; stop: () => void } {
  const marker = `data-${DOM_PREFIX}instance`;
  const root = d.doc.documentElement;
  // Another instance already marked this document (a second install, or an orphan left by reloading the
  // extension without reloading the page) ⇒ this one only reports and never acts.
  const duplicateInstance = root.hasAttribute(marker);
  if (!duplicateInstance) root.setAttribute(marker, `${role}:${Math.random().toString(36).slice(2, 10)}`);

  let halted = true; // until the background says otherwise
  let lastSig = "";
  let scheduled = false;
  const post = (force = false) => {
    scheduled = false;
    const tDetect = d.now();
    const r = readPage(d.doc, d.href());
    if (!force && r.signature === lastSig) return;
    lastSig = r.signature;
    port.post({ type: "snapshot", page: r.page, snap: r.snap, errors: r.errors, duplicateInstance, tDetect });
  };

  const waiters = new Map<string, (v: { ok: boolean; reason?: string }) => void>();
  const executor =
    role === "SLAVE" && makeExecutor
      ? makeExecutor({
          doc: d.doc,
          win: d.win,
          now: d.now,
          href: d.href,
          isHalted: () => halted,
          duplicateInstance: () => duplicateInstance,
          clicked: (key, tClick) => port.post({ type: "clicked", key, tClick }),
          arm: (key, preKeys) =>
            new Promise((resolve) => {
              const t = setTimeout(() => {
                waiters.delete(key);
                resolve({ ok: false, reason: "پس‌زمینه پاسخ نداد" });
              }, 3000);
              waiters.set(key, (v) => {
                clearTimeout(t);
                resolve(v);
              });
              port.post({ type: "arm", key, preKeys });
            }),
        })
      : null;

  port.onMessage((m) => {
    switch (m.type) {
      case "config":
        halted = m.halted;
        post(true);
        return;
      case "halt":
        halted = m.halted;
        return;
      case "armed":
        waiters.get(m.key)?.({ ok: m.ok, ...(m.reason ? { reason: m.reason } : {}) });
        waiters.delete(m.key);
        return;
      case "exec": {
        if (!executor) return; // the master has no executor at all
        const key = m.cmd.idempotencyKey;
        const run = m.cmd.action === "OPEN_MARKET" ? executor.open(m.cmd, m.confirmTimeoutMs, m.allowReal) : executor.close(m.cmd, m.slaveKey ?? "", m.confirmTimeoutMs, m.allowReal);
        void run.then(
          (result) => {
            port.post({ type: "result", key, result });
            post(true);
          },
          (e: unknown) => port.post({ type: "result", key, result: { status: "UNKNOWN", detail: `خطای داخلی: ${e instanceof Error ? e.message : String(e)}` } }),
        );
        return;
      }
    }
  });

  const obs = new MutationObserver(() => {
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(() => post());
    }
  });
  obs.observe(d.doc.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-selected", "hidden", "style", "class", "data-state"] });
  const keep = setInterval(() => port.post({ type: "keepalive" }), 20_000);
  post(true);
  return {
    executor,
    stop: () => {
      obs.disconnect();
      clearInterval(keep);
    },
  };
}
