/**
 * User settings (storage.local key `dgsc.settings`). Every field here is read by running code; there are
 * no display-only settings. Values are clamped on load so a hand-edited store cannot disable a limit.
 */
export interface Settings {
  /** Slave: an OPEN older than this (detect → receive) is refused, never executed late. */
  maxOpenAgeMs: number;
  /** Slave: how long to wait for the new row (open) / row removal (close) after the click. */
  confirmTimeoutMs: number;
  /** Slave: largest «حجم» it will copy; bigger ⇒ refused + halt. 0 = no limit. */
  maxQty: number;
  /** Slave: maximum copied positions open at the same time; more ⇒ refused + halt. 0 = no limit. */
  maxOpenCopies: number;
  /** Desktop notification on halt / mismatch / failure. */
  notifications: boolean;
  /** Local history kept (days); older trades, alerts and events are deleted at startup. */
  retentionDays: number;
  theme: "dark" | "light";
  language: "fa";
}

export const DEFAULT_SETTINGS: Settings = {
  maxOpenAgeMs: 5000,
  confirmTimeoutMs: 8000,
  maxQty: 0,
  maxOpenCopies: 0,
  notifications: true,
  retentionDays: 30,
  theme: "dark",
  language: "fa",
};

export const LIMITS = {
  maxOpenAgeMs: [1000, 60000],
  confirmTimeoutMs: [2000, 30000],
  maxQty: [0, 1000],
  maxOpenCopies: [0, 100],
  retentionDays: [1, 365],
} as const;

const clamp = (v: unknown, [lo, hi]: readonly [number, number], d: number) => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : d;
  return Math.min(hi, Math.max(lo, Math.round(n)));
};

export function normalizeSettings(x: unknown): Settings {
  const s = (x && typeof x === "object" ? x : {}) as Partial<Record<keyof Settings, unknown>>;
  const d = DEFAULT_SETTINGS;
  return {
    maxOpenAgeMs: clamp(s.maxOpenAgeMs, LIMITS.maxOpenAgeMs, d.maxOpenAgeMs),
    confirmTimeoutMs: clamp(s.confirmTimeoutMs, LIMITS.confirmTimeoutMs, d.confirmTimeoutMs),
    maxQty: clamp(s.maxQty, LIMITS.maxQty, d.maxQty),
    maxOpenCopies: clamp(s.maxOpenCopies, LIMITS.maxOpenCopies, d.maxOpenCopies),
    notifications: typeof s.notifications === "boolean" ? s.notifications : d.notifications,
    retentionDays: clamp(s.retentionDays, LIMITS.retentionDays, d.retentionDays),
    theme: s.theme === "light" ? "light" : "dark",
    language: "fa",
  };
}
