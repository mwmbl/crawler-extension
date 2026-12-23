# Mwmbl crawler extension

A Firefox (and in-progress Chromium) browser extension for the [Mwmbl](https://mwmbl.org)
non-profit search engine: a distributed crawler that runs in volunteers' browsers.

It collects search engine ranking pages (SERPs) and sends their rankings to Mwmbl to
improve its ranking algorithm. Crawling the web is expensive, so instead of paying for
it centrally, many volunteers each contribute a small amount of CPU and bandwidth.

![extension screenshot showing pages crawled today, all time, and recent search terms and their statuses](screenshot.png)

What it does
------------

**The extension respects your privacy.** It doesn't scan your browser history, read your
searches, or access the pages you visit.

Once a minute (configurable), it picks a popular query, searches for it via a public
[SearXNG](https://docs.searxng.org/) instance, and sends the ranked results to Mwmbl in
small batches. It works in the background whenever your browser is open, needs no account
or API key, and resumes where it left off after the browser closes.

Click the extension icon to see what it's doing: results found today/all time, the next
search time, recent activity, and controls to change the interval or pause/resume.

Installation
------------

Currently only Firefox is supported for end users, on desktop and on Android (Firefox 142+).
Install from [Mozilla add-ons](https://addons.mozilla.org/en-GB/firefox/addon/mwmbl-web-crawler/).

On Android, crawling mostly happens while Firefox is open, because Android suspends
background apps. Progress is saved, so the crawler continues where it left off.
Chrome for Android doesn't support extensions.

There is also a Chromium/Manifest V3 build (`npm run build:chromium`, see [MV3_MIGRATION_PLAN.md](./MV3_MIGRATION_PLAN.md)) for Chrome and Chromium-based browsers. It isn't in their stores yet; the zip is attached to each [GitHub release](../../releases).

### Browser compatibility

Tested automatically on Linux on 21 December 2026 (see [Browser compatibility tests](./DEVELOPMENT.md#browser-compatibility-tests)):

| Browser | Version tested | Build | Works |
|---|---|---|---|
| Firefox | 162.0 | Firefox (MV2) | ✅ |
| Google Chrome | 159.0.8154.112 | Chromium (MV3) | ✅ |
| Microsoft Edge | 159.0.4402.72 | Chromium (MV3) | ✅ |
| Brave | 1.101.67 | Chromium (MV3) | ✅ |
| Opera | 142.0.6098.45 | Chromium (MV3) | ✅ |
| Vivaldi | 8.3.4191.64 | Chromium (MV3) | ✅ |
| Yandex Browser | 26.11.1.1112 | Chromium (MV3) | ✅ |

Not supported: Safari (it would need converting into a Safari app extension with Xcode), and
mobile browsers other than Firefox for Android (Chrome, Samsung Internet and others don't
support these extensions).

Contributing
------------

See [DEVELOPMENT.md](./DEVELOPMENT.md) for building, testing, and release details.
