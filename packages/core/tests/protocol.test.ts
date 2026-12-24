import { describe, expect, it } from "vitest";
import { canonical, sign, verify, type Envelope } from "../src/protocol";

const secret = new Uint8Array(32).fill(7);
const base: Envelope<{ a: number; b: string }> = { v: 1, sessionId: "s1", from: "MASTER", seq: 5, sentAt: 1000, body: { b: "x", a: 1 } };
const ctx = { secret, sessionId: "s1", expectFrom: "MASTER" as const, lastSeq: 4, now: 1500, maxAgeMs: 5000 };

describe("protocol", () => {
  it("canonical JSON sorts keys and drops sig", () => {
    expect(canonical({ b: 1, a: { d: 2, c: 3 }, sig: "z" })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });
  it("accepts a correctly signed envelope", async () => {
    expect(await verify(await sign(base, secret), ctx)).toEqual({ ok: true });
  });
  it("rejects tampering, wrong key, replay, wrong direction, stale", async () => {
    const s = await sign(base, secret);
    expect(await verify({ ...s, body: { a: 2, b: "x" } }, ctx)).toEqual({ ok: false, reason: "BAD_SIG" });
    expect(await verify(s, { ...ctx, secret: new Uint8Array(32).fill(8) })).toEqual({ ok: false, reason: "BAD_SIG" });
    expect(await verify(s, { ...ctx, lastSeq: 5 })).toEqual({ ok: false, reason: "REPLAY" });
    expect(await verify(s, { ...ctx, expectFrom: "SLAVE" })).toEqual({ ok: false, reason: "DIRECTION" });
    expect(await verify(s, { ...ctx, now: 10_000 })).toEqual({ ok: false, reason: "STALE" });
    expect(await verify({ ...s, sig: "zz" }, ctx)).toEqual({ ok: false, reason: "MALFORMED" });
  });
});
