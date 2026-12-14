# What is This?

Temporary file to list out current issues, hopefully with the goal of fixing them (soon).

# Issues

- Enabling the crawler calculates bigrams of five seed domains' names, and triggers a Google Suggestions search for EACH OF THOSE, collecting up to ~800 lists of things to search.  Yes, it's current. No, it's not efficient, nor effective on slow connections.
- See above: that also causes a "fan out" of queries early on and each day
- Page crawling in totality seems broken; the extension only crawls two pages, then sleeps for a day.
- Is-it-tomorrow check is too efficient, checking every five minutes. We can do better (slower).
- The extension picks from some random-seeming list of SearXNG intances, adds `&engine=google` to the query, and tries to harvest results. Searches fail many times, for many reasons; seems like many of these instances aren't even configured to use Google in the first place.

# Bigger-Picture Issues

- Seems optimized for fast internet for the most part, doesn't work well on slow internet/CPU PCs.
- Can't be paused, stopped, and restarted -- even if it's sleeping most of the time -- as users wish
- Uses Firefox manifest V2, not V3
- - Only works on Firefox. No Chrome or Chromium-based browsers.
