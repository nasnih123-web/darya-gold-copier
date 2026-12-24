/**
 * Native Messaging framing: each message = 4-byte length (native byte order; little-endian on Windows/x64/arm64)
 * + UTF-8 JSON. Chrome limits host→browser messages to 1 MB; we enforce that on encode and decode.
 */
export const MAX_MESSAGE_BYTES = 1024 * 1024;

export function encodeFrame(msg: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(msg), "utf8");
  if (json.length > MAX_MESSAGE_BYTES) throw new Error("message too large");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.length, 0);
  return Buffer.concat([header, json]);
}

/** Streaming decoder: feed arbitrary chunks, get complete messages. Oversized or invalid JSON ⇒ throws. */
export class FrameDecoder {
  private buf: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): unknown[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out: unknown[] = [];
    for (;;) {
      if (this.buf.length < 4) break;
      const len = this.buf.readUInt32LE(0);
      if (len > MAX_MESSAGE_BYTES) throw new Error("frame too large");
      if (this.buf.length < 4 + len) break;
      const body = this.buf.subarray(4, 4 + len).toString("utf8");
      this.buf = this.buf.subarray(4 + len);
      out.push(JSON.parse(body));
    }
    return out;
  }

  get pendingBytes(): number {
    return this.buf.length;
  }
}
