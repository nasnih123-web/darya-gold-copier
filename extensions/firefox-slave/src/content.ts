import { startObserver } from "../../shared/observer";
// Slave: in phase 1–3 it only observes its own tables (counts). Execution is not implemented.
startObserver("SLAVE", (o) => void chrome.runtime.sendMessage(o));
