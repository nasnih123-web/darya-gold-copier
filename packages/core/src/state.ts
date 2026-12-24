/**
 * Copier session state machine (docs/PHASE2_ARCHITECTURE.fa.md §8).
 * IDLE → ARMING (baseline being recorded) → ACTIVE → STOPPED; EMERGENCY_STOP from any state,
 * left only by an explicit RESET. Stopping never closes or edits anything.
 */
export type CopierState = "IDLE" | "ARMING" | "ACTIVE" | "STOPPED" | "EMERGENCY_STOP";
export type CopierInput =
  | { type: "START"; masterReady: boolean; slaveReady: boolean; hostReady: boolean }
  | { type: "BASELINE_RECORDED" }
  | { type: "STOP" }
  | { type: "EMERGENCY_STOP" }
  | { type: "RESET" }
  | { type: "LINK_LOST" };

export interface Transition {
  state: CopierState;
  accepted: boolean;
  reason?: string;
}

export function step(state: CopierState, input: CopierInput): Transition {
  if (input.type === "EMERGENCY_STOP") return { state: "EMERGENCY_STOP", accepted: true };
  if (state === "EMERGENCY_STOP") {
    return input.type === "RESET" ? { state: "IDLE", accepted: true } : { state, accepted: false, reason: "EMERGENCY_STOP_REQUIRES_RESET" };
  }
  switch (input.type) {
    case "START": {
      if (state !== "IDLE" && state !== "STOPPED") return { state, accepted: false, reason: "ALREADY_RUNNING" };
      const missing = [!input.masterReady && "MASTER", !input.slaveReady && "SLAVE", !input.hostReady && "HOST"].filter(Boolean);
      if (missing.length) return { state, accepted: false, reason: `NOT_READY:${missing.join(",")}` };
      return { state: "ARMING", accepted: true };
    }
    case "BASELINE_RECORDED":
      return state === "ARMING" ? { state: "ACTIVE", accepted: true } : { state, accepted: false, reason: "NOT_ARMING" };
    case "STOP":
      return state === "ARMING" || state === "ACTIVE" ? { state: "STOPPED", accepted: true } : { state, accepted: false, reason: "NOT_RUNNING" };
    case "LINK_LOST":
      // Losing a link pauses sending: the session is stopped, nothing is closed.
      return state === "ARMING" || state === "ACTIVE" ? { state: "STOPPED", accepted: true, reason: "LINK_LOST" } : { state, accepted: false };
    case "RESET":
      return state === "ARMING" || state === "ACTIVE" ? { state, accepted: false, reason: "STOP_FIRST" } : { state: "IDLE", accepted: true };
  }
}

/** Only ACTIVE may send/execute new commands. */
export const canSendCommands = (s: CopierState): boolean => s === "ACTIVE";
