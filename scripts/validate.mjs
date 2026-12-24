// Static checks on the built extensions: manifest identity, permissions, no click code, no forbidden origins.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const fail = (m) => { console.error("VALIDATE FAIL:", m); process.exitCode = 1; };
const EXPECT = {
  "chrome-master": { bg: (m) => typeof m.background?.service_worker === "string" },
  "firefox-slave": { bg: (m) => Array.isArray(m.background?.scripts), gecko: "darya-gold-copier@local" },
};
const ALLOWED_HOSTS = ["https://daryagold.com/market/demo/mazaneh*"];
const OPTIONAL_HOSTS = ["https://daryagold.com/market/mazaneh*"];

for (const [dir, exp] of Object.entries(EXPECT)) {
  const base = join("dist", dir);
  const m = JSON.parse(readFileSync(join(base, "manifest.json"), "utf8"));
  if (m.manifest_version !== 3) fail(`${dir}: not MV3`);
  if (!m.name.startsWith("DaryaGold Smart Copier")) fail(`${dir}: name must start with "DaryaGold Smart Copier"`);
  if (!exp.bg(m)) fail(`${dir}: wrong background type`);
  if (exp.gecko && m.browser_specific_settings?.gecko?.id !== exp.gecko) fail(`${dir}: gecko id`);
  if (JSON.stringify(m.permissions) !== JSON.stringify(["storage"])) fail(`${dir}: permissions must be exactly ["storage"] in this phase`);
  if (JSON.stringify(m.host_permissions) !== JSON.stringify(ALLOWED_HOSTS)) fail(`${dir}: host_permissions`);
  if (JSON.stringify(m.optional_host_permissions) !== JSON.stringify(OPTIONAL_HOSTS)) fail(`${dir}: optional_host_permissions`);
  for (const cs of m.content_scripts) if (JSON.stringify(cs.matches) !== JSON.stringify(ALLOWED_HOSTS)) fail(`${dir}: content script must match the demo page only`);
  for (const f of ["background.js", "content.js", "popup.js", "popup.html", "styles.css", "fonts/OFL.txt", "icons/icon-128.png"]) if (!existsSync(join(base, f))) fail(`${dir}: missing ${f}`);
  for (const f of ["content.js", "background.js", "popup.js"]) {
    const src = readFileSync(join(base, f), "utf8");
    // Phase 1–3: no code path may click, dispatch input or type on the page.
    for (const pat of [/\.click\(/, /dispatchEvent\(/, /new MouseEvent/, /new PointerEvent/, /new InputEvent/, /\.value\s*=/, /\.focus\(/])
      if (pat.test(src)) fail(`${dir}/${f}: forbidden pattern ${pat}`);
    if (/dg-bot-host|darya-gold-bot@local/.test(src)) fail(`${dir}/${f}: references the old extension's identifiers`);
  }
}
if (!process.exitCode) console.log("validate: OK");
