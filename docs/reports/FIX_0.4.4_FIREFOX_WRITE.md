# 0.4.4 — Firefox slave: write the order form through the page realm

**Owner PC, 2026-12-28 (0.4.3):** Firefox found «سریع», the DOM showed «حجم» 1 / «حد سود» / «حد ضرر», «خرید» was clicked, but **no trade opened** (owner confirmed) → halt UNKNOWN after 8000 ms.

**Likely cause (not proven):** the page is Next.js/React (observed `_next` in the saved demo page). In a Firefox content script, elements are Xray wrappers; the 0.4.3 write changed the DOM value but very likely not React's state, so the click submitted an empty form.

**Change:** `writeInput` now uses `wrappedJSObject` (page realm) for the native `value` setter, dispatches `input`/`change` via `createEvent` (no object crosses realms), focus/blur around the edit. Chrome is unchanged in behaviour (no Xrays).

**Diagnostics:** during the 8000 ms confirm wait, any react-toastify / `role=alert` text (Toastify observed in the saved page) is captured and shown in the UNKNOWN message.

**Labels:** CI unit/build/validate only. **UNTESTED on owner PC.**
