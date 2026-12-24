import { startContent } from "../../shared/content-entry";
import { Executor } from "../../shared/executor";
// Slave: the only bundle that contains the executor (form fill + one click per command).
startContent("SLAVE", (deps) => new Executor(deps));
