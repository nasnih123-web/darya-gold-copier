/**
 * One read of the DaryaGold page: page kind + the three tables parsed separately. Read only.
 * The `signature` covers only identity-relevant data (row keys, TP/SL, which tables are readable), so the
 * live columns «سود/زیان» and «قیمت حراج» ticking do not produce messages.
 */
import { classifyPage, type PageKind } from "../../packages/core/src/url";
import { parseHistory, parseOpenTrades, parseOrders } from "../../packages/core/src/tables";
import { historyKey, orderKey, positionKey } from "../../packages/core/src/detect";
import type { EngineSnapshot } from "../../packages/core/src/master-engine";
import { readTables, type FoundTable } from "./dom-snapshot";

export interface PageRead {
  page: PageKind;
  snap: EngineSnapshot;
  found: FoundTable[];
  errors: string[];
  signature: string;
}

export function readPage(doc: Document = document, href: string = location.href): PageRead {
  const page = classifyPage(href, doc.title);
  const found = readTables(doc);
  const errors: string[] = [];
  const pick = (k: FoundTable["kind"]) => {
    const all = found.filter((f) => f.kind === k);
    if (all.length > 1) errors.push(`${k}:MULTIPLE_TABLES`);
    return all.length === 1 ? all[0] : undefined;
  };
  const o = pick("OPEN_TRADES");
  const p = pick("ORDERS");
  const h = pick("HISTORY");
  const po = o ? parseOpenTrades(o.snapshot) : null;
  const pp = p ? parseOrders(p.snapshot) : null;
  const ph = h ? parseHistory(h.snapshot) : null;
  if (po && !po.ok) errors.push(`OPEN_TRADES:${po.reason}`);
  if (pp && !pp.ok) errors.push(`ORDERS:${pp.reason}`);
  if (ph && !ph.ok) errors.push(`HISTORY:${ph.reason}`);
  const snap: EngineSnapshot = {
    open: po?.ok ? po.rows : [],
    orders: pp?.ok ? pp.rows : [],
    history: ph?.ok ? ph.rows : null,
    readable: { open: !!po?.ok, orders: !!pp?.ok, history: !!ph?.ok },
  };
  const signature = JSON.stringify([
    page,
    snap.readable,
    snap.open.map((r) => `${positionKey(r)}|${r.tp}|${r.sl}`),
    snap.orders.map(orderKey),
    snap.history?.map(historyKey) ?? null,
    errors,
  ]);
  return { page, snap, found, errors, signature };
}
