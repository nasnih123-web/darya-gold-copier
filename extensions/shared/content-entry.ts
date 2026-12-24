/** Content-script entry: connects to its own background and starts the shared runtime. */
import type { Role } from "../../packages/core/src/wire";
import { runContent } from "./content-runtime";
import { PAGE_PORT, type BgToPage, type PageToBg, type PortLike } from "./messages";

export function startContent(role: Role): void {
  const p = chrome.runtime.connect({ name: PAGE_PORT });
  const port: PortLike<BgToPage, PageToBg> = {
    post: (m) => {
      try {
        p.postMessage(m);
      } catch {
        /* background gone (extension reloaded) */
      }
    },
    onMessage: (cb) => p.onMessage.addListener((m: BgToPage) => cb(m)),
    onDisconnect: (cb) => p.onDisconnect.addListener(() => cb()),
  };
  const rt = runContent(role, port, { doc: document, win: window, now: () => Date.now(), href: () => location.href });
  p.onDisconnect.addListener(() => rt.stop());
}
