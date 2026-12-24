/**
 * Popup: shows ONLY what is really known. Transport, copy start/stop and execution are not implemented in this
 * phase, so they are shown as such — there are no controls pretending to work.
 * Built with DOM APIs (no innerHTML) — AMO linter rule UNSAFE_VAR_ASSIGNMENT.
 */
import { PRODUCT_NAME, VERSION } from "../../packages/core/src/constants";
import type { Observation, Role } from "./observer";
import { STATUS_KEY } from "./background";

declare const __ROLE__: Role;

type Child = Node | string | null | undefined | false;
function h(tag: string, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const c of children) if (c) el.append(c);
  return el;
}

const PAGE_FA: Record<Observation["page"], string> = { DEMO_MAZANEH: "دمو مظنه", REAL_MAZANEH: "مظنهٔ واقعی (فقط مشاهده)", OTHER: "صفحهٔ DaryaGold شناخته‌شده باز نیست" };
const fa = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n.toLocaleString("fa-IR"));
const item = (title: string, meta: string, pill?: HTMLElement, danger = false) =>
  h("div", { class: "list-item" }, h("div", { class: "body" }, h("div", { class: "title", ...(danger ? { style: "color:var(--red)" } : {}) }, title), h("div", { class: "meta" }, meta)), pill);

async function render(): Promise<void> {
  const root = document.getElementById("app")!;
  const st = (await chrome.storage.session.get(STATUS_KEY))[STATUS_KEY] as Observation | undefined;
  const roleFa = __ROLE__ === "MASTER" ? "Chrome · حساب اصلی (فقط مشاهده)" : "Firefox · حساب مقصد";
  const tables = st ? `معاملات باز ${st.tables.open ? "✓" : "—"} · اوردرها ${st.tables.orders ? "✓" : "—"} · تاریخچه ${st.tables.history ? "✓" : "—"}` : "—";

  const parts: Child[] = [
    h("div", { class: "brand" }, h("div", { class: "brand-mark" }, "DG"), h("div", {}, h("div", { class: "brand-name" }, PRODUCT_NAME), h("div", { class: "brand-sub" }, roleFa))),
    st?.duplicateInstance ? h("div", { class: "warnbox" }, "نسخهٔ دیگری از همین افزونه روی این صفحه فعال است؛ این نسخه فقط اعلام می‌کند و کاری نمی‌کند.") : null,
    h(
      "section",
      { class: "card", style: "padding:14px" },
      h(
        "div",
        { class: "list" },
        item("صفحه", st ? PAGE_FA[st.page] : "هنوز صفحه‌ای مشاهده نشده"),
        item("جدول‌های خوانده‌شده", tables),
        item("ردیف‌ها", `باز ${fa(st?.counts.open)} · در انتظار ${fa(st?.counts.orders)}`),
        item("آخرین تغییر تشخیص‌داده‌شده", st?.changes.at(-1)?.type ?? "—"),
        st && st.parseErrors.length ? item("خطای خواندن", st.parseErrors.join("، "), undefined, true) : null,
      ),
    ),
    h(
      "section",
      { class: "card", style: "padding:14px;margin-top:12px" },
      h(
        "div",
        { class: "list" },
        item("ارتباط دو مرورگر", "پیاده‌سازی نشده (فاز ۴)", h("span", { class: "pill idle" }, "غیرفعال")),
        item("کپی معاملات", "در این نسخه هیچ کلیکی انجام نمی‌شود", h("span", { class: "pill warn" }, "فقط مشاهده")),
      ),
    ),
    h("div", { class: "popup-foot" }, h("span", { style: "color:var(--faint)" }, "نسخهٔ آزمایشی"), h("span", { class: "mono", style: "color:var(--faint)" }, `v${VERSION}`)),
  ];
  root.replaceChildren(...parts.filter((p): p is Node | string => !!p));
}

void render();
chrome.storage.session.onChanged.addListener(() => void render());
