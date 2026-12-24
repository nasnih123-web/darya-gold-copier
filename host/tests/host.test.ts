import { describe, expect, it } from "vitest";
import { encodeFrame, FrameDecoder, MAX_MESSAGE_BYTES } from "../src/framing";
import { chromeHostManifest, firefoxHostManifest } from "../src/manifests";
import { handle } from "../src/handler";

describe("native messaging framing", () => {
  it("round-trips across arbitrary chunk boundaries", () => {
    const a = encodeFrame({ type: "ping", t: 1 });
    const b = encodeFrame({ type: "x", s: "سلام" });
    const all = Buffer.concat([a, b]);
    const d = new FrameDecoder();
    const got: unknown[] = [];
    for (let i = 0; i < all.length; i += 3) got.push(...d.push(all.subarray(i, i + 3)));
    expect(got).toEqual([{ type: "ping", t: 1 }, { type: "x", s: "سلام" }]);
    expect(d.pendingBytes).toBe(0);
  });
  it("uses a little-endian 4-byte length prefix", () => {
    const f = encodeFrame({});
    expect(f.readUInt32LE(0)).toBe(2);
    expect(f.subarray(4).toString()).toBe("{}");
  });
  it("rejects oversized frames", () => {
    const h = Buffer.alloc(4);
    h.writeUInt32LE(MAX_MESSAGE_BYTES + 1, 0);
    expect(() => new FrameDecoder().push(h)).toThrow();
    expect(() => encodeFrame({ s: "x".repeat(MAX_MESSAGE_BYTES) })).toThrow();
  });
});

describe("host manifests", () => {
  it("Chrome: allowed_origins with a valid id only", () => {
    const m = chromeHostManifest("C:\\dgsc\\dgsc-host.exe", "a".repeat(32));
    expect(m).toMatchObject({ name: "ir.dgsc.copier_host", type: "stdio", allowed_origins: [`chrome-extension://${"a".repeat(32)}/`] });
    expect(() => chromeHostManifest("x", "not-an-id")).toThrow();
  });
  it("Firefox: allowed_extensions = darya-gold-copier@local", () => {
    expect(firefoxHostManifest("C:\\dgsc\\dgsc-host.exe").allowed_extensions).toEqual(["darya-gold-copier@local"]);
  });
});

describe("handler", () => {
  it("answers ping and says the bridge is not implemented", () => {
    expect(handle({ type: "ping", t: 5 }, () => 9)).toEqual({ type: "pong", t: 5, hostTime: 9, version: "0.1.0-dev", bridge: "NOT_IMPLEMENTED" });
    expect(handle({ type: "open" })).toMatchObject({ type: "error", error: "UNSUPPORTED" });
  });
});
