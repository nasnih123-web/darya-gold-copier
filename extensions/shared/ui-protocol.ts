import type { Settings } from "../../packages/core/src/settings";
import type { OnboardingState } from "./runtime-base";

export type UiRequest =
  | { type: "dgsc.ui"; op: "get" | "start" | "stop" | "emergency" | "reset" | "testLink" | "clearAlerts" }
  | { type: "dgsc.ui"; op: "saveSettings"; settings: Partial<Settings> }
  | { type: "dgsc.ui"; op: "onboarding"; patch: Partial<OnboardingState> }
  | { type: "dgsc.ui"; op: "realPermission"; granted: boolean };
