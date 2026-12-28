// Static checks on the built extensions: identity, permissions, hosts, the fixed Chrome id, and where click /
// typing code may exist (master: nowhere in content/background; slave: only the executor's single call site).
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const fail = (m) => { console.error("VALIDATE FAIL:", m); process.exitCode = 1; };
const CHROME_ID = /CHROME_EXTENSION_ID = "([a-p]{32})"/.exec(readFileSync("packages/core/src/constants.ts", "utf8"))[1];
const ALLOWED_HOSTS = ["https://daryagold.com/market/demo/mazaneh*"];
const OPTIONAL_HOSTS = ["https://daryagold.com/market/mazaneh*"];
const PERMS = ["storage", "nativeMessaging", "scripting", "notifications", "alarms"];
const TYPING = [/dispatchEvent\(/, /new MouseEvent/, /new PointerEvent/, /new InputEvent/, /\.focus\(/];
const clicks = (src) => (src.match(/\.click\(\)/g) ?? []).length;

for (const dir of ["chrome-master", "firefox-slave"]) {
  const base = join("dist", dir);
  const m = JSON.parse(readFileSync(join(base, "manifest.json"), "utf8"));
  if (m.manifest_version !== 3) fail(`${dir}: not MV3`);
  if (!m.name.startsWith("DaryaGold Smart Copier")) fail(`${dir}: name`);
  if (m.version !== "0.4.4") fail(`${dir}: version ${m.version}`);
  if (JSON.stringify(m.permissions) !== JSON.stringify(PERMS)) fail(`${dir}: permissions must be exactly ${PERMS}`);
  if (JSON.stringify(m.host_permissions) !== JSON.stringify(ALLOWED_HOSTS)) fail(`${dir}: host_permissions`);
  if (JSON.stringify(m.optional_host_permissions) !== JSON.stringify(OPTIONAL_HOSTS)) fail(`${dir}: optional_host_permissions`);
  for (const cs of m.content_scripts) if (JSON.stringify(cs.matches) !== JSON.stringify(ALLOWED_HOSTS)) fail(`${dir}: static content script must match the demo page only (real page = registered after the optional permission)`);
  for (const f of ["background.js", "content.js", "popup.js", "options.js", "popup.html", "options.html", "styles.css", "fonts/OFL.txt", "icons/icon-128.png"]) if (!existsSync(join(base, f))) fail(`${dir}: missing ${f}`);
  for (const f of ["content.js", "background.js", "popup.js", "options.js"]) {
    const src = readFileSync(join(base, f), "utf8");
    if (/dg-bot-host|darya-gold-bot@local/.test(src)) fail(`${dir}/${f}: references the old extension's identifiers`);
    if (/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src)) fail(`${dir}/${f}: HTML string injection`);
  }
  const content = readFileSync(join(base, "content.js"), "utf8");
  const background = readFileSync(join(base, "background.js"), "utf8");
  if (clicks(background) || TYPING.some((p) => p.test(background))) fail(`${dir}/background.js: must not click or type`);
  if (dir === "chrome-master") {
    if (typeof m.background?.service_worker !== "string") fail("chrome: service worker");
    if (!m.key) fail("chrome: fixed key missing");
    else {
      const h = createHash("sha256").update(Buffer.from(m.key, "base64")).digest("hex").slice(0, 32);
      const id = [...h].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
      if (id !== CHROME_ID) fail(`chrome: key gives id ${id}, constants say ${CHROME_ID}`);
    }
    // The master never acts on a page: no executor, no click, no typing in its content script.
    if (clicks(content) || TYPING.some((p) => p.test(content)) || /class Executor/.test(content)) fail("chrome-master/content.js: contains click/typing/executor code");
  } else {
    if (!Array.isArray(m.background?.scripts)) fail("firefox: background.scripts");
    if (m.browser_specific_settings?.gecko?.id !== "darya-gold-copier@local") fail("firefox: gecko id");
    if (m.key) fail("firefox: must not carry the Chrome key");
    if (clicks(content) !== 1) fail(`firefox-slave/content.js: expected exactly one click call site (executor), found ${clicks(content)}`);
  }
}
// The Windows installer must register the same host name and extension ids as the code.
const ps = readFileSync("host-go/installer/install.ps1", "utf8");
if (!ps.includes(`$ChromeId = '${CHROME_ID}'`)) fail("install.ps1: Chrome id differs from constants");
if (!ps.includes("$GeckoId  = 'darya-gold-copier@local'")) fail("install.ps1: gecko id");
if (!ps.includes("$HostName = 'ir.dgsc.copier_host'")) fail("install.ps1: host name");
if (!/allowed_origins = @\("chrome-extension:\/\/\$ChromeId\/"\)/.test(ps)) fail("install.ps1: allowed_origins");
// The Go host must report the same version and know the same Chrome id (used by --diag).
const goMain = readFileSync("host-go/cmd/dgsc-host/main.go", "utf8");
const pkgV = JSON.parse(readFileSync("package.json", "utf8")).version;
if (!goMain.includes(`Version  = "${pkgV}"`)) fail(`dgsc-host Version differs from package.json ${pkgV}`);
if (!goMain.includes(`ChromeID = "${CHROME_ID}"`)) fail("dgsc-host ChromeID differs from constants");
if (!readFileSync("host-go/installer/diag.cmd", "utf8").includes("--diag")) fail("diag.cmd must run dgsc-host --diag");
if (!process.exitCode) console.log("validate: OK");
