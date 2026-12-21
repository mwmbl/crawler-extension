# Chrome / Manifest V3 Port Plan — crawler-extension

Date: 2026-12-17

## Status

- [x] **Phase 1 — Manifest split + build wiring** (done 2026-12-17): manifest
      source now lives in `manifest/base.json` + `manifest/firefox.json` /
      `manifest/chromium.json` overlays, merged at build time by
      `scripts/generate-manifest.js`. `npm run build` produces both
      `dist/firefox` (MV2, behavior-preserving) and `dist/chromium` (MV3 manifest
      shape: `service_worker`, `action`, `host_permissions`). Chromium build is
      manifest-only so far — background logic still needs Phase 2.
- [x] **Phase 2 — alarms-based scheduler rewrite** (done 2026-12-18): the
      `while` loop scheduler and nested `worker.js` are gone. `src/scheduler.js`
      now has a pure `decideNextAction(state, now)` plus an alarm-driven
      `runTick()` (one `chrome.alarms` alarm, `crawler-tick`, re-armed after
      every tick; a watchdog alarm is armed at tick start so an evicted tick
      resumes). Query generation persists progress after every query
      (`query_generation_state`) so it resumes after eviction. Popup messaging
      and event history are centralized in `src/messaging.js`. Firefox now uses a
      non-persistent event page. `background.js` and `content.js` are now each
      built as self-contained bundles (`vite.config.script.js`) since classic
      scripts can't import shared chunks (`content.js` was already broken this way).
- [x] **Phase 3 — replace `DOMParser` usage** (done 2026-12-18): first went with
      a hand-rolled string parser, then replaced it with
      [linkedom](https://github.com/WebReflection/linkedom), a DOM-free,
      spec-compliant parser that works in service workers on both browsers, for
      more accurate results in the index. `src/searxng-parser.js` uses the same
      targets as the old CSS selectors
      (`h3`/`.result-title` for title+link, `.content`/`.result-content`, else
      first `<p>`, for the extract). Verified output parity with the old
      DOMParser code (under jsdom) for both the `simple` and legacy `oscar`
      theme markup. Small deliberate differences: relative links resolve against
      the SearXNG instance URL (DOMParser resolved them against the extension's
      own URL), `.content` is preferred over earlier `<p>`s (e.g. video
      "show media" links), whitespace is collapsed, and only `img.thumbnail` is
      used as a thumbnail (previously favicons were picked up). linkedom adds
      ~320 KB to the packaged extension; `vite.config.script.js` disables Vite's
      vendor chunk so the classic-script bundles stay self-contained.
- [x] **Phase 4 — manifest/permission cleanup** (done 2026-12-18): dropped
      `management` (its only use, the dead `onEnabled` listener, went away in
      Phase 2; the scheduler now self-starts via `ensureScheduled()` instead),
      added `alarms`, and dropped `http://*/` — every host we fetch is HTTPS, and
      the SearXNG instance list is now filtered to `https://` URLs (this also fixed
      an operator-precedence bug that let non-200 instances through). `https://*/`
      stays: SearXNG instances are chosen at random from searx.space, so they
      can't be enumerated. Scoping further would mean switching to a fixed
      instance allowlist (product decision; would also help CWS review).
      **Known gap for Phase 5:** `content.js` calls `fetchSearchResults()`
      directly; in Chrome MV3, content-script fetches are subject to the page's
      CORS, so the "enhanced results" feature on mwmbl.org likely needs to
      proxy that fetch through the service worker via `src/messaging.js`.
- [x] **Revamp for non-technical users** (done 2026-12-19, issue #51): the daily
      cycle (Suggest burst, two searches, sleep until tomorrow) is replaced by a
      continuous crawl: one search per interval (default 1 minute), with at most
      one Google Suggest request when the query pool runs low, and uploads in
      small batches with backoff. SearXNG instances and engines are chosen from
      searx.space's measurements instead of forcing `engines=google`. The
      popup is now status + counters + interval + pause/resume. The mwmbl.org
      content script ("Search Google") is gone, which also removes the Phase 4
      CORS gap. Scheduler, instance-selection and crawl/upload tests use a
      fake `chrome` API.
- [ ] Phase 5 — manual smoke test in Chrome (verify the SW idles out, alarms
      still fire, and the popup reflects progress)
- [ ] Phase 6 — Chrome Web Store review prep

## Context

Chrome stable **no longer runs MV2 extensions at all** (phase-out completed mid-2025).
Firefox still supports MV2 indefinitely (no end date announced), and also supports MV3.
=> MV3 is not optional if Chrome support is wanted; the real question is scope/sequencing.

## Current architecture (as of this plan)

- `public/manifest.json`: MV2, `"background": {"persistent": true}`, `browser_action`,
  broad permissions `https://*/`, `http://*/`, plus `management`.
- `src/background.js`: persistent background page, spawns a **nested classic
  `Worker('worker.js')`**.
- `src/worker.js` -> `src/scheduler.js`: infinite `while (this.isRunning)` loop,
  sleeping via `setTimeout` up to 5 minutes at a time (new-day check, next-search check).
  This assumes the background context never dies — true in MV2 persistent background,
  false in MV3 service workers (evicted after ~30s idle; in-memory loops/timers die
  with them).
- `src/search.js`: uses `new DOMParser()` to scrape SearXNG result HTML. Service
  workers have **no DOM at all** (no `document`, no `DOMParser`).
- `src/storage.js`, `src/popup/popup.js`: chrome.storage-based already, no MV3 blockers.
- Note: `upstream/manifest-v3` is an **abandoned, stale branch** from before the
  SearXNG-based daily-scheduler rewrite (built on old `robots.js`/`justext.js`
  crawler code that no longer exists on `main`). Not reusable/rebasable. Also,
  it made the *same* mistake we must avoid: it used `setInterval` directly inside
  the service worker, which doesn't survive SW eviction either. Keep only as a
  cautionary reference, not as code to port forward.

## Blockers & fixes

| Issue | Why it breaks in MV3 | Fix |
|---|---|---|
| `"persistent": true` background | Disallowed in MV3 | Non-persistent service worker |
| Infinite loop + `setTimeout` scheduling | SW evicted after ~30s idle, timers don't survive | `chrome.alarms` (survives SW eviction) + stateless "on alarm: load state from storage -> decide one action -> do it -> persist -> done" tick function |
| Nested `Worker('worker.js')` from background | Fragile once background *is* the SW; Chrome recommends doing work directly in the SW | Fold worker logic into the service worker directly (also simplifies code, removes a file) |
| `new DOMParser()` in `search.js` | No DOM in service workers | Either `chrome.offscreen` (Chrome 109+, needs Firefox feature-detect branch since Firefox has no `chrome.offscreen`) OR switch to regex/string-based SearXNG result extraction (simpler, no per-browser branch, slightly more fragile to markup changes) — **recommended: regex, for DRYness** |
| `browser_action` | MV3 key is `action` | Rename |
| `https://*/`, `http://*/` under `permissions` | MV3 wants these under `host_permissions`; broad host permissions get extra CWS review scrutiny | Move to `host_permissions`; consider scoping to actual domains used (mwmbl.org, searx.space, backend endpoint) instead of all-URLs |
| `chrome.management` + `onEnabled` | Sensitive permission; code already has a `// TODO: this isn't being fired` next to it (looks dead) | Drop if nothing truly depends on it; `onInstalled`/`onStartup` + alarms cover the real need |

## Recommended target architecture (DRY, single codebase for both browsers)

1. One `src/` tree, two generated manifests: `manifest/base.json` + `manifest/chromium.json`
   / `manifest/firefox.json` overlays merged at build time via the existing vite build
   scripts (`scripts/utils.js`). **Done in Phase 1.**
2. Kill the custom while-loop scheduler; replace with `chrome.alarms`. Centralize
   "what should happen now" in one pure, testable function:
   `decideNextAction(state) -> action`, driven by `chrome.alarms.onAlarm`.
   This is the single biggest real engineering task, and incidentally fixes
   existing issue-tracker complaints (can't pause/stop, overly-frequent polling)
   since alarm+storage-driven state is inherently pause/resume-safe.
3. Fold `worker.js` into the service worker (net removal of a file/layer).
4. Pick ONE HTML-parsing strategy for SearXNG results, same on both browsers
   (lean toward regex extraction over `chrome.offscreen` for simplicity/DRYness,
   unless result-quality regression risk from dropping CSS-selector/DOMParser
   parsing is a concern).
5. Centralize service-worker <-> popup messaging in one small module instead of
   ad hoc `chrome.runtime.sendMessage` calls scattered across
   `scheduler.js`/`worker.js`/`popup.js`.

## Effort estimate

| Phase | Work | Size |
|---|---|---|
| 1 | Manifest split (base/chromium/firefox) + build wiring | S (~0.5 day) — **done** |
| 2 | Rewrite scheduler around `chrome.alarms` + idempotent state machine (replaces `scheduler.js`, `worker.js`, large parts of `data-manager.js`) | **L (~3-5 days)** — the real cost |
| 3 | Replace `DOMParser` usage (regex or `chrome.offscreen`) | M (~1 day) |
| 4 | Manifest cleanup: `action`, `host_permissions`, drop/justify `management` | S (~0.5 day) |
| 5 | Unit tests for new scheduler (pure functions, fake storage/timers) + manual smoke test in `chrome://extensions` (verify SW idles out and alarms still fire; popup still reflects history) | M (~1-2 days) |
| 6 | Chrome Web Store listing/review prep (privacy disclosures, permission justifications — background scraping + broad host perms get real scrutiny) | S-M engineering, but can add days/weeks of review-queue time |

**Total engineering: ~1-1.5 weeks for one developer**, plus CWS review-queue time
outside our control.

## Verdict

- Not really optional for Chrome reach (MV2 doesn't run in stable Chrome anymore).
- This rewrite isn't "extra work only for Chrome" — it fixes real bugs already
  flagged in the issue tracker (pause/resume, 5-min polling) and future-proofs
  against Firefox eventually tightening MV2 support too.
- Risk: the crawl/search cycle is flaky *today* on Firefox MV2. Worth doing
  "port + fix" together rather than porting flakiness forward as-is.
