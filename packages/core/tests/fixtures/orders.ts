/**
 * «اوردرها» fixtures. Headers + empty text OBSERVED 2026-12-24; a real pending row has NOT been seen,
 * so the row format below is SYNTHETIC (assumed to mirror the open-trades «نوع» badges).
 */
import { EMPTY_TEXT, ORDERS_HEADERS, type RowSnapshot, type TableSnapshot } from "../../src/tables";

export const HEADERS = [...ORDERS_HEADERS];
export const SYNTHETIC_BUY_ORDER: RowSnapshot = { cells: ["خرید اوردر", "۲", "۵۳۳۰۰", "۱۴:۰۵:۰۰", "۵۳۷۰۰", "۵۳۱۰۰", ""], kindBadges: ["خرید", "اوردر"] };
export const EMPTY: TableSnapshot = { headers: HEADERS, rows: [{ cells: [EMPTY_TEXT.ORDERS] }] };
export const ONE_ORDER: TableSnapshot = { headers: HEADERS, rows: [SYNTHETIC_BUY_ORDER] };
