/**
 * «تاریخچه» fixtures. Headers OBSERVED 2026-12-24: demo has 7 columns, real adds «اشتراک گذاری».
 * «نوع» is ONE string here («خرید سریع» / «فروش سریع»), not badges. Values are SYNTHETIC
 * (the owner's real history rows are not copied into the repo).
 */
import { EMPTY_TEXT, HISTORY_HEADERS_DEMO, HISTORY_HEADERS_REAL, type TableSnapshot } from "../../src/tables";

export const DEMO_HEADERS = [...HISTORY_HEADERS_DEMO];
export const REAL_HEADERS = [...HISTORY_HEADERS_REAL];

export const DEMO_EMPTY: TableSnapshot = { headers: DEMO_HEADERS, rows: [{ cells: [EMPTY_TEXT.HISTORY] }] };

/** Closed row matching OWNER_ROW_2026_12_24 (same side, مقدار, قیمت ورود = قیمت, زمان ورود = زمان). */
export const DEMO_CLOSED_OWNER_ROW: TableSnapshot = {
  headers: DEMO_HEADERS,
  rows: [{ cells: ["خرید سریع", "۱", "۵۳۴۱۷", "۱۳:۴۴:۱۲", "۵۳۳۲۰", "۱۴:۳۰:۰۱", "-۲,۲۳۱,۰۰۰"] }],
};

export const REAL_TWO_ROWS: TableSnapshot = {
  headers: REAL_HEADERS,
  rows: [
    { cells: ["فروش سریع", "۱", "۵۳۳۵۰", "۱۱:۰۲:۳۳", "۵۳۳۱۰", "۱۱:۲۰:۰۰", "۹۲۰,۰۰۰", ""] },
    { cells: ["خرید سریع", "۲", "۵۳۲۰۰", "۱۰:۱۵:۰۰", "۵۳۲۹۰", "۱۰:۴۰:۱۲", "۴,۱۴۰,۰۰۰", ""] },
  ],
};
