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

Currently only Firefox is supported. Install from [Mozilla add-ons](https://addons.mozilla.org/en-GB/firefox/addon/mwmbl-web-crawler/).



How to build
------------

Clone the repo, and then from the root directory:

```
npm install
npm run build
```

The extension will be created in the `dist` folder. Then install by switching to Firefox:

- Browse `about:debugging`
- Select "This Firefox" from the left menu 
- Click "Load Temporary Add-on"
- Browse to the `dist` directory and double-click on `manifest.json`

To see the logs, click on the Inspect button, and the usual developer tools window pops up. You can click on Console to see console logs, Storage > Extension Storage to see what's in local storage, etc.
