# 0.4.1 — Windows host↔host link fix («مرورگر دیگر: وصل نیست»)

## Owner's observation (0.4.0, owner's Windows PC, 2026-12-24)
Both hosts «وصل», same pairing code `9efa-9a47`, page read OK in both browsers, but both showed
«مرورگر دیگر: وصل نیست» and the other account «دیده نمی‌شود».

## Root cause (proven on CI-Windows, not on the owner's PC)
`go-winio` creates named pipes with `InputBufferSize = OutputBufferSize = 0` unless told otherwise. With a
zero buffer quota, a write on a Windows named pipe stays pending until the other end reads it.
The 0.4.0 handshake wrote `hello` on **both** ends before reading → both writes waited for a read that
never came → 3 s handshake timeout → connection closed → retry → same deadlock, forever. The linux tests
used unix sockets (kernel buffers), so they could not see it.

Evidence:
- CI run 51609219698 (head 1a62640, 0.4.0 bridge code + new Windows job): `host-go-windows` failed —
  every test that needs a link (`TestHelloReportsRolePairingAndPeer`, `TestForwardBothWays`,
  `TestPeerDownAndRecover`, `TestSimultaneousStartLinks`, …) "hosts did not link" over real `\\.\pipe\` pipes,
  while the tests that need no link passed.
- Linux regression test `TestHandshakeOverUnbufferedPipe` (synchronous `net.Pipe`, same blocking
  semantics): fails on the 0.4.0 handshake (`write pipe: i/o timeout`), passes on 0.4.1.
- After the fix, CI-Windows: all bridge tests pass over real named pipes, and two `dgsc-host.exe` processes
  started with Chrome-style and Firefox-style arguments link, relay a signed command one way and refuse
  the other way — both with an explicit pipe name and in the installed layout (pairing.key beside the exe,
  default SID-based pipe name, file logs checked).

CI-Windows runs on a GitHub `windows-latest` VM (elevated, High integrity, not launched by a browser).
It is not the owner's PC: Chrome/Firefox launching the host there is still to be confirmed by the owner.

## Fixes
| Area | Change |
|---|---|
| pipe (Windows) | 64 KiB in/out buffer quota; pipe name from the account SID (`\\.\pipe\dgsc-copier-S-1-5-…`) instead of the os/user name; errors carry the Windows code (`[ERROR_ACCESS_DENIED=5]`) |
| bridge | handshake writes and reads concurrently (deadlock-free on any pipe); link state/last error kept and pushed as `{type:"link"}`; new `status` query; reasons `SAME_ROLE`, `PAIRING_MISMATCH` (both fingerprints) |
| host | log `%LOCALAPPDATA%\DaryaGoldCopier\logs\host-<role>.log` (rotated at 512 KiB; key fingerprint only, no message bodies); `--diag`; `diag.cmd` |
| extensions | transport re-queries the host every 5 s (missed push can't leave a stale state); accounts page shows the pipe link + last host error; popup one-line link summary |
| options page | background requests time-boxed (4 s) and retried with backoff, error text and try count shown; background start retries after a failure instead of staying rejected |

## Reviewed and not a cause (with what still stands)
- Role detection: Chrome passes `chrome-extension://<id>/` (+ `--parent-window`) ⇒ MASTER; Firefox passes
  the manifest path + add-on id ⇒ SLAVE; covered by `TestRoleFromArgs`. Roles differ.
- Same key: both UIs showed `9efa-9a47`; both registrations point to the one installed exe and the key beside it.
- Dial access: go-winio dials with GENERIC_READ|GENERIC_WRITE, byte mode on both ends; DACL `D:P(A;;GA;;;<SID>)` grants the same user full access.
- First instance: go-winio uses FILE_CREATE for the first instance (second Listen fails ⇒ dial).
- Clock window: both hosts on one machine; ±30 s.
- Peer-state delivery: the extension did listen for `peer` pushes, and hello/ping carried the state; the new
  status poll removes any dependency on a single push.
- Not excluded, now logged per process: different integrity levels (e.g. one browser run as administrator)
  or a job object — the log line `integrity=… inJob=… parent=…` shows it.
