/** Correlation / event ids (UUID v4 via WebCrypto — available in MV3 workers, Firefox and Node ≥ 20). */
export function newId(): string {
  return globalThis.crypto.randomUUID();
}

export type CommandAction = "OPEN_MARKET" | "PLACE_ORDER" | "CANCEL_ORDER" | "MODIFY_SLTP" | "CLOSE";

/** One key per (correlation, action, revision): the slave executes each key at most once. */
export function idempotencyKey(correlationId: string, action: CommandAction, revision = 0): string {
  if (!/^[0-9a-f-]{36}$/i.test(correlationId)) throw new Error("correlationId must be a UUID");
  if (!Number.isInteger(revision) || revision < 0) throw new Error("revision must be a non-negative integer");
  return `${correlationId}:${action}:${revision}`;
}
