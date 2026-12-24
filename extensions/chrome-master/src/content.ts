import { startObserver } from "../../shared/observer";
// Master: observation only. This extension contains no click code at all.
startObserver("MASTER", (o) => void chrome.runtime.sendMessage(o));
