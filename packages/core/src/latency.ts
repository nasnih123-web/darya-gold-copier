/** Latency timestamps per operation and Median / P95 / Max (nearest-rank). Never reports "zero latency". */
export interface LatencyStamps {
  tEventSiteClock?: string; // «زمان» column, 1 s resolution, site clock — informational only
  tDetect: number;
  tSend?: number;
  tHostIn?: number;
  tHostOut?: number;
  tReceive?: number;
  tClick?: number;
  tConfirm?: number;
}

export interface LatencySummary {
  count: number;
  median: number | null;
  p95: number | null;
  max: number | null;
  mean: number | null;
}

export function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1]!;
}

export function summarize(samples: number[]): LatencySummary {
  const xs = samples.filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  if (xs.length === 0) return { count: 0, median: null, p95: null, max: null, mean: null };
  const mid = xs.length >> 1;
  const median = xs.length % 2 ? xs[mid]! : (xs[mid - 1]! + xs[mid]!) / 2;
  return { count: xs.length, median, p95: percentile(xs, 95), max: xs[xs.length - 1]!, mean: xs.reduce((a, b) => a + b, 0) / xs.length };
}

/** Segment durations in ms; a missing stamp ⇒ the segment is absent (never filled in). */
export function segments(s: LatencyStamps): Partial<Record<"detectToConfirm" | "sendToReceive" | "clickToConfirm" | "detectToClick", number>> {
  const d = (a?: number, b?: number) => (a !== undefined && b !== undefined && b >= a ? b - a : undefined);
  const out: Partial<Record<"detectToConfirm" | "sendToReceive" | "clickToConfirm" | "detectToClick", number>> = {};
  const pairs = { detectToConfirm: d(s.tDetect, s.tConfirm), sendToReceive: d(s.tSend, s.tReceive), clickToConfirm: d(s.tClick, s.tConfirm), detectToClick: d(s.tDetect, s.tClick) };
  for (const [k, v] of Object.entries(pairs)) if (v !== undefined) out[k as keyof typeof out] = v;
  return out;
}
