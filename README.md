# An open source web crawler for the Mwmbl non-profit search engine - Firefox extension

This is part of the [Mwmbl](https://mwmbl.org) non-profit search engine project: a distributed crawler where the clients run in volunteer's browsers.

This repo is for the Firefox extension, which is complementary to the crawler; it collects SERPs (search engine ranking pages) and uses their rankings to improve Mwmbl's ranking algorithms.

Why?
----

Our goal is to eventually build a search engine that can compete with commercial ones. Since we don't have the same amount of funds, we have to build things differently from commercial search engines. In particular, crawling the web is costly. That's why we are asking you to help us. If many people contribute a small amount of CPU and bandwidth, we can compete at a very low cost.

Screenshot
----------

![extension screenshot showing pages crawled today, all time, and recent search terms and their statuses](screenshot.png)


What it does
------------

**The extension respects your privacy.** It doesn't scan your browser history, read your searches, or access the pages you visit. Nothing about your browsing activity is monitored.

Instead, once a minute (you can make it less often), it searches for one popular query and sends the ranked results to Mwmbl. Mwmbl uses these rankings as a gold standard to measure and improve its own ranking (see [`mwmbl/rankeval`](https://github.com/mwmbl/mwmbl/tree/main/mwmbl/rankeval)).

- **Queries** come from Google's autocomplete suggestions, a few at a time: at most one suggestion request per search, and only when the extension is running low on queries.
- **Searches** go through public [SearXNG](https://docs.searxng.org/) instances. The extension uses [searx.space](https://searx.space)'s measurements to pick instances that are working, and asks each for one engine (such as Bing or DuckDuckGo) that searx.space saw working there. An instance that fails is left alone for a while. Many instances put an anti-bot check (such as Anubis or go-away) in front of searches; the extension doesn't try to get past these, it skips that instance for a day and tries another.
- **Results** are sent to Mwmbl in small batches (every 10 searches, or every 30 minutes), so short browser sessions still count. If sending fails, they're kept and sent later.

It works in the background whenever your browser is open, and picks up where it left off after the browser is closed. You don't need an account or an API key. On a connection where the browser asks to save data, searches are at least 10 minutes apart.

**Bandwidth guard:** all requests (searches, suggestions, the server list) share a budget of 4 per minute. Because many search servers answer with an anti-bot check, a crawl that finds nothing used to cost several wasted requests every minute; now the budget stops a crawl once it's used up (the query is kept for later), and after each crawl that finds nothing the wait doubles, up to 30 minutes, until a search works again. Results uploads are small and still go out when due. The limits are in [`src/config.js`](./src/config.js).

The popup
---------

Click the Mwmbl icon to see what the crawler is doing: how many results it found today and has sent to Mwmbl, when the next search is, and a log of recent activity (✅ search worked, ❌ search failed, 📤 results sent). You can change how often it searches, or **Pause for 1 hour** (press again to add another hour) and **Resume**. To turn it off completely, disable the extension in your browser.


Installation
------------

Currently only Firefox is supported for end users, on desktop and on Android (Firefox 142+). Install from [Mozilla add-ons](https://addons.mozilla.org/en-GB/firefox/addon/mwmbl-web-crawler/).

On Android, crawling mostly happens while Firefox is open, because Android suspends
background apps. Progress is saved, so the crawler continues where it left off.
Chrome for Android doesn't support extensions.

A Chromium/Manifest V3 build (for Chrome, Edge, Brave, and other Chromium-based browsers) is in progress (see [MV3_MIGRATION_PLAN.md](./MV3_MIGRATION_PLAN.md)); it builds (`npm run build:chromium`) and the background logic runs in an MV3 service worker, but it hasn't been smoke-tested in Chrome yet, so it isn't yet ready for day-to-day use.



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
