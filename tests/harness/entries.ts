/** Bundled by the E2E setup into one script per page: mounts the FIXTURE site, then the harness. */
import { mountSite } from "../fixtures/site-sim";
import { startHarness } from "./page-harness";
import type { Role } from "../../packages/core/src/wire";

declare global {
  interface Window {
    __dgscBoot: { role: Role; variant: "demo" | "real"; layout: "tabs" | "all" };
    __sim: ReturnType<typeof mountSite>;
  }
}

const boot = window.__dgscBoot;
window.__sim = mountSite(document, { variant: boot.variant, layout: boot.layout, serverDelayMs: 120 });
void startHarness(boot.role);
