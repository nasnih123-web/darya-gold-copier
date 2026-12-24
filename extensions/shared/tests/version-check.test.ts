// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { checkVersions } from "../../../packages/core/src/wire";
import { versionWarning } from "../ui/views";
import { fixtureViewModel } from "../ui/fixture-data";
import type { ViewModel } from "../runtime-base";

describe("extension version check (Chrome ⇄ Firefox)", () => {
  it("classifies", () => {
    expect(checkVersions("0.4.2", null)).toEqual({ state: "NO_PEER" });
    expect(checkVersions("0.4.2", { extVersion: "0.4.2" }).state).toBe("SAME");
    expect(checkVersions("0.4.2", { extVersion: "0.4.0" })).toEqual({ state: "DIFFERENT", self: "0.4.2", peer: "0.4.0" });
    expect(checkVersions("0.4.2", {}).state).toBe("PEER_TOO_OLD"); // 0.4.1 and older send no version
    expect(checkVersions("0.4.2", { extVersion: 7 }).state).toBe("PEER_TOO_OLD");
  });

  const withPeer = (extVersion: string | undefined): ViewModel => {
    const vm = fixtureViewModel("SLAVE");
    vm.version = "0.4.2";
    vm.peer = { body: { kind: "hb", role: "MASTER", at: 0, account: vm.self, copier: { state: "IDLE", sessionId: null, halted: false, haltReason: null }, pairing: null, ...(extVersion ? { extVersion } : {}) }, receivedAt: 0, fresh: true } as ViewModel["peer"];
    return vm;
  };
  it("shows a visible warning when the versions differ or the peer is older than 0.4.2; nothing when equal", () => {
    const w = versionWarning(withPeer("0.4.0")) as HTMLElement;
    expect(w.getAttribute("data-testid")).toBe("version-warning");
    expect(w.textContent).toContain("Firefox v0.4.2");
    expect(w.textContent).toContain("Chrome: ");
    expect(w.textContent).toContain("v0.4.0");
    expect((versionWarning(withPeer(undefined)) as HTMLElement).textContent).toContain("قدیمی‌تر از 0.4.2");
    expect(versionWarning(withPeer("0.4.2"))).toBeNull();
  });
});
