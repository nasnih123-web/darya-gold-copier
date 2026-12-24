/**
 * Bodies exchanged between the two extensions through the native host. The host enforces the
 * one-way table (MASTER: cmd/ctl/hb, SLAVE: ack/status/hb) and authenticates the pipe; the extensions
 * validate every body again here and drop anything malformed (never guess).
 */
import type { Side } from "./tables";
import type { CopierState } from "./state";

export type Market = "DEMO" | "REAL";
export type Role = "MASTER" | "SLAVE";

export interface Stamps {
  /** «زمان» column of the master row (site clock, 1 s resolution) — informational only. */
  tEventSiteClock?: string;
  tDetect?: number;
  tSend?: number;
  tHostIn?: number;
  tHostOut?: number;
  tReceive?: number;
  tClick?: number;
  tConfirm?: number;
  /** Master received the slave's ack. */
  tAck?: number;
}

interface CmdBase {
  kind: "cmd";
  v: 1;
  sessionId: string;
  correlationId: string;
  idempotencyKey: string;
  eventId: string;
  market: Market;
  stamps: Stamps;
}
export interface OpenMarketCmd extends CmdBase {
  action: "OPEN_MARKET";
  side: Side;
  qty: number;
  tp: number | null;
  sl: number | null;
  masterPrice: number;
  masterTime: string;
}
export interface CloseCmd extends CmdBase {
  action: "CLOSE";
}
export type Command = OpenMarketCmd | CloseCmd;

export type CtlOp = "START" | "STOP" | "EMERGENCY_STOP" | "RESET";
export interface CtlBody {
  kind: "ctl";
  op: CtlOp;
  sessionId: string | null;
  market?: Market;
  at: number;
}

/** What one browser knows about its own DaryaGold page. */
export interface AccountStatus {
  role: Role;
  page: "DEMO_MAZANEH" | "REAL_MAZANEH" | "OTHER" | "NONE";
  /** «معاملات باز» readable ⇒ the account looks signed in (the table only renders for a signed-in user — inferred). */
  tablesReadable: { open: boolean; orders: boolean; history: boolean };
  openCount: number | null;
  ordersCount: number | null;
  linkedOpenCount: number;
  parseErrors: string[];
  duplicateInstance: boolean;
  /** Slave only: may execute on the real page (lock open). */
  realUnlocked?: boolean;
  at: number;
}

export interface HbBody {
  kind: "hb";
  role: Role;
  at: number;
  account: AccountStatus;
  copier: { state: CopierState; sessionId: string | null; halted: boolean; haltReason: string | null };
  /** Fingerprint of the pairing key as reported by this side's host (both sides must show the same). */
  pairing: string | null;
  /** Extension version of the sender (since 0.4.2; absent ⇒ the peer is 0.4.1 or older). */
  extVersion?: string;
}

export type VersionCheck =
  | { state: "NO_PEER" }
  | { state: "SAME"; self: string; peer: string }
  | { state: "DIFFERENT"; self: string; peer: string }
  | { state: "PEER_TOO_OLD"; self: string };

/** Compare this extension's version with the one the other browser last reported. */
export function checkVersions(self: string, peer: { extVersion?: unknown } | null | undefined): VersionCheck {
  if (!peer) return { state: "NO_PEER" };
  const v = typeof peer.extVersion === "string" && peer.extVersion.length > 0 && peer.extVersion.length < 32 ? peer.extVersion : null;
  if (v === null) return { state: "PEER_TOO_OLD", self };
  return v === self ? { state: "SAME", self, peer: v } : { state: "DIFFERENT", self, peer: v };
}
export type StatusBody = Omit<HbBody, "kind"> & { kind: "status" };

export type CommandStatus =
  | "CONFIRMED" // open: new matching row appeared; close: row gone (+ history when readable)
  | "CONFIRMED_ROW_GONE" // close: row disappeared, «تاریخچه» confirmation not available yet
  | "FAILED_NOT_SENT" // a precheck failed; nothing was clicked
  | "UNKNOWN" // clicked, no confirmation in time ⇒ halted
  | "MISMATCH" // clicked, a different row appeared ⇒ halted
  | "REFUSED" // rejected before execution (session, stale, limits, lock, halted)
  | "DUPLICATE" // idempotency key seen before (previous status in detail)
  | "ALREADY_CLOSED" // close: linked row no longer present (site TP/SL or settlement)
  | "NO_LINK"; // close: the open was never confirmed

export interface AckBody {
  kind: "ack";
  ref: string; // idempotencyKey, or "START"/"STOP"/... for ctl
  sessionId: string | null;
  correlationId?: string;
  action?: Command["action"] | CtlOp;
  status: CommandStatus | "BASELINE_RECORDED" | "OK";
  detail?: string;
  slavePrice?: number;
  slaveTime?: string;
  exitPrice?: number;
  stamps: Stamps;
}

export type WireBody = Command | CtlBody | HbBody | StatusBody | AckBody;

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isStr = (x: unknown): x is string => typeof x === "string" && x.length > 0;
const isLevel = (x: unknown) => x === null || isNum(x);
const isUuid = (x: unknown) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x);

/** Strict validation of an incoming body; null ⇒ drop. */
export function parseWireBody(x: unknown): WireBody | null {
  if (!x || typeof x !== "object") return null;
  const b = x as Record<string, unknown>;
  switch (b["kind"]) {
    case "cmd": {
      if (b["v"] !== 1 || !isUuid(b["sessionId"]) || !isUuid(b["correlationId"]) || !isStr(b["idempotencyKey"]) || !isUuid(b["eventId"])) return null;
      if (b["market"] !== "DEMO" && b["market"] !== "REAL") return null;
      if (!b["stamps"] || typeof b["stamps"] !== "object") return null;
      if (b["action"] === "OPEN_MARKET") {
        if ((b["side"] !== "BUY" && b["side"] !== "SELL") || !isNum(b["qty"]) || (b["qty"] as number) <= 0) return null;
        if (!isLevel(b["tp"]) || !isLevel(b["sl"]) || !isNum(b["masterPrice"]) || typeof b["masterTime"] !== "string") return null;
        if (b["idempotencyKey"] !== `${b["correlationId"]}:OPEN_MARKET:0`) return null;
        return b as unknown as OpenMarketCmd;
      }
      if (b["action"] === "CLOSE") {
        if (b["idempotencyKey"] !== `${b["correlationId"]}:CLOSE:0`) return null;
        return b as unknown as CloseCmd;
      }
      return null;
    }
    case "ctl":
      if (!["START", "STOP", "EMERGENCY_STOP", "RESET"].includes(b["op"] as string) || !isNum(b["at"])) return null;
      if (b["sessionId"] !== null && !isUuid(b["sessionId"])) return null;
      if (b["op"] === "START" && (!isUuid(b["sessionId"]) || (b["market"] !== "DEMO" && b["market"] !== "REAL"))) return null;
      return b as unknown as CtlBody;
    case "hb":
    case "status":
      if ((b["role"] !== "MASTER" && b["role"] !== "SLAVE") || !isNum(b["at"]) || !b["account"] || !b["copier"]) return null;
      return b as unknown as HbBody | StatusBody;
    case "ack":
      if (!isStr(b["ref"]) || !isStr(b["status"]) || !b["stamps"] || typeof b["stamps"] !== "object") return null;
      return b as unknown as AckBody;
    default:
      return null;
  }
}
