/**
 * DOM → TableSnapshot (read only). Generic: any <table> whose header row matches one of the three observed
 * header sets. OBSERVED (real demo page saved 2026-12-24, fixtures/real-demo-2026-12-24): «سفارش‌های من» is
 * three real <table class="w-full"> elements with <thead>/<tbody>; an empty table has one <tr> with one <td>
 * holding the empty-state text. All three are in the DOM at once; the inactive tab panes are wrapped in a
 * Tailwind `<div class="hidden">` (a CSS class, not the `hidden` attribute) and are still read here — the saved
 * page shows all three panes rendered. Whether React keeps an inactive pane LIVE is UNKNOWN, so the UI still
 * asks to keep «معاملات باز» selected. Panes hidden by the `hidden` attribute / aria-hidden / inline
 * display:none are skipped. The row elements are returned beside the snapshot so the slave executor can find
 * the copier's own row. This module never clicks, focuses or types.
 */
import { identifyTable, type TableKind, type TableSnapshot } from "../../packages/core/src/tables";

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

function leafTexts(cell: Element): string[] {
  const out: string[] = [];
  cell.querySelectorAll("*").forEach((el) => {
    if (el.children.length === 0) {
      const t = text(el);
      if (t) out.push(t);
    }
  });
  return out;
}

export interface FoundTable {
  kind: TableKind;
  variant?: "DEMO" | "REAL";
  snapshot: TableSnapshot;
  table: HTMLTableElement;
  /** Body row elements, index-aligned with snapshot.rows. */
  rowEls: HTMLTableRowElement[];
}

/** Inside an element the extension itself added (never read, never clicked). */
export const isExtensionOwned = (el: Element) => el.closest("[data-dgsc-owned]") !== null;
const isHidden = (el: Element) => el.closest("[hidden], [aria-hidden='true'], [style*='display: none'], [style*='display:none']") !== null;

export function readTables(root: ParentNode = document): FoundTable[] {
  const found: FoundTable[] = [];
  root.querySelectorAll("table").forEach((table) => {
    if (isExtensionOwned(table) || isHidden(table)) return;
    const headRow = table.querySelector("thead tr") ?? table.querySelector("tr");
    if (!headRow) return;
    const headers = [...headRow.querySelectorAll("th,td")].map(text);
    const id = identifyTable(headers);
    if (!id) return;
    const bodyRows = [...table.querySelectorAll("tbody tr")].filter((tr) => tr !== headRow);
    const rows = bodyRows.map((tr) => {
      const cells = [...tr.querySelectorAll("td,th")];
      const badges = cells[0] ? leafTexts(cells[0]) : [];
      return { cells: cells.map(text), ...(badges.length > 1 ? { kindBadges: badges } : {}) };
    });
    found.push({ kind: id.kind, ...(id.variant ? { variant: id.variant } : {}), snapshot: { headers, rows }, table, rowEls: bodyRows as HTMLTableRowElement[] });
  });
  return found;
}
