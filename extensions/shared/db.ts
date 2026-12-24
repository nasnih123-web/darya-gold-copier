/**
 * IndexedDB `dgsc-copier` (extension origin; never the page's). Stores:
 *   trades   (key correlationId)  — one record per copied trade, both sides (stamps, legs, statuses)
 *   commands (key idempotencyKey) — slave: RECEIVED → EXECUTING → final; preKeys written BEFORE the click
 *   alerts   (auto key)           — halts, mismatches, failures
 *   events   (auto key)           — what happened, for «تاریخچه تغییرات»
 *   sessions (key sessionId)
 * No password, cookie, balance or phone number is ever stored.
 */
import { DB_NAME } from "../../packages/core/src/constants";
import type { Multiset } from "../../packages/core/src/slave-logic";
import type { TradeRecord } from "../../packages/core/src/stats";
import type { Command, CommandStatus, Stamps } from "../../packages/core/src/wire";

export type CommandPhase = "RECEIVED" | "EXECUTING" | "DONE";

export interface CommandRecord {
  key: string;
  correlationId: string;
  action: Command["action"];
  phase: CommandPhase;
  status?: CommandStatus;
  detail?: string;
  preKeys?: Multiset;
  cmd: Command;
  stamps: Stamps;
  receivedAt: number;
  updatedAt: number;
}

export type AlertLevel = "info" | "warn" | "error";
export interface AlertRecord {
  id?: number;
  at: number;
  level: AlertLevel;
  code: string;
  text: string;
  correlationId?: string;
}
export interface EventRecord {
  id?: number;
  at: number;
  type: string;
  text: string;
  correlationId?: string;
}
export interface SessionRecord {
  sessionId: string;
  market: string;
  startedAt: number;
  endedAt?: number;
  endReason?: string;
}

const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))));

export class CopierDB {
  private constructor(private readonly db: IDBDatabase) {}

  static open(name: string = DB_NAME, idb: IDBFactory = indexedDB): Promise<CopierDB> {
    return new Promise((resolve, reject) => {
      const r = idb.open(name, 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        db.createObjectStore("trades", { keyPath: "correlationId" }).createIndex("updatedAt", "updatedAt");
        db.createObjectStore("commands", { keyPath: "key" }).createIndex("phase", "phase");
        db.createObjectStore("alerts", { keyPath: "id", autoIncrement: true }).createIndex("at", "at");
        db.createObjectStore("events", { keyPath: "id", autoIncrement: true }).createIndex("at", "at");
        db.createObjectStore("sessions", { keyPath: "sessionId" });
      };
      r.onsuccess = () => resolve(new CopierDB(r.result));
      r.onerror = () => reject(r.error);
    });
  }

  private store(name: string, mode: IDBTransactionMode = "readonly") {
    return this.db.transaction(name, mode).objectStore(name);
  }

  putTrade(t: TradeRecord) {
    return req(this.store("trades", "readwrite").put(t));
  }
  getTrade(id: string) {
    return req(this.store("trades").get(id)) as Promise<TradeRecord | undefined>;
  }
  /** Newest first. */
  async trades(limit = 500): Promise<TradeRecord[]> {
    const all = (await req(this.store("trades").index("updatedAt").getAll())) as TradeRecord[];
    return all.reverse().slice(0, limit);
  }
  async updateTrade(id: string, f: (t: TradeRecord) => TradeRecord): Promise<TradeRecord | undefined> {
    const t = await this.getTrade(id);
    if (!t) return undefined;
    const n = f(t);
    await this.putTrade(n);
    return n;
  }

  putCommand(c: CommandRecord) {
    return req(this.store("commands", "readwrite").put(c));
  }
  getCommand(key: string) {
    return req(this.store("commands").get(key)) as Promise<CommandRecord | undefined>;
  }
  commandsInPhase(phase: CommandPhase) {
    return req(this.store("commands").index("phase").getAll(phase)) as Promise<CommandRecord[]>;
  }

  addAlert(a: AlertRecord) {
    return req(this.store("alerts", "readwrite").add(a));
  }
  async alerts(limit = 100): Promise<AlertRecord[]> {
    return ((await req(this.store("alerts").getAll())) as AlertRecord[]).reverse().slice(0, limit);
  }
  clearAlerts() {
    return req(this.store("alerts", "readwrite").clear());
  }
  addEvent(e: EventRecord) {
    return req(this.store("events", "readwrite").add(e));
  }
  async events(limit = 200): Promise<EventRecord[]> {
    return ((await req(this.store("events").getAll())) as EventRecord[]).reverse().slice(0, limit);
  }
  putSession(s: SessionRecord) {
    return req(this.store("sessions", "readwrite").put(s));
  }
  async sessions(): Promise<SessionRecord[]> {
    return (await req(this.store("sessions").getAll())) as SessionRecord[];
  }

  /** Retention: delete trades/alerts/events older than `before` (ms epoch). */
  async prune(before: number): Promise<number> {
    let n = 0;
    for (const [name, idx] of [
      ["trades", "updatedAt"],
      ["alerts", "at"],
      ["events", "at"],
    ] as const) {
      const keys = await req(this.store(name).index(idx).getAllKeys(IDBKeyRange.upperBound(before, true)));
      const s = this.store(name, "readwrite");
      for (const k of keys) {
        s.delete(k);
        n++;
      }
    }
    return n;
  }
}
