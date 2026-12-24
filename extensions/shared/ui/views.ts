/**
 * Page views (Phase 3 design, now on live data). Every control here calls a real background operation;
 * features that are not calibrated yet are shown as text badges («به‌زودی — نیاز به کالیبره»), never as
 * controls. FIXTURE mode renders a clearly labelled sample view model and its buttons do nothing.
 */
import { CONFIRM_PHRASE_FA, MIN_SIMULATION_CYCLES } from "../../../packages/core/src/real-lock";
import { checkVersions } from "../../../packages/core/src/wire";
import { LIMITS } from "../../../packages/core/src/settings";
import { matchState, type TradeRecord } from "../../../packages/core/src/stats";
import type { LatencySummary } from "../../../packages/core/src/latency";
import type { AccountStatus } from "../../../packages/core/src/wire";
import type { ViewModel } from "../runtime-base";
import { clockFa, dateTimeFa, faNum, h, icon, ms, num, pill, type Child } from "./dom";

export interface Actions {
  op(op: string, extra?: Record<string, unknown>): Promise<unknown>;
  requestRealPermission(): Promise<boolean>;
  revokeRealPermission(): Promise<void>;
  exportReport(vm: ViewModel): void;
  go(page: string): void;
  flash(text: string, bad?: boolean): void;
}

export const STATE_FA: Record<ViewModel["copier"]["state"], string> = {
  IDLE: "آماده — کپی شروع نشده",
  ARMING: "در حال ثبت وضعیت اولیه…",
  ACTIVE: "کپی معاملات فعال است",
  STOPPED: "کپی متوقف است",
  EMERGENCY_STOP: "توقف اضطراری",
};
const SIDE_FA = (s: "BUY" | "SELL") => (s === "BUY" ? "خرید" : "فروش");
const PAGE_FA: Record<AccountStatus["page"], string> = { DEMO_MAZANEH: "دموی مظنه", REAL_MAZANEH: "مظنهٔ واقعی", OTHER: "صفحهٔ دیگر", NONE: "صفحهٔ DaryaGold باز نیست" };
const SOON = () => h("span", { class: "pill warn plain" }, "به‌زودی — نیاز به کالیبره");

const card = (title: string | null, ...kids: Child[]) => h("section", { class: "card" }, title ? h("div", { class: "card-h" }, h("h3", {}, title)) : null, ...kids);
const kpi = (label: string, ic: string, value: Child, foot: Child) => h("div", { class: "card kpi" }, h("div", { class: "label" }, icon(ic), ` ${label}`), h("div", { class: "value" }, value), h("div", { class: "foot" }, foot));
const listItem = (ic: string, cls: string, title: Child, meta: Child, end?: Child) =>
  h("div", { class: "list-item" }, h("div", { class: `ic ${cls}` }, icon(ic)), h("div", { class: "body" }, h("div", { class: "title" }, title), h("div", { class: "meta" }, meta)), end ? h("div", { class: "end" }, end) : null);

/** Visible warning when Chrome and Firefox run different extension versions (0.4.2+; an older peer reports none). */
export function versionWarning(vm: ViewModel): Child {
  const c = checkVersions(vm.version, vm.peer?.body);
  if (c.state === "NO_PEER" || c.state === "SAME") return null;
  const me = vm.role === "MASTER" ? "Chrome" : "Firefox";
  const other = vm.role === "MASTER" ? "Firefox" : "Chrome";
  const peerV = c.state === "DIFFERENT" ? `v${c.peer}` : "قدیمی‌تر از 0.4.2 (نسخه را اعلام نمی‌کند)";
  return h(
    "div",
    { class: "warnbox", "data-testid": "version-warning" },
    icon("alert"),
    h(
      "div",
      {},
      h("b", {}, "نسخهٔ دو افزونه یکی نیست — "),
      h("span", { class: "mono", style: "direction:ltr;unicode-bidi:isolate" }, `${me} v${c.self}`),
      " · ",
      h("span", { class: "mono", style: "direction:ltr;unicode-bidi:isolate" }, `${other}: `),
      h("span", {}, peerV),
      h("div", { class: "meta" }, "هر دو افزونه را از همان بستهٔ انتشار به‌روز کنید (Chrome: chrome://extensions ← Reload؛ Firefox: نصب فایل xpi تازه) و سپس هر دو صفحهٔ مظنه را تازه کنید."),
    ),
  );
}

export function fixtureBanner(vm: ViewModel): Child {
  return vm.fixture ? h("div", { class: "warnbox", "data-fixture": "1" }, icon("eye"), h("div", {}, h("b", {}, "حالت نمایشی (FIXTURE) — "), "این داده‌ها نمونه‌اند و از حساب شما نیستند؛ دکمه‌ها کاری انجام نمی‌دهند.")) : null;
}

function linkPills(vm: ViewModel) {
  const t = vm.transport;
  const selfOk = vm.self.tablesReadable.open;
  const peerOk = !!vm.peer?.fresh && vm.peer.body.account.tablesReadable.open;
  const node = (label: string, ok: boolean, okText: string, badText: string) => h("div", { class: "link-node" }, icon(label.includes("میزبان") ? "plug" : "globe"), ` ${label} `, pill(ok ? "ok" : "warn", ok ? okText : badText));
  const chrome = vm.role === "MASTER" ? selfOk : peerOk;
  const firefox = vm.role === "SLAVE" ? selfOk : peerOk;
  const hostOk = t.host === "connected" && t.peer === "up";
  return h(
    "div",
    { class: "links-row" },
    node("Chrome · حساب اصلی", chrome, "متصل", vm.role === "MASTER" ? "صفحه آماده نیست" : "دیده نمی‌شود"),
    h("span", { class: "link-arrow" }, icon("arrow")),
    node(`میزبان محلی${t.label === "FIXTURE" ? " (FIXTURE)" : ""}`, hostOk, "سالم", t.host !== "connected" ? "وصل نیست" : "مرورگر دیگر وصل نیست"),
    h("span", { class: "link-arrow" }, icon("arrow")),
    node("Firefox · حساب مقصد", firefox, "متصل", vm.role === "SLAVE" ? "صفحه آماده نیست" : "دیده نمی‌شود"),
  );
}

export function controlButtons(vm: ViewModel, a: Actions, big = true): HTMLElement {
  const cls = big ? "btn btn-lg" : "btn";
  const st = vm.copier.state;
  const running = st === "ACTIVE" || st === "ARMING";
  const halted = st === "EMERGENCY_STOP" || vm.copier.halted;
  const box = h("div", { class: "hero-actions" });
  if (vm.role === "MASTER")
    box.append(
      h(
        "button",
        {
          class: `${cls} btn-primary`,
          "data-action": "start",
          disabled: running || halted ? true : undefined,
          onclick: async () => {
            const r = (await a.op("start")) as { ok: boolean; reasons: string[] } | undefined;
            if (r && !r.ok) a.flash(`شروع نشد: ${r.reasons.join("؛ ")}`, true);
          },
        },
        icon("play"),
        " شروع کپی",
      ),
    );
  box.append(h("button", { class: `${cls} btn-stop`, "data-action": "stop", disabled: running ? undefined : true, onclick: () => void a.op("stop") }, icon("stop"), " توقف کپی"));
  box.append(h("button", { class: `${cls} btn-danger`, "data-action": "emergency", onclick: () => void a.op("emergency") }, icon("alert"), " توقف اضطراری"));
  if (halted || st === "STOPPED") box.append(h("button", { class: `${cls} btn-ghost`, "data-action": "reset", onclick: () => void a.op("reset") }, icon("refresh"), halted ? " رفع توقف" : " بازنشانی"));
  return box;
}

// ───────────────────────────── وضعیت ─────────────────────────────
export function homeView(vm: ViewModel, a: Actions): Child[] {
  const st = vm.copier.state;
  const ringCls = st === "ACTIVE" ? "" : st === "EMERGENCY_STOP" || vm.copier.halted ? " err" : " idle";
  const sub = st === "ACTIVE" ? `از ${clockFa(vm.copier.startedAt)} — فقط معاملات جدیدِ پس از شروع کپی می‌شوند. بازار: ${vm.copier.market === "REAL" ? "واقعی" : "دمو"}` : (vm.copier.haltReason ?? (vm.role === "SLAVE" ? "شروع کپی از پنجرهٔ افزونه در Chrome انجام می‌شود؛ توقف و توقف اضطراری از اینجا هم کار می‌کنند." : "برای شروع، هر دو صفحهٔ مظنه را باز و وارد حساب شوید."));
  const diverged = vm.stats.diverged;
  return [
    fixtureBanner(vm),
    versionWarning(vm),
    h(
      "section",
      { class: "card hero" },
      h("div", {}, h("div", { class: "hero-state" }, h("div", { class: `state-ring${ringCls}` }, icon(st === "ACTIVE" ? "bolt" : st === "EMERGENCY_STOP" ? "alert" : "clock")), h("div", {}, h("h2", { "data-testid": "copier-state" }, STATE_FA[st]), h("p", {}, sub))), linkPills(vm)),
      controlButtons(vm, a),
    ),
    vm.role === "MASTER" && !vm.canStart.ok && st !== "ACTIVE"
      ? h("section", { class: "card mt" }, h("div", { class: "card-h" }, h("h3", {}, "پیش از شروع")), h("ul", { class: "checklist" }, ...vm.canStart.reasons.map((r) => h("li", { class: "bad" }, h("span", { class: "ic" }, icon("x")), h("span", {}, r)))))
      : null,
    h(
      "section",
      { class: "grid g-4 mt" },
      kpi("تأخیر آخرین کپی (تشخیص ← تأیید)", "clock", vm.lastLatencyMs === null ? "—" : h("span", {}, num(vm.lastLatencyMs), h("small", {}, "میلی‌ثانیه")), `میانه: ${ms(vm.stats.openDetectToConfirm.median)} · P95: ${ms(vm.stats.openDetectToConfirm.p95)}`),
      kpi("معاملات فعال کپی‌شده", "layers", num(vm.activeCopies), `${faNum(vm.self.openCount)} ردیف باز در این حساب`),
      kpi("سفارش‌های در انتظار (اصلی)", "clock", num(vm.pendingOrders), h("span", {}, "کپی سفارش در انتظار: ", SOON())),
      kpi("وضعیت تطبیق", "shield", diverged === 0 ? h("span", { style: "color:var(--teal)" }, "منطبق") : h("span", { style: "color:var(--red)" }, `${faNum(diverged)} عدم تطبیق`), `${faNum(vm.stats.pending)} در انتظار تأیید`),
    ),
    h(
      "section",
      { class: "grid g-main mt" },
      card(
        "آخرین عملیات",
        h(
          "div",
          { class: "list" },
          ...(vm.events.length ? vm.events.slice(0, 6).map((e) => listItem(e.type.includes("FAIL") || e.type.includes("UNKNOWN") || e.type === "HALT" ? "alert" : "check", e.type === "HALT" ? "err" : "ok", e.text, clockFa(e.at))) : [h("div", { class: "meta" }, "هنوز عملیاتی ثبت نشده است.")]),
        ),
      ),
      h(
        "section",
        { class: "card" },
        h("div", { class: "card-h" }, h("h3", {}, "هشدارها"), vm.alerts.length ? h("button", { class: "btn btn-ghost", "data-action": "clear-alerts", onclick: () => void a.op("clearAlerts") }, "پاک کردن") : null),
        h(
          "div",
          { class: "list" },
          ...(vm.alerts.length ? vm.alerts.slice(0, 6).map((x) => listItem("alert", x.level === "error" ? "err" : x.level === "warn" ? "warn" : "", x.text, dateTimeFa(x.at))) : [h("div", { class: "meta" }, "هشداری نیست.")]),
          vm.lock.locked ? listItem("lock", "", "بازار واقعی قفل است", "فعال‌سازی فقط در مرحلهٔ ۷ راهنمای شروع با تأیید صریح شما") : null,
        ),
      ),
    ),
  ];
}

// ───────────────────────────── حساب‌ها ─────────────────────────────
function accountCard(title: string, browser: string, a: AccountStatus | null, fresh: boolean, isMaster: boolean, pairing: string | null): HTMLElement {
  const login = !a ? "—" : a.tablesReadable.open ? "به نظر وارد شده (جدول «معاملات باز» خوانده شد)" : "نامشخص / وارد نشده";
  return h(
    "section",
    { class: "card", "data-account": isMaster ? "master" : "slave" },
    h("div", { class: "card-h" }, h("h3", {}, title), pill(a && fresh ? "ok" : "warn", a && fresh ? "متصل" : "دیده نمی‌شود")),
    h(
      "dl",
      { class: "kv" },
      h("dt", {}, "مرورگر"),
      h("dd", {}, browser),
      h("dt", {}, "نقش"),
      h("dd", {}, isMaster ? "اصلی (فقط مشاهده)" : "مقصد (اجرای کپی)"),
      h("dt", {}, "صفحه"),
      h("dd", {}, a ? PAGE_FA[a.page] : "—"),
      h("dt", {}, "ورود به DaryaGold"),
      h("dd", {}, login),
      h("dt", {}, isMaster ? "معاملات باز" : "معاملات باز (کل)"),
      h("dd", {}, num(a?.openCount)),
      !isMaster ? h("dt", {}, "معاملات متناظر (کپی)") : null,
      !isMaster ? h("dd", {}, num(a?.linkedOpenCount)) : null,
      h("dt", {}, "کد جفت‌سازی"),
      h("dd", { class: "mono" }, pairing ?? "—"),
      h("dt", {}, "آخرین گزارش"),
      h("dd", {}, a ? clockFa(a.at) : "—"),
    ),
    a?.duplicateInstance ? h("div", { class: "warnbox mt" }, "نسخهٔ دیگری از افزونه روی همین صفحه فعال است؛ این نسخه فقط گزارش می‌دهد. اگر افزونه را تازه بارگذاری کرده‌اید، صفحه را تازه کنید.") : null,
    a?.parseErrors.length ? h("div", { class: "warnbox mt" }, `خطای خواندن جدول: ${a.parseErrors.join("، ")}`) : null,
  );
}

export function accountsView(vm: ViewModel, a: Actions): Child[] {
  const peerAcc = vm.peer?.body.account ?? null;
  const master = vm.role === "MASTER" ? vm.self : peerAcc;
  const slave = vm.role === "SLAVE" ? vm.self : peerAcc;
  const peerPair = vm.peer?.body.pairing ?? null;
  const t = vm.transport;
  return [
    fixtureBanner(vm),
    versionWarning(vm),
    h(
      "section",
      { class: "grid g-2" },
      accountCard("حساب اصلی (Master)", "Google Chrome", master, vm.role === "MASTER" ? true : !!vm.peer?.fresh, true, vm.role === "MASTER" ? t.pairing : peerPair),
      accountCard("حساب مقصد (Slave)", "Mozilla Firefox", slave, vm.role === "SLAVE" ? true : !!vm.peer?.fresh, false, vm.role === "SLAVE" ? t.pairing : peerPair),
    ),
    hostCard(vm, a),
  ];
}

export const LINK_STATE_FA: Record<string, string> = {
  UP: "برقرار",
  SEARCHING: "در جست‌وجوی میزبان دیگر",
  LISTENING: "منتظر میزبان دیگر (این طرف سرور لوله است)",
  HANDSHAKE: "در حال احراز هویت دو میزبان",
  NO_KEY: "کلید جفت‌سازی پیدا نشد — install.cmd را اجرا کنید",
};

/** One line for the popup / accounts page: pipe-link state and the host's last error. */
export function linkSummary(t: ViewModel["transport"]): string {
  if (t.host !== "connected") return t.error ?? "میزبان محلی وصل نیست";
  if (!t.link) return t.peer === "up" ? "وصل" : "وصل نیست (میزبان قدیمی؛ نسخهٔ 0.4.1 را نصب کنید)";
  const st = LINK_STATE_FA[t.link.state] ?? t.link.state;
  return t.link.state === "UP" || !t.link.lastError ? st : `${st} — آخرین خطا: ${t.link.lastError}`;
}

function hostCard(vm: ViewModel, a: Actions): HTMLElement {
  const t = vm.transport;
  const l = t.link;
  const out = h("div", { class: "meta", "data-testid": "link-test" });
  return h(
    "section",
    { class: "card mt" },
    h("div", { class: "card-h" }, h("h3", {}, "میزبان محلی (Native Messaging)"), pill(t.host === "connected" ? "ok" : "err", t.host === "connected" ? "وصل" : "وصل نیست")),
    h(
      "dl",
      { class: "kv" },
      h("dt", {}, "نوع"),
      h("dd", {}, t.label === "FIXTURE" ? "FIXTURE (آزمایشی)" : "dgsc-host.exe"),
      h("dt", {}, "نسخه"),
      h("dd", { class: "mono" }, t.hostVersion ?? "—"),
      h("dt", {}, "مرورگر دیگر"),
      h("dd", { "data-testid": "peer-state" }, t.peer === "up" ? "وصل" : "وصل نیست"),
      h("dt", {}, "لولهٔ ارتباطی دو میزبان"),
      h("dd", { "data-testid": "link-state" }, l ? `${LINK_STATE_FA[l.state] ?? l.state}${l.mode ? ` · ${l.mode === "server" ? "سرور" : "کلاینت"}` : ""}${l.attempts ? ` · تلاش ${num(l.attempts)}` : ""}` : t.host === "connected" ? "نامعلوم (میزبان قدیمی‌تر از 0.4.1)" : "—"),
      l?.lastError && l.state !== "UP" ? h("dt", {}, "آخرین خطای میزبان") : null,
      l?.lastError && l.state !== "UP" ? h("dd", { class: "mono", "data-testid": "link-error", style: "color:var(--amber);direction:ltr;text-align:left;word-break:break-word" }, `${l.lastError}${l.lastErrorAt ? ` (${clockFa(l.lastErrorAt)})` : ""}`) : null,
      l?.peerPairing && t.pairing && l.peerPairing !== t.pairing ? h("dt", {}, "کد جفت‌سازی طرف دیگر") : null,
      l?.peerPairing && t.pairing && l.peerPairing !== t.pairing ? h("dd", { class: "mono", style: "color:var(--red)" }, `${l.peerPairing} (با این طرف یکی نیست)`) : null,
      l ? h("dt", {}, "نام لوله") : null,
      l ? h("dd", { class: "mono", style: "direction:ltr;text-align:left;word-break:break-all;font-size:12px" }, l.pipe) : null,
      h("dt", {}, "کد جفت‌سازی این طرف"),
      h("dd", { class: "mono" }, t.pairing ?? "—"),
      h("dt", {}, "رفت‌وبرگشت تا میزبان"),
      h("dd", {}, ms(t.rttMs)),
      t.error ? h("dt", {}, "خطا") : null,
      t.error ? h("dd", { style: "color:var(--red)" }, t.error) : null,
    ),
    h(
      "div",
      { class: "confirm-row mt" },
      h(
        "button",
        {
          class: "btn",
          "data-action": "test-link",
          onclick: async () => {
            const r = (await a.op("testLink")) as { ok: boolean; rttMs: number | null; reasons: string[] } | undefined;
            out.textContent = !r ? "—" : r.ok ? `ارتباط سالم است (رفت‌وبرگشت ${ms(r.rttMs)}).` : `مشکل: ${r.reasons.join("؛ ")}`;
          },
        },
        icon("refresh"),
        " آزمایش ارتباط",
      ),
      out,
    ),
  );
}

// ───────────────────────────── معاملات ─────────────────────────────
const LEG_FA: Record<string, [string, "ok" | "warn" | "err" | "idle"]> = {
  OPEN: ["باز", "ok"],
  CLOSE_SENT: ["بسته (در انتظار تأیید تاریخچه)", "idle"],
  CLOSED: ["بسته", "idle"],
  PENDING: ["در انتظار", "warn"],
  FAILED: ["ناموفق", "err"],
  UNKNOWN: ["نامعلوم", "err"],
  CLOSED_EXTERNALLY: ["بسته توسط سایت", "idle"],
};
const MATCH_FA = { MATCHED: ["منطبق", "ok"], PENDING: ["در انتظار", "warn"], DIVERGED: ["عدم تطبیق", "err"] } as const;

let tradeFilter: "all" | "open" | "closed" | "failed" | "diverged" = "all";
let selected: string | null = null;

export function tradesView(vm: ViewModel, a: Actions, rerender: () => void): Child[] {
  const f = (t: TradeRecord) =>
    tradeFilter === "all" ||
    (tradeFilter === "open" && t.slaveLeg === "OPEN") ||
    (tradeFilter === "closed" && (t.slaveLeg === "CLOSED" || t.slaveLeg === "CLOSED_EXTERNALLY")) ||
    (tradeFilter === "failed" && (t.slaveLeg === "FAILED" || t.slaveLeg === "UNKNOWN")) ||
    (tradeFilter === "diverged" && matchState(t) === "DIVERGED");
  const rows = vm.trades.filter(f);
  const seg = h(
    "div",
    { class: "seg" },
    ...(
      [
        ["all", "همه"],
        ["open", "باز"],
        ["closed", "بسته"],
        ["failed", "ناموفق"],
        ["diverged", "عدم تطبیق"],
      ] as const
    ).map(([k, label]) => h("button", { class: tradeFilter === k ? "on" : "", onclick: () => ((tradeFilter = k), rerender()) }, label)),
  );
  const sel = vm.trades.find((t) => t.correlationId === selected) ?? rows[0] ?? null;
  const table = h(
    "table",
    { "data-testid": "trades-table" },
    h("thead", {}, h("tr", {}, ...["نماد", "نوع", "حجم", "قیمت ورود (اصلی / مقصد)", "حد سود", "حد ضرر", "اصلی", "مقصد", "اختلاف / تأخیر", "تطبیق"].map((x) => h("th", {}, x)))),
    h(
      "tbody",
      {},
      ...(rows.length
        ? rows.map((t) => {
            const m = MATCH_FA[matchState(t)];
            const lat = t.open.tDetect !== undefined && t.open.tConfirm !== undefined ? t.open.tConfirm - t.open.tDetect : null;
            const slip = t.slavePrice !== undefined ? t.slavePrice - t.masterPrice : null;
            const [ml, mc] = LEG_FA[t.masterLeg] ?? [t.masterLeg, "idle"];
            const [sl, sc] = LEG_FA[t.slaveLeg] ?? [t.slaveLeg, "idle"];
            return h(
              "tr",
              { class: sel?.correlationId === t.correlationId ? "selected" : "", onclick: () => ((selected = t.correlationId), rerender()) },
              h("td", {}, "مظنه"),
              h("td", {}, h("span", { class: `tag ${t.side === "BUY" ? "buy" : "sell"}` }, `${SIDE_FA(t.side)} سریع`)),
              h("td", { class: "num" }, faNum(t.qty)),
              h("td", {}, num(t.masterPrice), " / ", num(t.slavePrice)),
              h("td", { class: "num" }, faNum(t.tp)),
              h("td", { class: "num" }, faNum(t.sl)),
              h("td", {}, pill(mc, ml)),
              h("td", {}, pill(sc, sl)),
              h("td", {}, num(slip), " · ", h("span", { class: "num" }, ms(lat))),
              h("td", {}, pill(m[1], m[0], true)),
            );
          })
        : [h("tr", {}, h("td", { colspan: "10", class: "meta" }, "هنوز معامله‌ای کپی نشده است."))]),
    ),
  );
  return [
    fixtureBanner(vm),
    h("div", { class: "toolbar" }, seg, h("span", { class: "meta" }, "فقط معاملات «سریع» پس از شروع کپی · سفارش در انتظار، ویرایش و لغو: "), SOON()),
    h("div", { class: "split" }, h("div", { class: "card", style: "padding:0" }, h("div", { class: "table-wrap", style: "border:0" }, table)), sel ? tradeDetail(sel) : null),
  ];
}

function tradeDetail(t: TradeRecord): HTMLElement {
  const base = t.open.tDetect;
  const line = (label: string, v?: number) => (v === undefined ? null : h("li", {}, label, h("div", { class: "t" }, h("span", { class: "num" }, base !== undefined && v !== base ? `+${faNum(v - base)} ms` : clockFa(v)))));
  const m = MATCH_FA[matchState(t)];
  return h(
    "section",
    { class: "card" },
    h("div", { class: "card-h" }, h("h3", {}, "جزئیات معامله"), pill(m[1], m[0], true)),
    h(
      "div",
      { class: "detail" },
      h(
        "dl",
        { class: "kv" },
        h("dt", {}, "شناسهٔ ارتباط"),
        h("dd", { class: "mono" }, t.correlationId),
        h("dt", {}, "بازار"),
        h("dd", {}, t.market === "REAL" ? "واقعی" : "دمو"),
        h("dt", {}, "نوع"),
        h("dd", {}, `${SIDE_FA(t.side)} سریع`),
        h("dt", {}, "حجم (هر دو)"),
        h("dd", {}, num(t.qty)),
        h("dt", {}, "ورود اصلی / مقصد"),
        h("dd", {}, num(t.masterPrice), " / ", num(t.slavePrice)),
        h("dt", {}, "زمان ردیف اصلی / مقصد"),
        h("dd", { class: "mono" }, `${t.masterTime} / ${t.slaveTime ?? "—"}`),
        h("dt", {}, "حد سود / حد ضرر"),
        h("dd", {}, num(t.tp), " / ", num(t.sl)),
        h("dt", {}, "خروج اصلی / مقصد"),
        h("dd", {}, num(t.masterExitPrice), " / ", num(t.slaveExitPrice)),
        h("dt", {}, "نتیجهٔ باز / بستن"),
        h("dd", { class: "mono" }, `${t.openStatus ?? "—"} / ${t.closeStatus ?? "—"}`),
        t.detail ? h("dt", {}, "توضیح") : null,
        t.detail ? h("dd", {}, t.detail) : null,
      ),
      h(
        "div",
        {},
        h("div", { class: "card-h" }, h("h3", { style: "font-size:13.5px" }, "زمان‌بندی باز شدن (ثبت‌شده)")),
        h(
          "ul",
          { class: "timeline" },
          line("تشخیص در Chrome", t.open.tDetect),
          line("ارسال فرمان", t.open.tSend),
          line("ورود به میزبان", t.open.tHostIn),
          line("خروج از میزبان مقصد", t.open.tHostOut),
          line("دریافت در Firefox", t.open.tReceive),
          line("کلیک", t.open.tClick),
          line("تأیید ردیف در مقصد", t.open.tConfirm),
          line("رسید در Chrome", t.open.tAck),
        ),
        t.close ? h("div", { class: "card-h mt" }, h("h3", { style: "font-size:13.5px" }, "بستن")) : null,
        t.close
          ? h(
              "ul",
              { class: "timeline" },
              h("li", {}, "تشخیص ← تأیید", h("div", { class: "t" }, ms(t.close.tDetect !== undefined && t.close.tConfirm !== undefined ? t.close.tConfirm - t.close.tDetect : null))),
              h("li", {}, "کلیک ← حذف ردیف", h("div", { class: "t" }, ms(t.close.tClick !== undefined && t.close.tConfirm !== undefined ? t.close.tConfirm - t.close.tClick : null))),
            )
          : null,
      ),
    ),
  );
}

// ───────────────────────────── آمار ─────────────────────────────
export function statsView(vm: ViewModel, a: Actions): Child[] {
  const s = vm.stats;
  const row = (label: string, x: LatencySummary) => h("tr", {}, h("td", {}, label), h("td", { class: "num" }, faNum(x.count)), h("td", {}, ms(x.median)), h("td", {}, ms(x.p95)), h("td", {}, ms(x.max)), h("td", {}, ms(x.mean)));
  const samples = vm.trades
    .filter((t) => t.openStatus === "CONFIRMED" && t.open.tDetect !== undefined && t.open.tConfirm !== undefined)
    .slice(0, 30)
    .reverse()
    .map((t) => t.open.tConfirm! - t.open.tDetect!);
  const maxS = Math.max(1, ...samples);
  const p95 = s.openDetectToConfirm.p95 ?? Infinity;
  const diverged = vm.trades.filter((t) => matchState(t) === "DIVERGED");
  return [
    fixtureBanner(vm),
    h(
      "section",
      { class: "grid g-4" },
      kpi("معاملات کپی‌شده", "layers", num(s.copied), "باز شدن تأییدشده در مقصد"),
      kpi("عملیات موفق", "check", num(s.succeeded), "باز + بستن تأییدشده"),
      kpi("عملیات ناموفق", "alert", num(s.failed), "رد، ناموفق، نامعلوم"),
      kpi("در انتظار", "clock", num(s.pending), "بدون پاسخ نهایی"),
    ),
    h(
      "section",
      { class: "grid g-main mt" },
      card(
        "تأخیر (فقط از زمان‌های ثبت‌شده)",
        h("div", { class: "table-wrap" }, h("table", { "data-testid": "latency-table" }, h("thead", {}, h("tr", {}, ...["بخش", "تعداد", "میانه", "P95", "بیشترین", "میانگین"].map((x) => h("th", {}, x)))), h("tbody", {}, row("باز شدن: تشخیص ← تأیید", s.openDetectToConfirm), row("بستن: تشخیص ← تأیید", s.closeDetectToConfirm), row("ارسال ← دریافت", s.sendToReceive), row("کلیک ← تأیید", s.clickToConfirm)))),
        h("p", { class: "meta" }, "تأخیر صفر ادعا نمی‌شود. ستون «زمان» سایت دقت ثانیه دارد و فقط برای اطلاع ثبت می‌شود."),
      ),
      card(
        `توزیع تأخیر باز شدن (${faNum(samples.length)} نمونهٔ آخر)`,
        samples.length ? h("div", { class: "bars" }, ...samples.map((v) => h("div", { class: v > p95 ? "hi" : "", style: `height:${Math.max(4, Math.round((v / maxS) * 100))}%`, title: `${v} ms` }))) : h("div", { class: "meta" }, "هنوز نمونه‌ای ثبت نشده است."),
      ),
    ),
    h(
      "section",
      { class: "grid g-2 mt" },
      card("تاریخچهٔ تغییرات", h("div", { class: "list" }, ...(vm.events.length ? vm.events.slice(0, 15).map((e) => listItem("file", "", e.text, dateTimeFa(e.at))) : [h("div", { class: "meta" }, "خالی")]))),
      h(
        "section",
        { class: "card" },
        h("div", { class: "card-h" }, h("h3", {}, "گزارش اختلاف دو حساب"), h("button", { class: "btn", "data-action": "export", onclick: () => a.exportReport(vm) }, icon("file"), " دریافت گزارش (JSON)")),
        h("div", { class: "list" }, ...(diverged.length ? diverged.map((t) => listItem("alert", "err", `${SIDE_FA(t.side)} مقدار ${faNum(t.qty)} — اصلی: ${LEG_FA[t.masterLeg]?.[0]} · مقصد: ${LEG_FA[t.slaveLeg]?.[0]}`, t.detail ?? t.correlationId)) : [h("div", { class: "meta" }, "اختلافی ثبت نشده است.")])),
      ),
    ),
  ];
}

// ───────────────────────────── تنظیمات ─────────────────────────────
export function settingsView(vm: ViewModel, a: Actions): Child[] {
  const s = vm.settings;
  const SLAVE_ONLY = new Set<keyof typeof LIMITS>(["maxQty", "maxOpenCopies", "maxOpenAgeMs", "confirmTimeoutMs"]);
  const numField = (key: keyof typeof LIMITS, label: string, hint: string) => {
    // Execution limits are enforced by the Firefox executor; on Chrome they would have no effect, so no input here.
    if (vm.role === "MASTER" && SLAVE_ONLY.has(key)) return h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, label), h("div", { class: "fh" }, hint)), h("span", { class: "meta" }, "در تنظیمات افزونهٔ Firefox"));
    const [lo, hi] = LIMITS[key];
    const input = h("input", { class: "input", type: "number", min: String(lo), max: String(hi), value: String(s[key]), "data-setting": key });
    input.addEventListener("change", () => void a.op("saveSettings", { settings: { [key]: Number(input.value) } }).then(() => a.flash("ذخیره شد")));
    return h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, label), h("div", { class: "fh" }, hint)), input);
  };
  const sw = (key: "notifications", label: string, hint: string) => {
    const input = h("input", { type: "checkbox", "data-setting": key, checked: s[key] ? true : undefined });
    input.addEventListener("change", () => void a.op("saveSettings", { settings: { [key]: input.checked } }));
    return h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, label), h("div", { class: "fh" }, hint)), h("label", { class: "switch" }, input, h("span")));
  };
  const theme = h("input", { type: "checkbox", "data-setting": "theme", checked: s.theme === "light" ? true : undefined });
  theme.addEventListener("change", () => void a.op("saveSettings", { settings: { theme: theme.checked ? "light" : "dark" } }));
  const section = (title: string, ic: string, ...kids: Child[]) => h("section", { class: "card mt" }, h("div", { class: "card-h" }, h("h3", {}, icon(ic), ` ${title}`)), ...kids);
  return [
    fixtureBanner(vm),
    section(
      "حساب اصلی و مقصد",
      "users",
      h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, "نقش این مرورگر"), h("div", { class: "fh" }, "نقش با مرورگر تعیین می‌شود و تغییر نمی‌کند: Chrome = اصلی (فقط مشاهده)، Firefox = مقصد (اجرا). جهت کپی همیشه Chrome ← Firefox است.")), pill("ok", vm.role === "MASTER" ? "اصلی · Chrome" : "مقصد · Firefox")),
      h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, "فعال‌سازی یا توقف کپی"), h("div", { class: "fh" }, "از صفحهٔ «وضعیت» یا پنجرهٔ کوچک افزونه. توقف، معاملات باز را نمی‌بندد.")), h("button", { class: "btn", onclick: () => a.go("home") }, "رفتن به وضعیت")),
    ),
    section("اتصال دو مرورگر", "plug", h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, "میزبان محلی و جفت‌سازی"), h("div", { class: "fh" }, `کد جفت‌سازی این طرف: ${vm.transport.pairing ?? "—"} · طرف دیگر: ${vm.peer?.body.pairing ?? "—"} (باید یکی باشند)`)), h("button", { class: "btn", onclick: () => a.go("accounts") }, "آزمایش ارتباط"))),
    section(
      "محدودیت‌ها",
      "shield",
      numField("maxQty", "سقف حجم هر کپی", "فرمان با حجم بیشتر اجرا نمی‌شود و کپی متوقف می‌شود. ۰ = بدون سقف. (حجم همیشه دقیقاً برابر حساب اصلی است؛ ضریبی وجود ندارد.)"),
      numField("maxOpenCopies", "حداکثر معاملات کپی‌شدهٔ هم‌زمان", "۰ = بدون سقف"),
      numField("maxOpenAgeMs", "حداکثر عمر فرمان باز کردن (میلی‌ثانیه)", "فرمانی که دیرتر برسد اجرا نمی‌شود تا با قیمت دیگری وارد نشوید"),
      numField("confirmTimeoutMs", "مهلت تأیید پس از کلیک (میلی‌ثانیه)", "اگر ردیف در این مدت ظاهر/حذف نشود، نتیجه «نامعلوم» است و کپی متوقف می‌شود"),
      h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, "کپی سفارش در انتظار، ویرایش حد سود/ضرر، لغو سفارش"), h("div", { class: "fh" }, "تا دریافت تصویر صفحه از مالک: فقط تشخیص و «توقف و هشدار».")), SOON()),
    ),
    section("اعلان‌ها", "bell", sw("notifications", "اعلان دسکتاپ", "هنگام توقف، عدم تطبیق یا خطای اجرا")),
    section(
      "گزارش‌ها",
      "file",
      numField("retentionDays", "نگهداری سوابق (روز)", "معاملات، هشدارها و رویدادهای قدیمی‌تر هنگام راه‌اندازی پاک می‌شوند"),
      h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, "خروجی گزارش"), h("div", { class: "fh" }, "همهٔ معاملات، زمان‌ها و آمار در یک فایل JSON (بدون رمز، کوکی یا موجودی)")), h("button", { class: "btn", "data-action": "export", onclick: () => a.exportReport(vm) }, "دریافت")),
      h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, "پاک کردن هشدارها")), h("button", { class: "btn btn-ghost", onclick: () => void a.op("clearAlerts") }, "پاک کردن")),
    ),
    section(
      "امنیت",
      "lock",
      h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, "بازار واقعی"), h("div", { class: "fh" }, vm.lock.locked ? `قفل: ${vm.lock.reasons.join("؛ ")}` : "باز (مرحلهٔ ۷ انجام شده)")), vm.lock.permission ? h("button", { class: "btn btn-danger", "data-action": "revoke-real", onclick: () => void a.revokeRealPermission() }, "لغو اجازهٔ بازار واقعی") : h("button", { class: "btn", onclick: () => a.go("onboarding") }, "مرحلهٔ ۷")),
      h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, "اطلاعات ورود"), h("div", { class: "fh" }, "افزونه رمز، کوکی یا موجودی شما را نمی‌خواند و ذخیره نمی‌کند؛ از نشست باز مرورگر استفاده می‌شود."))),
    ),
    section("زبان", "globe", h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, "زبان رابط"), h("div", { class: "fh" }, "فارسی. ساختار متن‌ها برای افزودن انگلیسی آماده است؛ نسخهٔ انگلیسی هنوز ترجمه نشده.")), pill("ok", "فارسی", true))),
    section("ظاهر", "sun", h("div", { class: "field" }, h("div", {}, h("div", { class: "fl" }, "تم روشن"), h("div", { class: "fh" }, "پیش‌فرض تیره")), h("label", { class: "switch" }, theme, h("span")))),
  ];
}

// ───────────────────────────── راهنمای شروع ─────────────────────────────
let obStep: number | null = null;
const STEP_TITLES = ["نصب افزونه روی Chrome", "نصب افزونه روی Firefox", "ورود دستی به دو حساب", "تأیید حساب اصلی و مقصد", "سلامت ارتباط دو افزونه", "آزمایش روی دمو", "فعال‌سازی بازار واقعی"];

export function onboardingView(vm: ViewModel, a: Actions, rerender: () => void): Child[] {
  const steps = vm.onboarding.steps;
  const cur = obStep ?? Math.max(0, steps.findIndex((s) => s !== "done"));
  const stepper = h(
    "div",
    { class: "stepper" },
    ...STEP_TITLES.map((t, i) => h("div", { class: `step ${steps[i] ?? "todo"}${i === cur ? " current" : ""}`, style: "cursor:pointer", onclick: () => ((obStep = i), rerender()) }, h("div", { class: "dot" }, steps[i] === "done" ? icon("check") : steps[i] === "locked" ? icon("lock") : faNum(i + 1)), t)),
  );
  const check = (ok: boolean, text: string) => h("li", { class: ok ? "" : "pending" }, h("span", { class: "ic" }, icon(ok ? "check" : "clock")), h("span", {}, text));
  const peerAcc = vm.peer?.body.account;
  const body: Child[] = [];
  switch (cur) {
    case 0:
      body.push(h("p", { class: "lead" }, "افزونهٔ «DaryaGold Smart Copier — Master» را در Chrome نصب کنید (راهنمای نصب ویندوز در فایل INSTALL.fa.md همراه بسته)."), h("ul", { class: "checklist" }, check(steps[0] === "done", vm.role === "MASTER" ? "همین افزونه در Chrome نصب است" : "افزونهٔ Chrome از طریق میزبان دیده شد")));
      break;
    case 1:
      body.push(h("p", { class: "lead" }, "افزونهٔ «DaryaGold Smart Copier — Slave» را در Firefox نصب کنید و میزبان محلی را با install.cmd نصب کنید."), h("ul", { class: "checklist" }, check(steps[1] === "done", vm.role === "SLAVE" ? "همین افزونه در Firefox نصب است" : "افزونهٔ Firefox از طریق میزبان دیده شد")));
      break;
    case 2:
      body.push(
        h("p", { class: "lead" }, "در هر مرورگر خودتان وارد حساب DaryaGold شوید (افزونه رمز شما را نمی‌بیند) و صفحهٔ مظنه را با زبانهٔ «معاملات باز» باز کنید. برای آزمایش: https://daryagold.com/market/demo/mazaneh"),
        h("ul", { class: "checklist" }, check(vm.self.tablesReadable.open, `این مرورگر: ${PAGE_FA[vm.self.page]}`), check(!!peerAcc?.tablesReadable.open, `مرورگر دیگر: ${peerAcc ? PAGE_FA[peerAcc.page] : "دیده نمی‌شود"}`)),
      );
      break;
    case 3:
      body.push(
        h("p", { class: "lead" }, "بررسی کنید Chrome حساب اصلی (منبع) و Firefox حساب مقصد باشد. جهت کپی فقط Chrome ← Firefox است و معاملات دستی Firefox هرگز لمس نمی‌شوند."),
        h("ul", { class: "checklist" }, check(steps[2] === "done", "هر دو حساب خوانده شدند"), check(!!vm.onboarding.state.accountsConfirmedAt, "تأیید شما")),
        h("button", { class: "btn btn-primary", "data-action": "confirm-accounts", disabled: steps[2] === "done" ? undefined : true, onclick: () => void a.op("onboarding", { patch: { accountsConfirmedAt: Date.now() } }) }, "تأیید: Chrome = اصلی، Firefox = مقصد"),
      );
      break;
    case 4:
      body.push(h("p", { class: "lead" }, "میزبان محلی باید در هر دو مرورگر وصل باشد و کد جفت‌سازی دو طرف یکی باشد."), hostCard(vm, a));
      break;
    case 5:
      body.push(
        h("p", { class: "lead" }, `روی دمو (هر دو مرورگر روی صفحهٔ دمو) «شروع کپی» را بزنید و در Chrome یک معاملهٔ «سریع» باز و سپس ببندید. وقتی باز شدن و بستن در Firefox تأیید شد، یک چرخه کامل است. لازم: ${faNum(MIN_SIMULATION_CYCLES)} چرخه.`),
        h("ul", { class: "checklist" }, check(vm.onboarding.cycles >= MIN_SIMULATION_CYCLES, `چرخه‌های کامل ثبت‌شده: ${faNum(vm.onboarding.cycles)} از ${faNum(MIN_SIMULATION_CYCLES)}`)),
      );
      break;
    case 6: {
      const rules = h("input", { type: "checkbox", "data-action": "rules", checked: vm.onboarding.state.rulesDeclared ? true : undefined });
      rules.addEventListener("change", () => void a.op("onboarding", { patch: { rulesDeclared: rules.checked, rulesDeclaredAt: Date.now() } }));
      const phrase = h("input", { class: "input", "data-action": "phrase", placeholder: CONFIRM_PHRASE_FA, value: vm.onboarding.state.step7Phrase });
      body.push(
        h("div", { class: "warnbox" }, icon("alert"), h("div", {}, "با فعال‌سازی، کپی‌کننده در حساب واقعی شما با پول واقعی معامله باز و بسته می‌کند. اجرای افزونه روی صفحهٔ واقعی هنوز با یک حساب واقعی آزموده نشده است؛ ابتدا با حجم کم امتحان کنید. توقف اضطراری همیشه در دسترس است.")),
        h("label", { class: "confirm-row" }, rules, h("span", {}, "اعلام می‌کنم قوانین DaryaGold کپی بین دو حساب و سفارش خودکار را مجاز می‌داند (اظهار خودِ من؛ افزونه قوانین را نخوانده است).")),
        h(
          "div",
          { class: "confirm-row mt" },
          h(
            "button",
            {
              class: "btn",
              "data-action": "grant-real",
              disabled: vm.lock.permission ? true : undefined,
              onclick: async () => {
                const ok = await a.requestRealPermission();
                a.flash(ok ? "اجازه داده شد" : "اجازه داده نشد", !ok);
              },
            },
            icon("shield"),
            vm.lock.permission ? " اجازهٔ مرورگر داده شده" : " اجازهٔ مرورگر برای صفحهٔ واقعی",
          ),
        ),
        h("div", { class: "confirm-row mt" }, h("span", {}, "برای تأیید، دقیقاً بنویسید: "), h("b", {}, CONFIRM_PHRASE_FA), phrase, h("button", { class: "btn btn-primary", "data-action": "save-phrase", onclick: () => void a.op("onboarding", { patch: { step7Phrase: phrase.value, step7At: Date.now() } }) }, "ثبت")),
        h("ul", { class: "checklist mt" }, ...(vm.lock.locked ? vm.lock.reasons.map((r) => check(false, r)) : [check(true, "بازار واقعی در این مرورگر باز است")])),
        h("p", { class: "meta" }, "این مرحله باید در هر دو مرورگر انجام شود (Chrome برای مشاهدهٔ صفحهٔ واقعی، Firefox برای اجرا)."),
      );
      break;
    }
  }
  return [fixtureBanner(vm), h("div", { class: "ob" }, stepper, h("section", { class: "card ob-card" }, h("h2", {}, `مرحلهٔ ${faNum(cur + 1)}: ${STEP_TITLES[cur]}`), ...body))];
}
