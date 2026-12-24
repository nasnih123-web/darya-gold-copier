/**
 * «معاملات باز» fixtures.
 * OWNER_ROW_2026_12_24: transcribed from the owner's DEMO screenshot (2026-12-24 14:12) — the only real row seen.
 * Other rows are SYNTHETIC (marked) for detection tests.
 */
import { EMPTY_TEXT, OPEN_TRADES_HEADERS, type RowSnapshot, type TableSnapshot } from "../../src/tables";

export const HEADERS = [...OPEN_TRADES_HEADERS];

// Edit/close cells are icon buttons (pencil / padlock) with no visible text.
export const OWNER_ROW_2026_12_24: RowSnapshot = {
  cells: ["خرید سریع", "۱", "۵۳۴۱۷", "۱۳:۴۴:۱۲", "-۱,۹۰۹,۰۰۰", "۵۳۲۸۰", "۷۰۰۰۰", "۳۰۰۰۰", "", ""],
  kindBadges: ["خرید", "سریع"],
};

export const SYNTHETIC_SELL_ROW: RowSnapshot = {
  cells: ["فروش سریع", "۲", "۵۳۳۹۲", "۱۴:۰۱:۰۵", "۴۰۰,۰۰۰", "۵۳۵۲۰", "۵۳۰۰۰", "۵۳۶۰۰", "", ""],
  kindBadges: ["فروش", "سریع"],
};

export const EMPTY: TableSnapshot = { headers: HEADERS, rows: [{ cells: [EMPTY_TEXT.OPEN_TRADES] }] };
export const ONE_ROW: TableSnapshot = { headers: HEADERS, rows: [OWNER_ROW_2026_12_24] };
export const TWO_ROWS: TableSnapshot = { headers: HEADERS, rows: [OWNER_ROW_2026_12_24, SYNTHETIC_SELL_ROW] };
