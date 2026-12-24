// Packages the release into <out> (default release/): Chrome zip, Firefox zip + unsigned .xpi, Windows host zip
// (exe + installer + diag.cmd + Persian guide), INSTALL.fa.md and SHA256SUMS. Needs `npm run build` and
// host-go/dist/dgsc-host.exe (GOOS=windows GOARCH=amd64 go build). Uses the system `zip` (-X: no extra attributes).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2] ?? "release");
const V = JSON.parse(readFileSync("package.json", "utf8")).version;
const exe = "host-go/dist/dgsc-host.exe";
for (const p of ["dist/chrome-master/manifest.json", "dist/firefox-slave/manifest.json", exe, "docs/INSTALL.fa.md"]) if (!existsSync(p)) throw new Error(`missing ${p}`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const zipDir = (dir, file) => execFileSync("zip", ["-X", "-q", "-r", file, "."], { cwd: dir });
const chrome = join(out, `darya-gold-copier-chrome-master-${V}.zip`);
const firefox = join(out, `darya-gold-copier-firefox-slave-${V}.zip`);
zipDir("dist/chrome-master", chrome);
zipDir("dist/firefox-slave", firefox);
copyFileSync(firefox, join(out, `darya-gold-copier-firefox-slave-${V}-unsigned.xpi`));

const stage = join(out, ".host");
mkdirSync(stage, { recursive: true });
copyFileSync(exe, join(stage, "dgsc-host.exe"));
for (const f of ["install.cmd", "install.ps1", "uninstall.cmd", "uninstall.ps1", "diag.cmd"]) copyFileSync(join("host-go/installer", f), join(stage, f));
copyFileSync("docs/INSTALL.fa.md", join(stage, "INSTALL.fa.md"));
writeFileSync(
  join(stage, "THIRD_PARTY.txt"),
  "dgsc-host.exe is built with Go and includes:\n- github.com/Microsoft/go-winio v0.6.2 (MIT License)\n- golang.org/x/sys v0.28.0 (BSD-3-Clause)\n- the Go standard library (BSD-3-Clause)\n",
);
zipDir(stage, join(out, `darya-gold-copier-host-windows-amd64-${V}.zip`));
rmSync(stage, { recursive: true, force: true });
copyFileSync("docs/INSTALL.fa.md", join(out, "INSTALL.fa.md"));

const files = readdirSync(out).filter((f) => f !== "SHA256SUMS").sort();
const sums = files.map((f) => `${createHash("sha256").update(readFileSync(join(out, f))).digest("hex")}  ${f}`).join("\n") + "\n";
writeFileSync(join(out, "SHA256SUMS"), sums);
process.stdout.write(sums);
