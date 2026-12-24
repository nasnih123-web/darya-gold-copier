/**
 * Options page (full dashboard) and popup. Live data comes from the background (view model); the page
 * re-renders on "dgsc.changed" pushes and once per second while visible (clock/peer freshness only).
 * options.html?fixture=1 renders the labelled FIXTURE sample and touches nothing.
 */
import { PRODUCT_NAME } from "../../../packages/core/src/constants";
import type { Role } from "../../../packages/core/src/wire";
import { REAL_MAZANEH_URL } from "../../../packages/core/src/url";
import type { ViewModel } from "../runtime-base";
import type { UiRequest } from "../ui-protocol";
import { clockFa, h, icon, ms, num, pill, type Child } from "./dom";
import { fixtureViewModel } from "./fixture-data";
import { accountsView, controlButtons, fixtureBanner, homeView, linkSummary, onboardingView, settingsView, STATE_FA, statsView, tradesView, versionWarning, type Actions } from "./views";

declare const __ROLE__: Role;
const REAL_PATTERN = `${REAL_MAZANEH_URL}*`;

const NAV = [
  ["home", "home", "وضعیت"],
  ["accounts", "users", "حساب‌ها"],
  ["trades", "list", "معاملات"],
  ["stats", "chart", "آمار و گزارش"],
  ["settings", "settings", "تنظیمات"],
  ["onboarding", "flag", "راهنمای شروع"],
] as const;
const TITLES: Record<string, [string, string]> = {
  home: ["وضعیت سیستم", "همه‌چیز در یک نگاه — Chrome (اصلی) ← Firefox (مقصد)"],
  accounts: ["حساب‌ها", "دو حساب مستقل، دو مرورگر"],
  trades: ["معاملات", "فقط معاملاتی که پس از شروع کپی ساخته شده‌اند"],
  stats: ["آمار و گزارش", "از زمان‌ها و نتایج ثبت‌شده در همین کامپیوتر"],
  settings: ["تنظیمات", "همهٔ تنظیمات واقعاً اعمال می‌شوند"],
  onboarding: ["راهنمای شروع", "هفت مرحله تا کپی امن"],
};

const fixture = new URLSearchParams(location.search).get("fixture") === "1";

async function call(op: string, extra: Record<string, unknown> = {}): Promise<unknown> {
  if (fixture) return { ok: false, reasons: ["حالت نمایشی (FIXTURE): بدون اثر"] };
  return chrome.runtime.sendMessage({ type: "dgsc.ui", op, ...extra } as UiRequest);
}

/** Why the last load failed (shown instead of a bare "not answered"), and how many tries so far. */
let loadError: string | null = null;
let loadTries = 0;
const LOAD_TIMEOUT_MS = 4000;

async function load(): Promise<ViewModel | null> {
  if (fixture) return fixtureViewModel(__ROLE__);
  loadTries++;
  try {
    // Firefox: a background that is still starting (or was restarted) may not answer, and sendMessage can
    // also reject ("Receiving end does not exist"). Time-box each try so the page never waits forever.
    const vm = (await Promise.race([call("get"), new Promise((r) => setTimeout(() => r({ error: "TIMEOUT" }), LOAD_TIMEOUT_MS))])) as ViewModel | { error: string } | undefined;
    if (vm && !("error" in vm)) {
      loadError = null;
      loadTries = 0;
      return vm;
    }
    loadError = vm ? vm.error : "NO_ANSWER";
  } catch (e) {
    loadError = String(e instanceof Error ? e.message : e);
  }
  return null;
}

function waitingBox(): HTMLElement {
  return h(
    "div",
    { class: "warnbox", "data-testid": "bg-waiting" },
    h("div", {}, "پس‌زمینهٔ افزونه هنوز پاسخ نداده است… دوباره تلاش می‌شود."),
    loadTries > 1 ? h("div", { class: "meta mono", style: "direction:ltr;text-align:left" }, `try ${loadTries}${loadError ? ` — ${loadError}` : ""}`) : null,
    loadTries >= 6 ? h("div", { class: "meta" }, "اگر ادامه داشت: صفحهٔ افزونه‌ها (Firefox: about:debugging ← This Firefox ← Reload) را باز کنید و افزونه را یک بار Reload کنید.") : null,
  );
}

let toast: HTMLElement | null = null;
function flash(text: string, bad = false) {
  toast?.remove();
  toast = h("div", { class: `toast${bad ? " bad" : ""}`, role: "status" }, text);
  document.body.append(toast);
  setTimeout(() => toast?.remove(), 6000);
}

function exportReport(vm: ViewModel) {
  const data = { product: PRODUCT_NAME, version: vm.version, role: vm.role, exportedAt: new Date().toISOString(), fixture: vm.fixture, stats: vm.stats, trades: vm.trades, alerts: vm.alerts, events: vm.events, settings: vm.settings };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = h("a", { href: url, download: `dgsc-report-${vm.role.toLowerCase()}-${Date.now()}.json` });
  document.body.append(link);
  link.click(); // download of our own report file (extension page), not a site control
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

let render: () => void = () => undefined;
const actions: Actions = {
  op: async (op, extra) => {
    const r = await call(op, extra);
    void refresh();
    return r;
  },
  requestRealPermission: async () => {
    if (fixture) return false;
    const ok = await chrome.permissions.request({ origins: [REAL_PATTERN] });
    await call("realPermission", { granted: ok });
    void refresh();
    return ok;
  },
  revokeRealPermission: async () => {
    if (fixture) return;
    await chrome.permissions.remove({ origins: [REAL_PATTERN] });
    await call("realPermission", { granted: false });
    void refresh();
  },
  exportReport,
  go: (p) => {
    location.hash = p;
  },
  flash,
};

let vm: ViewModel | null = null;
async function refresh() {
  vm = await load();
  // Do not re-render under the user's cursor while they type in a field.
  const a = document.activeElement;
  if (a && (a.tagName === "INPUT" || a.tagName === "SELECT") && document.getElementById("app")?.contains(a)) return;
  render();
}

function sidebar(page: string, v: ViewModel): HTMLElement {
  return h(
    "aside",
    { class: "sidebar" },
    h("div", { class: "brand" }, h("div", { class: "brand-mark" }, "DG"), h("div", {}, h("div", { class: "brand-name" }, "دریاگلد اسمارت کپیر"), h("div", { class: "brand-sub" }, v.role === "MASTER" ? "Chrome · حساب اصلی" : "Firefox · حساب مقصد"))),
    h("nav", { class: "nav" }, ...NAV.map(([id, ic, label]) => h("a", { href: `#${id}`, class: id === page ? "active" : "", "data-nav": id }, icon(ic), h("span", {}, label)))),
    h("div", { class: "sidebar-foot" }, "حالت فعلی: ", h("b", {}, v.fixture ? "FIXTURE (نمایشی)" : v.copier.state === "ACTIVE" ? (v.copier.market === "REAL" ? "بازار واقعی" : "دمو") : STATE_FA[v.copier.state]), h("div", { class: "mono", style: "margin-top:6px" }, `v${v.version}`)),
  );
}

function renderOptions() {
  const root = document.getElementById("app")!;
  const page = (location.hash.replace("#", "") || "home") as string;
  const v = vm;
  if (v) document.documentElement.dataset.theme = v.settings.theme;
  if (!v) {
    root.replaceChildren(h("main", { class: "main" }, waitingBox()));
    return;
  }
  const [title, sub] = TITLES[page] ?? TITLES.home!;
  const view: Child[] =
    page === "accounts" ? accountsView(v, actions) : page === "trades" ? tradesView(v, actions, render) : page === "stats" ? statsView(v, actions) : page === "settings" ? settingsView(v, actions) : page === "onboarding" ? onboardingView(v, actions, render) : homeView(v, actions);
  root.replaceChildren(h("div", { class: "app" }, sidebar(page, v), h("main", { class: "main" }, h("div", { class: "topbar" }, h("div", {}, h("h1", {}, title), h("div", { class: "sub" }, sub))), ...view)));
}

function renderPopup() {
  const root = document.getElementById("app")!;
  const v = vm;
  if (!v) {
    root.replaceChildren(waitingBox());
    return;
  }
  document.documentElement.dataset.theme = v.settings.theme;
  const st = v.copier.state;
  const t = v.transport;
  const peer = v.peer?.fresh ? v.peer.body.account : null;
  const kids: Child[] = [
    h("div", { class: "brand" }, h("div", { class: "brand-mark" }, "DG"), h("div", {}, h("div", { class: "brand-name" }, "DaryaGold Smart Copier"), h("div", { class: "brand-sub" }, v.role === "MASTER" ? "Chrome · حساب اصلی" : "Firefox · حساب مقصد"))),
    fixtureBanner(v),
    versionWarning(v),
    h("section", { class: "card", style: "padding:14px" }, h("div", { class: "card-h" }, h("h3", { "data-testid": "copier-state" }, STATE_FA[st]), pill(st === "ACTIVE" ? "ok" : st === "EMERGENCY_STOP" ? "err" : "idle", st === "ACTIVE" ? (v.copier.market === "REAL" ? "واقعی" : "دمو") : "—")), v.copier.haltReason ? h("div", { class: "meta", style: "color:var(--amber)" }, v.copier.haltReason) : null, controlButtons(v, actions, false)),
    h(
      "section",
      { class: "card", style: "padding:14px;margin-top:10px" },
      h(
        "div",
        { class: "list" },
        h("div", { class: "list-item" }, h("div", { class: "body" }, h("div", { class: "title" }, "این حساب"), h("div", { class: "meta" }, v.self.tablesReadable.open ? `صفحه آماده · ${v.self.openCount ?? 0} ردیف باز` : "صفحهٔ مظنه آماده نیست")), pill(v.self.tablesReadable.open ? "ok" : "warn", v.self.tablesReadable.open ? "آماده" : "نه")),
        h("div", { class: "list-item" }, h("div", { class: "body" }, h("div", { class: "title" }, "میزبان محلی"), h("div", { class: "meta" }, t.host === "connected" ? `وصل · جفت‌سازی ${t.pairing ?? "—"}` : (t.error ?? "وصل نیست"))), pill(t.host === "connected" ? "ok" : "err", t.host === "connected" ? "وصل" : "نه")),
        h("div", { class: "list-item" }, h("div", { class: "body" }, h("div", { class: "title" }, "لولهٔ دو میزبان"), h("div", { class: "meta", "data-testid": "popup-link" }, linkSummary(t))), pill(t.peer === "up" ? "ok" : "err", t.peer === "up" ? "وصل" : "نه")),
        h("div", { class: "list-item" }, h("div", { class: "body" }, h("div", { class: "title" }, v.role === "MASTER" ? "Firefox (مقصد)" : "Chrome (اصلی)"), h("div", { class: "meta" }, peer ? (peer.tablesReadable.open ? "صفحه آماده" : "صفحه آماده نیست") : "دیده نمی‌شود")), pill(peer?.tablesReadable.open ? "ok" : "warn", peer ? "متصل" : "نه")),
        h("div", { class: "list-item" }, h("div", { class: "body" }, h("div", { class: "title" }, "تأخیر آخرین کپی"), h("div", { class: "meta" }, `کپی‌های باز: ${v.activeCopies} · P95: ${ms(v.stats.openDetectToConfirm.p95)}`)), h("span", {}, v.lastLatencyMs === null ? "—" : num(v.lastLatencyMs), " ms")),
        v.lastOp ? h("div", { class: "list-item" }, h("div", { class: "body" }, h("div", { class: "title" }, "آخرین عملیات"), h("div", { class: "meta" }, v.lastOp))) : null,
        ...v.alerts.slice(0, 2).map((a) => h("div", { class: "list-item" }, h("div", { class: "body" }, h("div", { class: "title", style: "color:var(--red)" }, a.text), h("div", { class: "meta" }, clockFa(a.at))))),
      ),
    ),
    h("div", { class: "popup-foot" }, h("button", { class: "btn btn-ghost", onclick: () => void chrome.runtime.openOptionsPage() }, "داشبورد کامل"), h("span", { class: "mono", style: "color:var(--faint)" }, `v${v.version}`)),
  ];
  root.replaceChildren(...kids.filter((k): k is Node | string => k !== null && k !== undefined && k !== false && typeof k !== "number"));
}

let inFlight = false;
async function tick() {
  if (inFlight) return; // never stack calls behind a background that is not answering
  inFlight = true;
  try {
    await refresh();
  } finally {
    inFlight = false;
  }
}

export function startUi(kind: "options" | "popup") {
  render = kind === "options" ? renderOptions : renderPopup;
  if (!fixture) chrome.runtime.onMessage.addListener((m: { type?: string }) => void (m?.type === "dgsc.changed" && tick()));
  window.addEventListener("hashchange", () => render());
  // While the background has not answered: retry with backoff (0.5 s, 1 s, 2 s … max 5 s). Once it
  // answers: refresh once per second while visible (clock/peer freshness).
  const loop = async () => {
    if (document.visibilityState === "visible" || !vm) await tick();
    const delay = vm ? 1000 : Math.min(500 * 2 ** Math.max(0, loadTries - 1), 5000);
    setTimeout(() => void loop(), delay);
  };
  void loop();
}
