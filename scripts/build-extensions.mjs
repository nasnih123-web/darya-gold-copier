// Builds dist/chrome-master and dist/firefox-slave (MV3). No minification so reviewers can read the output.
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, copyFileSync } from "node:fs";
import { join } from "node:path";

const TARGETS = [
  { dir: "chrome-master", role: "MASTER", target: ["chrome116"] },
  { dir: "firefox-slave", role: "SLAVE", target: ["firefox128"] },
];

for (const t of TARGETS) {
  const out = join("dist", t.dir);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const common = { bundle: true, format: "iife", target: t.target, define: { __ROLE__: JSON.stringify(t.role) }, legalComments: "none", logLevel: "warning" };
  await build({ ...common, entryPoints: { content: `extensions/${t.dir}/src/content.ts`, background: `extensions/${t.dir}/src/background.ts`, popup: "extensions/shared/popup.ts" }, outdir: out });
  copyFileSync(`extensions/${t.dir}/manifest.json`, join(out, "manifest.json"));
  copyFileSync("extensions/shared/popup.html", join(out, "popup.html"));
  copyFileSync("ui/prototype/styles.css", join(out, "styles.css"));
  cpSync("ui/prototype/fonts", join(out, "fonts"), { recursive: true });
  cpSync("extensions/shared/icons", join(out, "icons"), { recursive: true });
  console.log(`built ${out}`);
}
