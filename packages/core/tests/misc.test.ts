import { describe, expect, it } from "vitest";
import { idempotencyKey, newId } from "../src/ids";
import { segments, summarize } from "../src/latency";
import { canSendCommands, step } from "../src/state";
import { CONFIRM_PHRASE_FA, evaluateRealLock } from "../src/real-lock";
import { DOM_PREFIX, GECKO_ID, PRODUCT_NAME } from "../src/constants";

describe("identity does not collide with darya-gold-bot", () => {
  it("uses its own name, gecko id and DOM prefix", () => {
    expect(PRODUCT_NAME).toBe("DaryaGold Smart Copier");
    expect(GECKO_ID).toBe("darya-gold-copier@local");
    expect(DOM_PREFIX).toBe("dgsc-");
  });
});

describe("ids", () => {
  it("UUID v4 correlation ids and stable idempotency keys", () => {
    const id = newId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(idempotencyKey(id, "OPEN_MARKET")).toBe(`${id}:OPEN_MARKET:0`);
    expect(() => idempotencyKey("x", "CLOSE")).toThrow();
  });
});

describe("latency", () => {
  it("median / P95 (nearest rank) / max", () => {
    const s = summarize([400, 410, 420, 430, 440, 450, 460, 470, 480, 490, 500, 510, 520, 530, 540, 550, 560, 570, 580, 900]);
    expect(s).toMatchObject({ count: 20, median: 495, p95: 580, max: 900 });
    expect(summarize([])).toEqual({ count: 0, median: null, p95: null, max: null, mean: null });
  });
  it("missing stamps produce no segment", () => {
    expect(segments({ tDetect: 100, tClick: 120, tConfirm: 560 })).toEqual({ detectToConfirm: 460, clickToConfirm: 440, detectToClick: 20 });
  });
});

describe("state machine", () => {
  it("start requires all links, then baseline, then ACTIVE", () => {
    expect(step("IDLE", { type: "START", masterReady: true, slaveReady: false, hostReady: true })).toMatchObject({ accepted: false, reason: "NOT_READY:SLAVE" });
    const a = step("IDLE", { type: "START", masterReady: true, slaveReady: true, hostReady: true });
    expect(a.state).toBe("ARMING");
    expect(canSendCommands(a.state)).toBe(false);
    expect(step(a.state, { type: "BASELINE_RECORDED" }).state).toBe("ACTIVE");
  });
  it("emergency stop from anywhere; only RESET leaves it", () => {
    expect(step("ACTIVE", { type: "EMERGENCY_STOP" }).state).toBe("EMERGENCY_STOP");
    expect(step("EMERGENCY_STOP", { type: "START", masterReady: true, slaveReady: true, hostReady: true })).toMatchObject({ accepted: false });
    expect(step("EMERGENCY_STOP", { type: "RESET" }).state).toBe("IDLE");
  });
  it("RESET while running is refused; link loss stops", () => {
    expect(step("ACTIVE", { type: "RESET" })).toMatchObject({ state: "ACTIVE", accepted: false, reason: "STOP_FIRST" });
    expect(step("ACTIVE", { type: "LINK_LOST" }).state).toBe("STOPPED");
  });
});

describe("real-market lock", () => {
  it("opens only when every condition holds", () => {
    expect(evaluateRealLock({ step7Phrase: CONFIRM_PHRASE_FA, rulesDeclared: true, simulationCyclesOk: 3, realHostPermissionGranted: true })).toEqual({ locked: false, reasons: [] });
  });
  it("ZWNJ / spacing of the typed phrase does not matter, other words do", () => {
    const base = { rulesDeclared: true, simulationCyclesOk: 3, realHostPermissionGranted: true };
    expect(evaluateRealLock({ ...base, step7Phrase: "  فعالسازی   کپی واقعی " }).locked).toBe(false);
    expect(evaluateRealLock({ ...base, step7Phrase: "فعال‌سازی کپی" }).reasons).toEqual(["STEP7_NOT_CONFIRMED"]);
  });
  it("lists every missing condition", () => {
    expect(evaluateRealLock({ step7Phrase: "", rulesDeclared: false, simulationCyclesOk: 2, realHostPermissionGranted: false }).reasons).toEqual([
      "STEP7_NOT_CONFIRMED",
      "RULES_NOT_DECLARED",
      "SIMULATION_INCOMPLETE",
      "NO_REAL_PERMISSION",
    ]);
  });
});
