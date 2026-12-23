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

Contributing
------------

See [DEVELOPMENT.md](./DEVELOPMENT.md) for building, testing, and release details.
