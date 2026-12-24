/** stdio entry point started by the browser (Native Messaging). */
import { encodeFrame, FrameDecoder } from "./framing";
import { handle, type HostRequest } from "./handler";

const decoder = new FrameDecoder();
process.stdin.on("data", (chunk: Buffer) => {
  let msgs: unknown[];
  try {
    msgs = decoder.push(chunk);
  } catch {
    process.exit(1);
  }
  for (const m of msgs) process.stdout.write(encodeFrame(handle(m as HostRequest)));
});
process.stdin.on("end", () => process.exit(0));
