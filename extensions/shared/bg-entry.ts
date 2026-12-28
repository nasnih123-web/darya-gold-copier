/**
 * Extension background entry (Chrome MV3 service worker / Firefox MV3 background scripts): builds the real
 * environment (storage, IndexedDB, native transport, notifications, permissions) and wires the runtime to
 * the page port, the popup/options pages and the emergency-stop keyboard command.
 */
import { REAL_MAZANEH_URL } from "../../packages/core/src/url";
import type { Role } from "../../packages/core/src/wire";
import { CopierDB } from "./db";
import { MasterRuntime } from "./master-runtime";
import { PAGE_PORT, type BgToPage, type PageToBg, type PortLike } from "./messages";
import type { BgEnv, KV } from "./runtime-base";
import { SlaveRuntime } from "./slave-runtime";
import { NativeTransport } from "./transport";
import type { UiRequest } from "./ui-protocol";

export const REAL_PATTERN = `${REAL_MAZANEH_URL}*`;
const REAL_SCRIPT_ID = "dgsc-real";
export const KEEPALIVE_ALARM = "dgsc-keepalive";

const kv = (area: chrome.storage.StorageArea): KV => ({
  get: async <T>(k: string) => (await area.get(k))[k] as T | undefined,
  set: (k, v) => area.set({ [k]: v }),
});

function wrapPort(p: chrome.runtime.Port): PortLike<PageToBg, BgToPage> {
  return {
    post: (m) => {
      try {
        p.postMessage(m);
      } catch {
        /* page gone */
      }
    },
    onMessage: (cb) => p.onMessage.addListener((m: PageToBg) => cb(m)),
    onDisconnect: (cb) => p.onDisconnect.addListener(() => cb()),
  };
}

/**
 * MV3: every listener is registered synchronously on startup (a service worker woken by a page connecting
 * must find its onConnect listener); work is queued behind `ready` until the database and runtime exist.
 */
export function startExtensionBackground(role: Role): void {
  let changedTimer: ReturnType<typeof setTimeout> | null = null;
  const init = async (): Promise<MasterRuntime | SlaveRuntime> => {
    const env: BgEnv = {
      role,
      fixture: false,
      now: () => Date.now(),
      local: kv(chrome.storage.local),
      session: kv(chrome.storage.session),
      db: await CopierDB.open(),
      transport: new NativeTransport(),
      notify: (title, message) => {
        try {
          void chrome.notifications.create({ type: "basic", iconUrl: chrome.runtime.getURL("icons/icon-128.png"), title, message });
        } catch {
          /* notifications unavailable */
        }
      },
      realPermission: () => chrome.permissions.contains({ origins: [REAL_PATTERN] }),
      ensureRealContentScript: async (granted) => {
        const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [REAL_SCRIPT_ID] }).catch(() => []);
        if (granted && existing.length === 0) await chrome.scripting.registerContentScripts([{ id: REAL_SCRIPT_ID, matches: [REAL_PATTERN], js: ["content.js"], runAt: "document_idle" }]).catch(() => undefined);
        if (!granted && existing.length > 0) await chrome.scripting.unregisterContentScripts({ ids: [REAL_SCRIPT_ID] }).catch(() => undefined);
      },
      changed: () => {
        if (changedTimer) return;
        changedTimer = setTimeout(() => {
          changedTimer = null;
          chrome.runtime.sendMessage({ type: "dgsc.changed" }).catch(() => undefined);
        }, 150);
      },
    };
    const rt = role === "MASTER" ? new MasterRuntime(env) : new SlaveRuntime(env);
    await rt.init();
    return rt;
  };
  // A failed start (e.g. IndexedDB unavailable for a moment in Firefox) used to leave a rejected promise
  // forever, so the options page kept showing «پس‌زمینه… پاسخ نداده». Now the next request retries, and
  // the UI receives the real error text.
  let readyP: Promise<MasterRuntime | SlaveRuntime> | null = null;
  const ready = (): Promise<MasterRuntime | SlaveRuntime> => {
    if (!readyP) {
      readyP = init().catch((e: unknown) => {
        readyP = null;
        throw new Error(`BG_INIT: ${e instanceof Error ? e.message : String(e)}`);
      });
    }
    return readyP;
  };
  void ready().catch(() => undefined);

  chrome.runtime.onInstalled.addListener((d) => {
    if (d.reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL("options.html#onboarding") });
  });
  chrome.runtime.onConnect.addListener((p) => {
    if (p.name !== PAGE_PORT || p.sender?.id !== chrome.runtime.id || !p.sender?.tab) return;
    const port = wrapPort(p);
    // Buffer page messages until the runtime is ready, then hand the port over.
    const early: PageToBg[] = [];
    const buffer = (m: PageToBg) => void early.push(m);
    p.onMessage.addListener(buffer);
    void ready().then((rt) => {
      p.onMessage.removeListener(buffer);
      rt.attachPage(port);
      for (const m of early) void rt.onPageMessage(m);
    }, () => undefined);
  });
  chrome.runtime.onMessage.addListener((msg: UiRequest, sender, sendResponse) => {
    if (!msg || msg.type !== "dgsc.ui" || !isExtensionPageSender(sender, chrome.runtime.id, chrome.runtime.getURL(""))) return;
    void ready().then((rt) => handleUi(rt, msg)).then(sendResponse, (e: unknown) => sendResponse({ error: e instanceof Error ? e.message : String(e) }));
    return true;
  });
  chrome.commands?.onCommand.addListener((c) => {
    if (c === "emergency-stop") void ready().then((rt) => rt.emergency(), () => undefined);
  });
  // Keep-alive (0.4.3). Firefox MV3 background is an event page: since Firefox 104 (Mozilla bug 1770696) an
  // OPEN native-messaging port resets its idle timer, so the page is not suspended while dgsc-host is connected.
  // The gap is a disconnected host: the reconnect setTimeout dies with a suspended page, and nothing reopens the
  // port. A 30 s alarm wakes the background and calls transport.start() (idempotent: no-op while a port is open).
  // Chrome's service worker gets the same guard (an open native port also keeps it alive since Chrome 105).
  const ensureLink = () => void ready().then((rt) => rt.env.transport.start(), () => undefined);
  try {
    void chrome.alarms?.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
    chrome.alarms?.onAlarm.addListener((a) => {
      if (a.name === KEEPALIVE_ALARM) ensureLink();
    });
  } catch {
    /* alarms unavailable */
  }
  chrome.runtime.onStartup?.addListener(ensureLink);
  const permChanged = () => void ready().then(async (rt) => rt.setRealPermission(await rt.env.realPermission()), () => undefined);
  chrome.permissions.onAdded?.addListener(permChanged);
  chrome.permissions.onRemoved?.addListener(permChanged);
}

/**
 * UI requests are accepted only from this extension's own pages (popup, options). 0.4.1 rejected every sender
 * with `sender.tab` to keep content scripts out — but the options page opens IN A TAB (options_ui.open_in_tab),
 * so its messages carry `sender.tab` too and got no answer at all: Firefox resolved sendMessage with
 * undefined and the dashboard sat on «پس‌زمینه… پاسخ نداده… NO_ANSWER» while the popup (no tab) worked.
 * Now the test is the sender's URL: it must be on this extension's origin (moz-extension:// / chrome-extension://);
 * a content script's sender URL is the DaryaGold page, so it is still refused.
 */
export function isExtensionPageSender(sender: { id?: string; url?: string }, runtimeId: string, extensionBaseUrl: string): boolean {
  if (sender.id !== runtimeId) return false;
  const url = sender.url ?? "";
  return extensionBaseUrl.length > 0 && url.startsWith(extensionBaseUrl);
}

export async function handleUi(rt: MasterRuntime | SlaveRuntime, msg: UiRequest): Promise<unknown> {
  switch (msg.op) {
    case "get":
      return rt.viewModel();
    case "start":
      return rt instanceof MasterRuntime ? rt.start() : { ok: false, reasons: ["شروع فقط از Chrome"] };
    case "stop":
      await rt.stop();
      return { ok: true };
    case "emergency":
      await rt.emergency();
      return { ok: true };
    case "reset":
      await rt.reset();
      return { ok: true };
    case "saveSettings":
      await rt.saveSettings(msg.settings);
      return { ok: true };
    case "onboarding":
      await rt.updateOnboarding(msg.patch);
      return { ok: true };
    case "testLink":
      return rt.testLink();
    case "realPermission":
      await rt.setRealPermission(msg.granted);
      return { ok: true };
    case "clearAlerts":
      await rt.env.db.clearAlerts();
      rt.env.changed();
      return { ok: true };
  }
}
