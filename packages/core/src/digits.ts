/** Persian/Arabic-Indic digit handling. Observed on the real page (2026-12-24): table digits are Persian. */
const FA = "۰۱۲۳۴۵۶۷۸۹";
const AR = "٠١٢٣٤٥٦٧٨٩";

export function toLatinDigits(s: string): string {
  let out = "";
  for (const ch of s) {
    const fa = FA.indexOf(ch);
    const ar = AR.indexOf(ch);
    out += fa >= 0 ? String(fa) : ar >= 0 ? String(ar) : ch;
  }
  return out;
}

/**
 * Strict number parser for a table cell: Persian/Latin digits, thousands separators (, ٬),
 * decimal (. ٫), a leading minus (- − or the bidi-marked form), optional «تومان». Anything else ⇒ null (never a guess).
 */
export function parseFaNumber(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  let s = toLatinDigits(raw)
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\u00a0\s]/g, "")
    .replace(/تومان$/, "")
    .replace(/[٬,]/g, "")
    .replace(/٫/g, ".")
    .replace(/^[−–]/, "-");
  // A trailing minus can appear when RTL text is extracted visually.
  if (/^\d+(\.\d+)?-$/.test(s)) s = "-" + s.slice(0, -1);
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Empty TP/SL cells: "", "—", "-", "–" ⇒ null (not set). Non-empty but unparsable ⇒ undefined (error). */
export function parseOptionalLevel(raw: string | null | undefined): number | null | undefined {
  const t = (raw ?? "").trim();
  if (t === "" || t === "—" || t === "-" || t === "–") return null;
  const n = parseFaNumber(t);
  return n === null ? undefined : n;
}

/** «۱۳:۴۴:۱۲» ⇒ "13:44:12" (HH:MM:SS) or null. */
export function parseClock(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const s = toLatinDigits(raw).trim();
  const m = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const [h, mi, se] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (h > 23 || mi > 59 || se > 59) return null;
  return `${String(h).padStart(2, "0")}:${m[2]}:${m[3]}`;
}
