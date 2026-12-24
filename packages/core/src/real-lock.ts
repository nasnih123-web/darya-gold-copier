/**
 * Real-market lock. Real execution requires ALL of: onboarding step 7 explicitly confirmed with the typed phrase,
 * DaryaGold rules accepted by the owner, ≥ N successful simulation cycles, and the browser permission for the
 * real URL. In this build REAL_EXECUTION_IMPLEMENTED = false, so the lock stays closed regardless.
 */
export const REAL_EXECUTION_IMPLEMENTED = false as const;
export const CONFIRM_PHRASE_FA = "فعال‌سازی کپی";
export const MIN_SIMULATION_CYCLES = 3;

export interface RealLockInput {
  step7Phrase: string;
  rulesAccepted: boolean;
  simulationCyclesOk: number;
  realHostPermissionGranted: boolean;
}

export function evaluateRealLock(i: RealLockInput): { locked: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (i.step7Phrase.replace(/\s+/g, " ").trim() !== CONFIRM_PHRASE_FA) reasons.push("STEP7_NOT_CONFIRMED");
  if (!i.rulesAccepted) reasons.push("RULES_NOT_ACCEPTED");
  if (i.simulationCyclesOk < MIN_SIMULATION_CYCLES) reasons.push("SIMULATION_INCOMPLETE");
  if (!i.realHostPermissionGranted) reasons.push("NO_REAL_PERMISSION");
  if (!REAL_EXECUTION_IMPLEMENTED) reasons.push("NOT_IMPLEMENTED_IN_THIS_BUILD");
  return { locked: reasons.length > 0, reasons };
}
