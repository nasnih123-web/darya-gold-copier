# DaryaGold Smart Copier

**English** | [فارسی](README.fa.md)

A one-way browser-extension trade copier for two DaryaGold accounts on the same
Windows computer: Chrome acts as the **Master** (observation only — it never
clicks or types), Firefox acts as the **Slave** (it executes with exactly the
same volume and the same TP/SL), and the two browsers talk through a local Go
host over Native Messaging. There is no cloud service in between.

> [!WARNING]
> **Read this before anything else.**
>
> - Automated trading tools may be **prohibited by DaryaGold's platform
>   rules**. The stated penalty can include **account block and balance
>   seizure**.
> - Using this software therefore requires **written permission from the
>   platform** covering this use. Nothing in this repository proves that such
>   permission exists for any particular account; the only record in the
>   project is the owner's own declaration.
> - This project is **demo-first**. The real-market mode is **locked by
>   default, has never been tested on the real market, and must not be
>   presented or treated as ready for real trading**.
> - This software is not financial advice and does not place trades on its
>   own initiative: it only mirrors, under strict fail-closed rules, market
>   trades that a human opens and closes manually in the Master account.

## Why this exists

A trader who operates two DaryaGold accounts (for example their own account
and a second account they are authorized to operate) and trades the مظنه
(mazaneh) market has to repeat every open and close by hand in a second
browser, at the same volume and with the same take-profit/stop-loss, while
the price moves. Doing that manually is slow and error-prone, and a missed
close is a real loss.

This project automates exactly that mirroring — and nothing more — under three
constraints that shape the whole design:

1. **No credentials, no cloud.** The user logs into both accounts themselves.
   The extensions never read passwords, cookies, or balances, request only
   four browser permissions, and communicate only through a local host process
   on the same computer.
2. **Exact copy, no scaling.** The Slave executes the same direction, the
   same volume (no multiplier), and the same TP/SL as the Master trade.
3. **Fail closed.** Any situation the software cannot interpret with certainty
   stops copying and raises an alert instead of clicking. A missed copy is
   recoverable; a wrong click is not.

Manual trades placed directly in Firefox are never touched: the copier only
acts on trades it opened itself, identified by the row key recorded when the
open was confirmed.

## What it copies — and what it does not

| Master action | Behavior |
| --- | --- |
| Open a «سریع» (market/fast) trade | Copied to the Slave: same direction, same volume, same TP/SL |
| Close a trade the copier opened | Copied: closes exactly the Slave row recorded at open confirmation |
| Close by the site itself (TP/SL hit, settlement) | Detected as `CLOSED_EXTERNALLY`, alert raised, no action taken |
| «اوردر» (pending order) placed or filled | **Not copied** — copying stops and an alert is raised |
| TP/SL edited on an open trade | **Not copied** — copying stops and an alert is raised |
| Partial close | **Not copied** — detected only, copying stops, alert raised |
| Order cancellation | **Not copied** — detected only, copying stops, alert raised |
| Trades already open before "start copying" | Never copied; only trades opened after start are mirrored |

Only the مظنه market is in scope. Nothing else on the platform is automated.

## Features

### Trade copying

- Copies market («سریع») opens with the same direction, the same volume, and
  the same TP/SL — no volume multiplier.
- Copies closes for exactly the Slave row whose key was recorded when the
  corresponding open was confirmed; no other row is ever closed.
- Only trades opened after copying is started are mirrored; pre-existing rows
  are never copied.
- Two-sided confirmation against the site's own tables: an open is confirmed
  only when exactly one new matching row appears; a close is confirmed by the
  row's disappearance and the history table.
- Site-side closes (TP/SL/settlement) are reported as `CLOSED_EXTERNALLY`
  with an alert and no action.
- DOM observation via `MutationObserver` (no polling), reading the three site
  tables — orders, open trades, and history — and parsing both Persian and
  Latin digits.
- «سریع»/«اوردر» tab detection built from the real demo markup (0.4.2), with a
  sanitized fixture of the real page in the test suite; any ambiguity rejects
  the command without clicking.

### Safety and stopping (fail-closed)

- Every uncertain state stops copying and alerts **without clicking**:
  pending orders, order fills, TP/SL edits, unknown-origin rows, two identical
  rows, and `UNKNOWN`/`MISMATCH` outcomes.
- Executor denylist: the Slave never clicks portfolio close/increase/
  decrease, order cancel, portfolio type, the «اوردر» tab, "edit", and similar
  controls. The Firefox bundle contains exactly one `click()` call site,
  enforced by an automated check.
- Pre-execution gate before any click: session present, copying active, not
  stopped, page ready, demo/real market identical on both sides, real-market
  lock satisfied, command not stale, volume cap and open-copy cap respected.
- Idempotency: a duplicate command key returns `DUPLICATE`; after a restart
  mid-execution the state is reconciled against the real table and the click
  is never repeated; stale commands are declared stale instead of executed.
- Volume/TP/SL are written with the native value setter and read back before
  clicking; `EXECUTING` is recorded in IndexedDB before the click; a final
  "last look" check runs immediately before clicking.
- Copying can only be started from Chrome, with all preconditions met; it can
  be stopped from either browser; emergency stop is `Alt+Shift+X`. Stops
  never close open trades. A restart while active comes back **stopped**, with
  an alert.
- Desktop notifications on stop, mismatch, and error.

### Real-market lock

The real-market page has **no access by default**. Execution there requires
all four conditions, satisfied **separately in each browser**:

1. Browser permission for the real-market page.
2. The owner's declaration regarding DaryaGold's rules (`USER_DECLARED`).
3. At least **3 complete demo cycles**.
4. Typing the exact confirmation phrase «فعال‌سازی کپی واقعی».

The lock is re-checked before every click. Even with all four conditions met,
real-market operation is **untested** (see [Status](#current-status-and-honest-limitations)).

### Local host and security

- Go host speaking Native Messaging framing (1 MB cap), detecting its role
  (MASTER/SLAVE) from the browser's launch argument.
- Browsers connect through a Windows named pipe (name derived from the user
  SID, DACL restricted to the current user) or a Unix socket, with automatic
  role recovery.
- A 32-byte pairing key generated once and never overwritten; mutual
  challenge–response handshake; HMAC-SHA256 on every frame; duplicate sequence
  numbers and timestamps outside ±30 seconds are rejected. The extensions
  never see the key — only a pairing code for visual comparison.
- One-way flow is enforced inside the host itself: MASTER may only send
  `cmd`/`ctl`/`hb`, SLAVE only `ack`/`status`/`hb`. The host stores nothing.
- Per-role file logs with rotation and no message bodies; `--diag` flag and
  `diag.cmd` for diagnostics; a warning when the two extensions' versions
  differ (0.4.2).

### User interface (Persian, RTL)

- Full dashboard plus popup driven by live data; Vazirmatn font bundled with
  the package.
- Sections: status with the three connection nodes, start/stop/emergency
  controls, preconditions checklist, last-copy latency, accounts and
  connection test, trades with filters and per-stage timing detail, latency
  statistics (median / P95 / max) with JSON export, settings, and a 7-step
  getting-started guide that reflects real state.
- A fixture/demo display mode with a visible FIXTURE banner; UI screenshots
  are kept in `docs/`.
- Real settings with clamping: maximum open-command age (default 5 s, range
  1–60), confirmation timeout (8 s), volume cap, open-copy cap, notifications,
  record retention (30 days), dark/light theme. UI language is Persian only.
- IndexedDB records with full per-stage timestamps, which feed the latency
  statistics.

### Installer and packaging

- Windows installer that needs **no administrator rights** (per-user, HKCU),
  can install over a running host (since 0.4.2), and ships an uninstaller.
- Release packaging: Chrome zip, Firefox zip plus unsigned `.xpi`, host zip,
  `INSTALL.fa.md`, and `SHA256SUMS`; Persian installation guide and phase
  documents included.

## Architecture

```
Chrome page (Master account)
  └─ content script ──Port──▶ service worker (MasterEngine + IndexedDB)
                                 └─ connectNative ──▶ dgsc-host (MASTER)
                                                          │  named pipe,
                                                          │  HMAC, one-way
                                 ┌─ connectNative ──▶ dgsc-host (SLAVE)
Firefox page (Slave account)     │
  └─ content script (Executor) ◀─Port── background (SlaveRuntime)
```

- `packages/core` — pure copying logic, no DOM (`@dgsc/core`).
- `extensions/shared` — page reading, Executor, denylist, IndexedDB, UI.
- Separate entry points per browser (Chrome MV3 service worker; Firefox
  background).
- `host-go` — the Go native-messaging host and the Windows installer.
- `tests` / `fixtures` / `e2e` / `scripts` — test suites, sanitized page
  fixtures, Playwright end-to-end tests, packaging scripts.

The project is independent of the older `darya-gold-bot`, so both can be
installed side by side.

## Tech stack

- TypeScript + Manifest V3 (Chrome ≥ 116, Firefox ≥ 128), bundled with
  esbuild; DOM-free core package `@dgsc/core`.
- IndexedDB + `storage.local` for state and records.
- Go 1.23.4 host (`go-winio`, `x/sys`); PowerShell/`.cmd` installer.
- Node ≥ 20, npm workspaces, TypeScript 5.6 (strict), ESLint 9.
- Vitest 2.1 + jsdom + fake-indexeddb, Playwright, `go test`, `web-ext lint`,
  gitleaks.
- Vazirmatn font (OFL).
- Extension permissions are exactly four: `storage`, `nativeMessaging`,
  `scripting`, `notifications`. Host access is limited to the demo mazaneh
  page, with the real-market page as an optional permission. No cookies, no
  credentials, no telemetry.

## Installation (end user, Windows)

> Demo first. Complete the demo protocol below before even considering the
> real-market lock, and see the warning at the top of this file.

1. **Install the local host** with `install.cmd` from the host package. No
   administrator rights are needed (per-user HKCU install). The executable is
   unsigned, so Windows SmartScreen will warn; verify the download against
   `SHA256SUMS` first.
2. **Install the Chrome extension** via `chrome://extensions` → Developer
   mode → *Load unpacked*. It is not on the Chrome Web Store. The extension
   ID is fixed: `biimiiinclpppkfchbngoddhflnbndib`.
3. **Install the Firefox extension** as a temporary add-on via
   `about:debugging`. The Firefox package is unsigned, so a temporary add-on
   is removed every time Firefox closes and must be reloaded. A permanent
   install is only possible on Firefox Developer/Nightly/ESR with a manual
   setting, or after Mozilla signing (not done).
4. **Log in manually** to both DaryaGold accounts (Chrome = Master,
   Firefox = Slave). The extensions never see your credentials.
5. Open the **demo mazaneh** page in both browsers, with the «معاملات باز»
   (open trades) tab visible, and in Firefox the «سریع» (market) tab active.
6. Follow the **7-step in-extension guide**; it shows the real state of each
   precondition. Start copying from Chrome only.
7. Complete at least **3 full demo cycles** (open → copy → close → copy)
   before the real-market lock can even be satisfied — and treat real-market
   use as untested regardless.

The full Persian installation guide ships in the release package as
`INSTALL.fa.md`.

## Usage

1. Start copying from the Chrome dashboard once every precondition is green
   (both browsers connected through the host, same demo/real market on both
   sides, pages ready).
2. Trade normally in Chrome. Each market open is mirrored in Firefox at the
   same volume and TP/SL; closing it in Chrome closes the mirrored row in
   Firefox.
3. Watch the dashboard: connection nodes, last-copy latency, trade list with
   per-stage timing, and latency statistics (median/P95/max, JSON export).
4. If anything is uncertain — a pending order, a TP/SL edit, an ambiguous
   row — copying stops and a desktop notification explains why. Resolve the
   situation manually, then restart copying from Chrome.
5. Stop from either browser, or press `Alt+Shift+X` for an emergency stop.
   Stopping never closes open trades; manage any open positions manually.

## Development

Prerequisites: Node ≥ 20, Go 1.23.4 (for the host), Chrome ≥ 116 and
Firefox ≥ 128 for manual testing.

```bash
npm ci                          # install workspace dependencies
npm run ci                      # typecheck, lint, unit tests, build, validate
npx playwright test             # end-to-end tests (fixture mode)
cd host-go && go test ./...     # host tests
node scripts/package.mjs release  # build release packages + SHA256SUMS
```

The Windows host executable is cross-built from `host-go` (the CI `host-go`
job builds it on Ubuntu; `host-go-windows` exercises the real named pipe).

## Testing and CI

Test inventory (static count at version 0.4.2; no code was executed for the
inventory behind this README):

- 16 Vitest files, 1 Playwright E2E file, 7 Go test files.
- Recorded numbers at 0.4.0: Go 22 test functions + 1 two-process smoke test;
  Vitest 90 tests (including 13 integration scenarios); Playwright 7 FIXTURE
  tests; `web-ext lint` with zero errors/warnings.
- New tests were added in 0.4.1/0.4.2, but no updated total is recorded in the
  project documents — the current total is **unverified**.

CI has four jobs:

| Job | What it runs |
| --- | --- |
| `host-go` (Ubuntu) | gofmt, vet, tests, Windows exe build, smoke test |
| `host-go-windows` | real named pipe, two-exe smoke test, install over a running host |
| `build-test` | gitleaks, typecheck, lint, Vitest, build, validate, web-ext, Playwright |
| `package` | release packages + `SHA256SUMS` |

The current green/red state of CI on GitHub was not independently verified
for this README, so no CI badge is shown.

**Latency honesty:** the only measured copy latency is from **fixture** runs
(median ≈ 130–140 ms, including a deliberate 120 ms artificial delay). Latency
on a real Windows machine against the live site has **not** been measured, and
no real-world latency claim is made.

## Current status and honest limitations

- **Version basis.** This README describes the inventoried state of the local
  clone on branch `fix/phase-4-peer-link` at commit `85be336`, version
  **0.4.2**. Changes in 0.4.3/0.4.4 exist but were **not verified** for this
  inventory. The public `main` branch is effectively empty/stale; the real
  work lives on the fix branch.
- **Only market open/close is implemented.** Pending orders, TP/SL edits,
  order cancellation, and partial closes are detect → stop → alert only.
- **Owner-PC verification is incomplete.** 0.4.0 had a peer-link deadlock;
  0.4.1 connected but commands were rejected over «سریع» tab detection; per
  the project README, 0.4.2 had not been tested on the owner's PC. The 8-test
  demo verification protocol and installation of the newer build remain
  outstanding.
- **The real market has never been tested** and is locked (see the lock
  conditions above). Do not treat this as ready for real trading.
- **Unsigned everywhere:** the Firefox extension and the host executable are
  unsigned; the Chrome extension is not on the Web Store. SmartScreen
  warnings and Firefox temporary-add-on reloads are expected.
- **Unverified against the live site** (marked UNVERIFIED in the project
  docs): real open-trade row markup, pending-order row markup, a possible
  second confirmation dialog, whether the real site's React accepts
  programmatic value setting, Firefox MV3 background lifetime, the disabled
  table state, mobile layout, and form-volume vs. table-value equality.
- **Rows have no IDs.** A copied trade identical to a manual Firefox row in
  the same second at the same price is ambiguous, and the Slave stops rather
  than guessing.
- **Defaults and gaps:** default command expiry is 5 s. A portfolio-type match
  check and a dedicated insufficient-margin alert were **not found** in the
  inventoried files.
- **Platform permission is not proven in this repository.** Only the owner's
  declaration is recorded. See the warning at the top.

## Roadmap

Only items supported by the current state of the project:

- [ ] Complete the 8-test demo verification protocol on the owner's PC with
      the current build, in both browsers.
- [ ] Verify the 0.4.3/0.4.4 changes and bring the public `main` branch,
      repository description, topics, and screenshots up to date.
- [ ] Resolve the UNVERIFIED live-site items (row markup, confirmation
      dialog, React value acceptance, Firefox background lifetime).
- [ ] Decide on the missing checks: portfolio-type match and a dedicated
      insufficient-margin alert.
- [ ] Mozilla signing for the Firefox extension and code signing for the host
      executable (both currently unsigned).
- [ ] Pending orders, TP/SL edit sync, and partial close remain
      detect-and-stop until a design for them is verified on demo; they are
      **not** promised features.

Real-market use is not a roadmap milestone that can be scheduled here: it
depends on written platform permission and completed demo verification.

## Contributing and support

This is a personal project with a strict fail-closed safety model. Bug reports
and questions are welcome via GitHub issues; please include the extension and
host versions, the dashboard state, and host diagnostics (`diag.cmd` output)
— never account credentials, cookies, or balances. Changes that weaken the
denylist, the pre-execution gate, idempotency, or the real-market lock will
not be accepted.

## License

There is **no LICENSE file**. The `package.json` files declare
`"license": "UNLICENSED"` and `"private": true`: this is private,
all-rights-reserved software, and no reuse or redistribution is granted.

Third-party components keep their own licenses: Vazirmatn font (OFL),
`go-winio` (MIT), `x/sys` and Go itself (BSD-3-Clause).
