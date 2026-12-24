import { startExtensionBackground } from "../../shared/bg-entry";
// Master: observes and sends. Contains no click/typing code (checked by scripts/validate.mjs).
startExtensionBackground("MASTER");
