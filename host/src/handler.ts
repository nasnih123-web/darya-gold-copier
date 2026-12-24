/**
 * Message handling of one host instance. Phase-1–3 scope: health check only.
 * The named-pipe bridge between the Chrome and Firefox instances is NOT implemented yet
 * (docs/PHASE2_ARCHITECTURE.fa.md §2); `bridge` reports that honestly.
 */
import { VERSION } from "../../packages/core/src/constants";

export type HostRequest = { type: "ping"; t?: number } | { type: string; [k: string]: unknown };

export function handle(req: HostRequest, now: () => number = Date.now): Record<string, unknown> {
  if (req && req.type === "ping") {
    return { type: "pong", t: typeof req.t === "number" ? req.t : null, hostTime: now(), version: VERSION, bridge: "NOT_IMPLEMENTED" };
  }
  return { type: "error", error: "UNSUPPORTED", got: typeof req?.type === "string" ? req.type : null };
}
