# 0.4.3 — Firefox background keep-alive (native port)

**Source (verified 2026-12-28):** Mozilla bug 1770696 «MV3 non-persistent background pages vs native messaging host» — RESOLVED FIXED, Firefox 104. An open `runtime.connectNative` port resets the event page's idle timer, so the Firefox slave background is **not suspended while the port to dgsc-host is open**. Our minimum is Firefox 128, so this always applies.

**Gap closed in 0.4.3:** when the host disconnects, the reconnect `setTimeout` lives in the background page; if the page is suspended before it fires, nothing reopens the port.
- New `alarms` permission (Chrome + Firefox).
- Alarm `dgsc-keepalive` every 30 s wakes the background and calls `transport.start()` (no-op while a port is open).
- `runtime.onStartup` also calls `transport.start()`.

**Labels:** the Mozilla behaviour = documented upstream fix; our watchdog = CI only (typecheck/lint/unit/build/validate). **UNTESTED on owner PC**: real Firefox suspension over a long idle period — check the host log `host-slave.log` for reconnects after an idle hour.
