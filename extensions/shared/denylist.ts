/**
 * Controls the executor must never click, whatever the caller asks. Adapted from the old repo
 * (darya-gold-bot feature/trade-copier, src/extension/content/hints.ts `denyReason`), reviewed against the
 * 2026-12-24 observation of this site: portfolio «بستن»/«افزایش پرتفو»/«کاهش پرتفو», «لغو سفارش», the news
 * close, the portfolio-type toggle, the «اوردر» tab, «ویرایش» (pencil) and «اشتراک گذاری» in «تاریخچه».
 */
export const norm = (s: string | null | undefined): string => (s ?? "").replace(/[\u200c\u200f\u200e]/g, "").replace(/[\s\u00a0]+/g, " ").trim();

export function ownText(el: Element): string {
  let s = "";
  for (const n of Array.from(el.childNodes)) if (n.nodeType === 3) s += n.textContent ?? "";
  return norm(s);
}

export type DenyCode = "NEWS_CLOSE" | "PORTFOLIO_TYPE" | "ORDER_TAB" | "PORTFOLIO_CONTROL" | "CANCEL_ORDER" | "PORTFOLIO_CLOSE" | "EDIT" | "SHARE" | "EXTENSION_OWNED";

export function denyReason(el: Element): DenyCode | null {
  if (el.closest("[data-dgsc-owned]")) return "EXTENSION_OWNED";
  const t = norm(el.textContent);
  const named = norm(`${el.getAttribute("aria-label") ?? ""} ${el.getAttribute("title") ?? ""}`);
  const both = `${t} ${named}`;
  if (/بستن\s*اخبار/.test(both)) return "NEWS_CLOSE";
  if (/^(یک|نیم) واحدی$/.test(t)) return "PORTFOLIO_TYPE";
  if (/^اوردر$/.test(t)) return "ORDER_TAB";
  if (/(افزایش|کاهش|بستن)\s*پرتفو/.test(both)) return "PORTFOLIO_CONTROL";
  if (/لغو\s*سفارش/.test(both)) return "CANCEL_ORDER";
  if (/ویرایش/.test(both)) return "EDIT";
  if (/اشتراک\s*گذاری/.test(both)) return "SHARE";
  if (/بستن/.test(t) || /بستن/.test(named)) {
    // «بستن» whose surrounding card is the portfolio card = close the whole PORTFOLIO.
    let a: Element | null = el.parentElement;
    for (let i = 0; a && i < 6; i++, a = a.parentElement) {
      if (a.matches("tr, [role='row']")) return null; // a table row: judged by the row logic of the executor
      if (/پرتفوی شما|افزایش\s*پرتفو|کاهش\s*پرتفو|ارزش پرتفو|پرتفوی مسدود/.test(norm(a.textContent))) return "PORTFOLIO_CLOSE";
    }
  }
  return null;
}

export const isButtonLike = (e: Element) =>
  e.tagName === "BUTTON" || e.getAttribute("role") === "button" || (e.tagName === "INPUT" && ["button", "submit"].includes((e as HTMLInputElement).type));
