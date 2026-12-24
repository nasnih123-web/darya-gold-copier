/**
 * Real-market lock (onboarding step 7). Execution on https://daryagold.com/market/mazaneh requires ALL of:
 *  - the browser permission for the real URL (optional_host_permissions, granted by the user in step 7);
 *  - the owner's declaration that DaryaGold's rules allow copying between two accounts and automated orders.
 *    Recorded as USER_DECLARED (owner's statement, 2026-12-24) — we did not read the rules ourselves;
 *  - at least MIN_SIMULATION_CYCLES complete demo cycles (open + close both confirmed) recorded locally;
 *  - the exact typed confirmation phrase.
 * The lock is evaluated in the background AND re-checked by the executor right before every click on the
 * real page. The demo page needs none of this.
 */
export const CONFIRM_PHRASE_FA = "فعال‌سازی کپی واقعی";
export const MIN_SIMULATION_CYCLES = 3;

export interface RealLockInput {
  step7Phrase: string;
  rulesDeclared: boolean;
  simulationCyclesOk: number;
  realHostPermissionGranted: boolean;
}

export type RealLockReason = "STEP7_NOT_CONFIRMED" | "RULES_NOT_DECLARED" | "SIMULATION_INCOMPLETE" | "NO_REAL_PERMISSION";

export const REAL_LOCK_REASON_FA: Record<RealLockReason, string> = {
  STEP7_NOT_CONFIRMED: "عبارت تأیید مرحلهٔ ۷ تایپ نشده است",
  RULES_NOT_DECLARED: "اظهار مالک دربارهٔ مجاز بودن کپی در قوانین DaryaGold ثبت نشده است",
  SIMULATION_INCOMPLETE: `کمتر از ${MIN_SIMULATION_CYCLES} چرخهٔ کامل آزمایشی روی دمو (باز + بستن تأییدشده) ثبت شده است`,
  NO_REAL_PERMISSION: "اجازهٔ مرورگر برای صفحهٔ بازار واقعی داده نشده است",
};

/** Zero-width non-joiner and spacing are normalised so the user's keyboard layout does not matter. */
const normPhrase = (s: string) => s.replace(/[\u200c\u200f\u200e]/g, "").replace(/\s+/g, " ").trim();

export function evaluateRealLock(i: RealLockInput): { locked: boolean; reasons: RealLockReason[] } {
  const reasons: RealLockReason[] = [];
  if (normPhrase(i.step7Phrase) !== normPhrase(CONFIRM_PHRASE_FA)) reasons.push("STEP7_NOT_CONFIRMED");
  if (!i.rulesDeclared) reasons.push("RULES_NOT_DECLARED");
  if (i.simulationCyclesOk < MIN_SIMULATION_CYCLES) reasons.push("SIMULATION_INCOMPLETE");
  if (!i.realHostPermissionGranted) reasons.push("NO_REAL_PERMISSION");
  return { locked: reasons.length > 0, reasons };
}
