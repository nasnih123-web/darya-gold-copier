/**
 * DOM → TableSnapshot (read only). Generic: any <table> whose header row matches one of the three observed
 * header sets. That the site renders «سفارش‌های من» as <table> elements is ASSUMED (only header texts were
 * observed); if it does not, nothing is identified and the popup says so — no guessing.
 * This module never clicks, focuses or types.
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
}

export function readTables(root: ParentNode = document): FoundTable[] {
  const found: FoundTable[] = [];
  root.querySelectorAll("table").forEach((table) => {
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
    found.push({ kind: id.kind, ...(id.variant ? { variant: id.variant } : {}), snapshot: { headers, rows } });
  });
  return found;
}
