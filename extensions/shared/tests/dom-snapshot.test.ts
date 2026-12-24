// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readTables } from "../dom-snapshot";
import { OPEN_TRADES_HEADERS, ORDERS_HEADERS, HISTORY_HEADERS_REAL, parseOpenTrades } from "../../../packages/core/src/tables";

// FIXTURE markup (assumed <table> structure; the site's real markup was not captured).
const table = (headers: readonly string[], rows: string[]) =>
  `<table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;

describe("readTables (DOM → snapshot, read only)", () => {
  it("finds each of the three tables separately and reads badges in «نوع»", () => {
    document.body.innerHTML =
      table(OPEN_TRADES_HEADERS, [
        `<tr><td><span>خرید</span><span>سریع</span></td><td>۱</td><td>۵۳۴۱۷</td><td>۱۳:۴۴:۱۲</td><td><span>-۱,۹۰۹,۰۰۰</span></td><td>۵۳۲۸۰</td><td>۷۰۰۰۰</td><td>۳۰۰۰۰</td><td><button aria-label="ویرایش"><svg></svg></button></td><td><button><svg></svg></button></td></tr>`,
      ]) +
      table(ORDERS_HEADERS, [`<tr><td colspan="7">لیست سفارش‌های در انتظار شما خالی است</td></tr>`]) +
      table(HISTORY_HEADERS_REAL, [`<tr><td>فروش سریع</td><td>۱</td><td>۵۳۳۵۰</td><td>۱۱:۰۲:۳۳</td><td>۵۳۳۱۰</td><td>۱۱:۲۰:۰۰</td><td>۹۲۰,۰۰۰</td><td><button>اشتراک گذاری</button></td></tr>`]) +
      table(["نام", "قیمت"], [`<tr><td>x</td><td>1</td></tr>`]);
    const found = readTables();
    expect(found.map((f) => f.kind)).toEqual(["OPEN_TRADES", "ORDERS", "HISTORY"]);
    expect(found[2]!.variant).toBe("REAL");
    expect(found[0]!.snapshot.rows[0]!.kindBadges).toEqual(["خرید", "سریع"]);
    const parsed = parseOpenTrades(found[0]!.snapshot);
    expect(parsed.ok && parsed.rows[0]).toMatchObject({ side: "BUY", origin: "MARKET", qty: 1, price: 53417, tp: 70000, sl: 30000 });
  });
  it("ignores tables with unknown headers", () => {
    document.body.innerHTML = table(["نوع", "مقدار"], []);
    expect(readTables()).toEqual([]);
  });
});
