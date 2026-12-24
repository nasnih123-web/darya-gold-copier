/** Messages between a content script and its own background over a runtime.Port named "dgsc-page". */
import type { PageKind } from "../../packages/core/src/url";
import type { EngineSnapshot } from "../../packages/core/src/master-engine";
import type { Multiset } from "../../packages/core/src/slave-logic";
import type { CommandStatus, Command } from "../../packages/core/src/wire";

export const PAGE_PORT = "dgsc-page";

export type PageToBg =
  | { type: "snapshot"; page: PageKind; snap: EngineSnapshot; errors: string[]; duplicateInstance: boolean; tDetect: number }
  | { type: "keepalive" }
  | { type: "arm"; key: string; preKeys: Multiset }
  | { type: "clicked"; key: string; tClick: number }
  | { type: "result"; key: string; result: ExecResult };

export interface ExecResult {
  status: CommandStatus;
  detail?: string;
  slaveKey?: string;
  slavePrice?: number;
  slaveTime?: string;
  exitPrice?: number;
  tClick?: number;
  tConfirm?: number;
}

export type BgToPage =
  | { type: "config"; allowExecute: boolean; allowReal: boolean; halted: boolean }
  | { type: "exec"; cmd: Command; slaveKey?: string; confirmTimeoutMs: number; allowReal: boolean }
  | { type: "armed"; key: string; ok: boolean; reason?: string }
  | { type: "halt"; halted: boolean };

/** Minimal port abstraction so the same runtime runs over chrome.runtime.Port and the FIXTURE harness. */
export interface PortLike<In, Out> {
  post(msg: Out): void;
  onMessage(cb: (msg: In) => void): void;
  onDisconnect(cb: () => void): void;
}
