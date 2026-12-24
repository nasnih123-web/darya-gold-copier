/**
 * Signed envelope between the two extensions (through the local host). HMAC-SHA256 over a canonical JSON
 * string with a pairing key shared in onboarding step 5. Rejects: bad signature, other session, wrong
 * direction, replayed/old seq, future or stale timestamps. The host only forwards frames; it cannot forge.
 */
export type Role = "MASTER" | "SLAVE";

export interface Envelope<T = unknown> {
  v: 1;
  sessionId: string;
  from: Role;
  seq: number;
  sentAt: number;
  body: T;
  sig?: string;
}

const enc = new TextEncoder();

/** Canonical JSON: object keys sorted recursively; `sig` excluded. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const o = value as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => k !== "sig" && o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`;
}

async function hmacKey(secret: Uint8Array): Promise<CryptoKey> {
  if (secret.length < 16) throw new Error("pairing secret too short");
  return globalThis.crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => (/^[0-9a-f]{64}$/.test(h) ? new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16))) : null);

export async function sign<T>(env: Envelope<T>, secret: Uint8Array): Promise<Envelope<T>> {
  const key = await hmacKey(secret);
  const sig = toHex(await globalThis.crypto.subtle.sign("HMAC", key, enc.encode(canonical(env))));
  return { ...env, sig };
}

export interface VerifyContext {
  secret: Uint8Array;
  sessionId: string;
  expectFrom: Role;
  lastSeq: number;
  now: number;
  maxAgeMs: number;
  maxFutureMs?: number;
}

export type VerifyResult = { ok: true } | { ok: false; reason: "BAD_SIG" | "SESSION" | "DIRECTION" | "REPLAY" | "STALE" | "FUTURE" | "MALFORMED" };

export async function verify(env: Envelope, ctx: VerifyContext): Promise<VerifyResult> {
  if (!env || env.v !== 1 || typeof env.sig !== "string" || !Number.isInteger(env.seq) || typeof env.sentAt !== "number") return { ok: false, reason: "MALFORMED" };
  const sig = fromHex(env.sig);
  if (!sig) return { ok: false, reason: "MALFORMED" };
  const key = await hmacKey(ctx.secret);
  const good = await globalThis.crypto.subtle.verify("HMAC", key, sig, enc.encode(canonical(env)));
  if (!good) return { ok: false, reason: "BAD_SIG" };
  if (env.sessionId !== ctx.sessionId) return { ok: false, reason: "SESSION" };
  if (env.from !== ctx.expectFrom) return { ok: false, reason: "DIRECTION" };
  if (env.seq <= ctx.lastSeq) return { ok: false, reason: "REPLAY" };
  if (env.sentAt > ctx.now + (ctx.maxFutureMs ?? 1000)) return { ok: false, reason: "FUTURE" };
  if (ctx.now - env.sentAt > ctx.maxAgeMs) return { ok: false, reason: "STALE" };
  return { ok: true };
}
