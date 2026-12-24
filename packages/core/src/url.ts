/** Exact page classification. Observed 2026-12-24 (docs/reports/REAL_MARKET_OBSERVATION_2026-12-24.md). */
export const DEMO_MAZANEH_URL = "https://daryagold.com/market/demo/mazaneh";
export const REAL_MAZANEH_URL = "https://daryagold.com/market/mazaneh";
export const DEMO_TITLE = "دموی معاملات مظنه طلا";
export const REAL_TITLE = "معاملات مظنه طلا";

export type PageKind = "DEMO_MAZANEH" | "REAL_MAZANEH" | "OTHER";

export function classifyUrl(href: string): PageKind {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return "OTHER";
  }
  if (u.protocol !== "https:" || u.hostname !== "daryagold.com" || u.username || u.password || u.port) return "OTHER";
  const path = u.pathname.replace(/\/+$/, "");
  if (path === "/market/demo/mazaneh") return "DEMO_MAZANEH";
  if (path === "/market/mazaneh") return "REAL_MAZANEH";
  return "OTHER";
}

/** URL and document title must agree; a mismatch is treated as OTHER (fail-closed). */
export function classifyPage(href: string, title: string): PageKind {
  const k = classifyUrl(href);
  const t = title.trim();
  if (k === "DEMO_MAZANEH" && t.includes(DEMO_TITLE)) return k;
  if (k === "REAL_MAZANEH" && t.includes(REAL_TITLE) && !t.includes(DEMO_TITLE)) return k;
  return "OTHER";
}
