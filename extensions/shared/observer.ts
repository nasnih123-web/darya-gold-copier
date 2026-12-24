/**
 * Content-script observation loop shared by both extensions. Event-driven (MutationObserver), no polling.
 * Phase 1–3 scope: parse the three tables, detect changes, report counts to the background. NO clicking,
 * NO transport to the other browser yet.
 */
import { classifyPage, type PageKind } from "../../packages/core/src/url";
import { parseHistory, parseOpenTrades, parseOrders } from "../../packages/core/src/tables";
import { detectChanges, type DetectedChange, type MasterSnapshot } from "../../packages/core/src/detect";
import { DOM_PREFIX } from "../../packages/core/src/constants";
import { readTables } from "./dom-snapshot";

export type Role = "MASTER" | "SLAVE";

export interface Observation {
  type: "dgsc.observation";
  role: Role;
  page: PageKind;
  at: number;
  tables: { open: boolean; orders: boolean; history: boolean };
  counts: { open: number | null; orders: number | null; history: number | null };
  parseErrors: string[];
  changes: Array<{ type: DetectedChange["type"]; at: number }>;
  duplicateInstance: boolean;
}

function snapshot(): { snap: MasterSnapshot; tables: Observation["tables"]; errors: string[] } {
  const found = readTables();
  const errors: string[] = [];
  const pick = (k: "OPEN_TRADES" | "ORDERS" | "HISTORY") => found.find((f) => f.kind === k);
  const o = pick("OPEN_TRADES");
  const p = pick("ORDERS");
  const h = pick("HISTORY");
  const po = o ? parseOpenTrades(o.snapshot) : null;
  const pp = p ? parseOrders(p.snapshot) : null;
  const ph = h ? parseHistory(h.snapshot) : null;
  if (po && !po.ok) errors.push(`OPEN_TRADES:${po.reason}`);
  if (pp && !pp.ok) errors.push(`ORDERS:${pp.reason}`);
  if (ph && !ph.ok) errors.push(`HISTORY:${ph.reason}`);
  return {
    snap: { open: po?.ok ? po.rows : [], orders: pp?.ok ? pp.rows : [], history: ph?.ok ? ph.rows : null },
    tables: { open: !!po?.ok, orders: !!pp?.ok, history: !!ph?.ok },
    errors,
  };
}

export function startObserver(role: Role, send: (o: Observation) => void): void {
  const page = classifyPage(location.href, document.title);
  const marker = `data-${DOM_PREFIX}instance`;
  const duplicateInstance = document.documentElement.hasAttribute(marker);
  if (!duplicateInstance) document.documentElement.setAttribute(marker, role);

  let prev: ReturnType<typeof snapshot> | null = null;
  let scheduled = false;
  const recent: Observation["changes"] = [];

  const run = () => {
    scheduled = false;
    const cur = snapshot();
    // Only compare when the same tables were readable both times; a tab switch is not a trade event.
    if (prev && prev.tables.open === cur.tables.open && prev.tables.orders === cur.tables.orders) {
      for (const c of detectChanges(prev.snap, cur.snap)) recent.push({ type: c.type, at: Date.now() });
      recent.splice(0, Math.max(0, recent.length - 20));
    }
    prev = cur;
    send({
      type: "dgsc.observation",
      role,
      page,
      at: Date.now(),
      tables: cur.tables,
      counts: { open: cur.tables.open ? cur.snap.open.length : null, orders: cur.tables.orders ? cur.snap.orders.length : null, history: cur.snap.history ? cur.snap.history.length : null },
      parseErrors: cur.errors,
      changes: [...recent],
      duplicateInstance,
    });
  };

  if (page === "OTHER" || duplicateInstance) {
    send({ type: "dgsc.observation", role, page, at: Date.now(), tables: { open: false, orders: false, history: false }, counts: { open: null, orders: null, history: null }, parseErrors: [], changes: [], duplicateInstance });
    return;
  }
  new MutationObserver(() => {
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(run);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true });
  run();
}
