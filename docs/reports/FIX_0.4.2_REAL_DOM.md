# 0.4.2 — fixes against the REAL demo DOM

## What happened on the owner's PC (0.4.1)
Pipe link «برقرار». Chrome master detected a demo buy (qty 1) and sent it. Firefox slave answered
`FAILED_NOT_SENT` «زبانهٔ انتخاب‌شدهٔ «ثبت سفارش» مشخص نیست» (`extensions/shared/order-form.ts`) and halted.
Nothing was clicked: the safety path worked as designed.

## Evidence
The owner saved the live demo page from Firefox (Ctrl+S, HTML only; React state is a static snapshot). That
file may contain personal data and is **not** in the repo. A sanitized copy was generated from it by
`scripts/sanitize-real-demo.mjs`: the trading grid only, tags and the attributes selectors use kept verbatim,
every number replaced by 0/۰, no header/account menu, no scripts/styles/iframes/svg contents/links/ids:
`fixtures/real-demo-2026-12-24/demo-mazaneh.observed-sanitized.html` — label **OBSERVED-SANITIZED**.

## What the real DOM showed
| Part | Real markup | 0.4.1 assumption | 0.4.2 |
|---|---|---|---|
| «سریع»/«اوردر» tabs | `h3` «ثبت سفارش» → sibling `div.flex.bg-gray-100.rounded-xl.p-1` with two `<button tabindex="0">`; **no** aria-selected / role / data-state. Selected: `bg-white … text-indigo-700 … shadow-md` (+ `dark:bg-gradient-to-r`); unselected: `text-gray-600 … hover:text-gray-900 … hover:bg-gray-200/50` | aria / data-state / `active` class | ARIA first if present; else whole-token class marks compared between the two siblings: exactly one SELECTED and the other UNSELECTED, siblings of one parent, each text unique in the card; for «سریع» no «قیمت» label and exactly 3 inputs in the card. Anything else ⇒ refuse (no click) |
| generic `active` class check | `active:scale-95` on many buttons | regex `\bactive\b` matched it | whole class tokens only |
| «حجم» | `<label>` (svg + text) + `div.relative` with `input[type=number][min=0][max=1000000][step=1]` + two icon `<button type="button">` (−/+) | label → nearest single input | matches; −/+ never clicked (no text, not the buy/sell target) |
| «حد ضرر» / «حد سود» | same label + `input[type=number]`; order in DOM: حد ضرر then حد سود | by label | matches |
| «خرید» / «فروش» | `<button tabindex="0">` svg + text, no `type`, **no `<form>`** on the page | unique button by text | matches; not on the denylist |
| «سفارش‌های من» | three real `<table class="w-full">` with `thead`/`tbody`; inactive panes wrapped in Tailwind `div.hidden` (class, not attribute); empty table = one `tr` with one `td` holding the empty-state text | `<table>` was ASSUMED | OBSERVED; headers exactly as modelled; all three read as empty and readable |
| tab buttons «اوردرها»/«معاملات باز»/«تاریخچه» | `<button>` with two spans (`hidden sm:inline` long label, `sm:hidden` short label) | not clicked by the extension | unchanged (never clicked) |
| portfolio «بستن», «افزایش/کاهش پرتفو», «یک/نیم واحدی» | present (some disabled) | denylist | denied — asserted on the real markup |
| digits | order book quantities Persian (۶, ۱۵…), prices Latin (53171) | parseFaNumber handles both | unchanged |

## Fixes in 0.4.2
1. Tab selection from the real styling (above). `fixtures/real-demo-2026-12-24` + DOM tests + FIXTURE E2E; with
   the 0.4.1 selector the E2E reproduces the owner's refusal, with 0.4.2 it confirms.
2. Firefox options page `NO_ANSWER`: the background ignored every UI message whose sender had `sender.tab`
   (meant to exclude content scripts), but `options_ui.open_in_tab` makes the dashboard a tab, so it never got
   an answer; the popup (no tab) did. Now accepted by sender URL on the extension's own origin; content
   scripts (sender URL = DaryaGold page) are still refused. The same check applied to the Chrome dashboard.
3. `install.ps1`: running `dgsc-host.exe` (same installed path only) is announced, stopped, waited for; copy is
   retried 5× with backoff; if still locked, a clear message and exit 1. CI-Windows step re-runs the installer
   while a host process is running.
4. Version check: hb/status carry `extVersion`; dashboard (home, accounts) and popup show a warning when the
   two extensions differ, or when the peer sends no version (0.4.1 or older). Warning only; Start is not blocked.

## UNKNOWN (the static snapshot cannot prove it)
- Open-trade ROW markup (badges in «نوع», Persian digits in cells, the padlock button in «بستن معامله», the
  pencil in «ویرایش»): the saved page had no open trade. The E2E row is SYNTHETIC.
- Pending-order row and «لغو سفارش» button; history row and «اشتراک گذاری» (not in demo history header).
- Whether a confirmation dialog appears after «خرید»/«فروش» (none in the DOM; if one appears, the executor sees
  no new row ⇒ UNKNOWN ⇒ halt; it never clicks a dialog).
- Whether the site's React state accepts the native-setter + input/change write (values are read back; only a
  new row confirms).
- How «اوردر» looks when selected (assumed: the classes swap); whether a «قیمت» input then appears.
- Whether an inactive (`div.hidden`) table pane stays live. Keep «معاملات باز» selected on both browsers.
- Mobile layout (< sm/lg breakpoints); dark mode uses the same base classes (dark: variants are static).

## Not tested
Owner's PC, real Chrome/Firefox on the live site. CI covers jsdom (vitest), Chromium Playwright E2E on the
simulated site, and CI-Windows host + installer steps.
