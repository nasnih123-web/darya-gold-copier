/** Background shared by both extensions: keeps the latest observation in storage.session for the popup. */
import { STORAGE_PREFIX } from "../../packages/core/src/constants";
import type { Observation } from "./observer";

export const STATUS_KEY = `${STORAGE_PREFIX}status`;

export function startBackground(): void {
  chrome.runtime.onMessage.addListener((msg: unknown, sender) => {
    const o = msg as Observation;
    if (!o || o.type !== "dgsc.observation" || sender.id !== chrome.runtime.id) return;
    void chrome.storage.session.set({ [STATUS_KEY]: o });
  });
}
