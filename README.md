# An open source web crawler for the Mwmbl non-profit search engine - Firefox extension

This is part of the [Mwmbl](https://mwmbl.org) non-profit search engine project: a distributed crawler where the clients run in volunteer's browsers. This repo is for the Firefox extension, see also the [server](https://github.com/mwmbl/mwmbl), which is implemented in Python.

Why?
----

Our goal is to eventually build a search engine that can compete with commercial ones. Since we don't have the same amount of funds, we have to build things differently from commercial search engines. In particular, crawling the web is costly. That's why we are asking you to help us. If many people contribute a small amount of CPU and bandwidth, we can compete at a very low cost.

Screenshot
----------

![mwmbl-crawler-extension](https://user-images.githubusercontent.com/1283077/173198684-99886fa6-ed70-4df6-aa93-a09c58786b84.png)


What it does
------------

**The extension respects your privacy.** It doesn't scan your browser history, read your searches, or access the pages you visit. Nothing about your browsing activity is monitored. Instead, it separately crawls a website every few minutes.

The pages crawled are determined by a central server at `mwmbl.org`. They are mostly restricted to a [curated set of ~8000 domains](https://github.com/mwmbl/mwmbl/blob/main/mwmbl/hn_top_domains_filtered.py) (currently determined by analysing Hacker News votes) and pages linked from those domains.

The URLs to crawl are returned in batches from the Mwmbl server. The browser extension then crawls each URL, one at a time, in order to minimize bandwidth and CPU used.

For each URL, if downloading is allowed by `robots.txt`, the extension downloads the URL and attempts to extract the title and the beginning of the body text. The results are batched up together, and the completed batch is then sent to the central server.

What do the emojis mean?
------------------------

When you click the Mwmbl extension icon, you can get a view into what's happening with the crawler process. Emojis are used as a shorthand for various situations:

 - 🤖 means the URL was blocked by `robots.txt`
 - ⏰ means the page timed out (we allow 3s for the page to load)
 - 😵 means we got a 404 (with a plan to extend this to 4xx)
 - ❌ means some other kind of error
 - ✅ means we got a 2xx result.


Installation
------------

Currently only Firefox is supported for end users, on desktop and on Android (Firefox 142+). Install from [Mozilla add-ons](https://addons.mozilla.org/en-GB/firefox/addon/mwmbl-web-crawler/).

On Android, crawling mostly happens while Firefox is open, because Android suspends
background apps. Progress is saved, so the crawler continues where it left off.
Chrome for Android doesn't support extensions.

A Chromium/Manifest V3 build (for Chrome, Edge, Brave, and other Chromium-based browsers) is in progress (see [MV3_MIGRATION_PLAN.md](./MV3_MIGRATION_PLAN.md)); it builds (`npm run build:chromium`) and the background logic now runs in an MV3 service worker, but it hasn't been smoke-tested in Chrome yet, so it isn't yet ready for day-to-day use.



How to build
------------

Clone the repo, and then from the root directory:

```
npm install
npm run build
```

This builds both browser flavors: `dist/firefox` (Manifest V2) and `dist/chromium`
(Manifest V3 — work in progress, see [MV3_MIGRATION_PLAN.md](./MV3_MIGRATION_PLAN.md)).
To build just one, use `npm run build:firefox` or `npm run build:chromium`.

Releases are automated: every merge to `main` runs the tests, builds both flavors,
and publishes a GitHub Release (`vMAJOR.MINOR.PATCH`) with zipped Firefox and Chromium
builds attached (see [.github/workflows/release.yml](./.github/workflows/release.yml)).
The patch number auto-increments; to bump the major or minor version, change
`version` in [manifest/base.json](./manifest/base.json) (e.g. `0.9` → `0.10`).

The same workflow lints the Firefox build with `web-ext lint` and submits it to
addons.mozilla.org (listed channel, desktop + Android) along with a source-code zip
for the AMO reviewers. Submission needs the `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`
repository secrets (create them under AMO > Tools > Manage API Keys); without them,
the step is skipped.

Both manifests are generated from shared fragments in [manifest/](./manifest)
(`base.json` plus a `firefox.json` or `chromium.json` overlay) so the two browser
builds stay in sync instead of drifting apart. Install by switching to Firefox:

- Browse `about:debugging`
- Select "This Firefox" from the left menu 
- Click "Load Temporary Add-on"
- Browse to the `dist/firefox` directory and double-click on `manifest.json`

To see the logs, click on the Inspect button, and the usual developer tools window pops up. You can click on Console to see console logs, Storage > Extension Storage to see what's in local storage, etc.

To test on Firefox for Android:

1. Enable USB debugging in the phone's Android developer options.
2. In Firefox on the phone, open ⋮ → Settings, scroll to the **Advanced** section near the
   bottom, and turn on **Remote debugging via USB**. Do this in the same Firefox edition
   you pass to `--firefox-apk`. Leave at least one tab open.
3. Run (`adb devices` lists device IDs):

```
npm run build:firefox
npx web-ext run -t firefox-android --adb-device <device-id> --firefox-apk org.mozilla.firefox -s dist/firefox
```

Use `org.mozilla.firefox` for release Firefox, `org.mozilla.firefox_beta` for Beta, or
`org.mozilla.fenix` for Nightly. If `web-ext` keeps waiting for remote debugging,
`adb shell cat /proc/net/unix | grep firefox-debugger-socket` should print a line while
Firefox is open; if it doesn't, the setting isn't on in that Firefox edition.

To see the extension's logs, use desktop Firefox: open `about:debugging` → Setup → Enable USB
Devices, connect to the phone in the sidebar (accept the prompt on the phone), then click
**Inspect** next to the extension under Extensions. `adb logcat -s GeckoConsole` also
shows console output.
