# Development

How to build
------------

Clone the repo, and then from the root directory:

```
npm install
npm run build
```

This makes a production build of both browser flavors and packages them:

- `dist/firefox` (Manifest V2) and `dist/chromium` (Manifest V3 — work in progress, see
  [MV3_MIGRATION_PLAN.md](./MV3_MIGRATION_PLAN.md)): unpacked builds to load locally for testing.
- `release/`: the files to upload to the stores. `mwmbl-crawler-firefox-<version>.zip` goes to
  addons.mozilla.org, along with `mwmbl-crawler-source-<version>.zip` (the source code AMO's
  reviewers ask for; it's made from the last commit, so uncommitted changes aren't in it).
  `mwmbl-crawler-chromium-<version>.zip` goes to the Chrome Web Store and other Chromium stores.

To build just one flavor without packaging, use `npm run build:firefox` or
`npm run build:chromium` (these are development builds, with inline source maps).
`npm run package` re-zips whatever is in `dist/`.

Both manifests are generated from shared fragments in [manifest/](./manifest)
(`base.json` plus a `firefox.json` or `chromium.json` overlay) so the two browser
builds stay in sync instead of drifting apart.

Loading the extension
----------------------

- Browse `about:debugging`
- Select "This Firefox" from the left menu
- Click "Load Temporary Add-on"
- Browse to the `dist/firefox` directory and double-click on `manifest.json`

To see the logs, click on the Inspect button, and the usual developer tools window pops
up. You can click on Console to see console logs, Storage > Extension Storage to see
what's in local storage, etc.

Testing
-------

Run the unit/integration test suite with:

```
npm test
```

### Testing on Firefox for Android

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

Browser compatibility tests
---------------------------

`npm run test:browsers` installs the extension in every supported browser it can find and
checks, end to end, that it works there. For each browser, it checks that the extension:
installs, searches by itself, uploads the results, shows them in the popup, and wakes up
from an alarm for the next search after its background context has been unloaded. It takes
about 3 minutes a browser.

It uses a test build (`npm run build:test`, in `dist/<target>-test`) that talks only to a
local mock of the search servers, Google Suggest and the Mwmbl API
(`scripts/browser-tests/mock-server.js`), and each browser runs behind a dead proxy, so
nothing reaches real servers.

```
npm run browsers:install               # install every browser via its official apt repo (needs sudo)
npm run browsers:install -- brave      # or just some
npm run test:browsers                  # test every browser found
npm run test:browsers -- --jobs=4      # four at a time
npm run test:browsers -- firefox edge  # just these
node scripts/browser-tests/run.js --list   # which browsers were found, and where
```

Browsers are found through an environment variable (e.g. `BRAVE_BIN=/path/to/brave`) or
on `PATH`. `browsers:install` adds each browser's official apt repository (signing key plus
a `deb` line, as listed in `scripts/browser-tests/browsers.js`) and installs it with
`apt-get`, so it ends up on `PATH`, along with the browser's own dependencies and any
`extraPackages` it lists for runtime dependencies the browser's own package doesn't declare
(e.g. Opera needs `gsettings-desktop-schemas` to not crash at startup, but doesn't depend on
it). Firefox has no apt repo to add and is used from the system. Results are written to
`test-results/browsers.md` and `test-results/browsers.json`.

The [Browser compatibility workflow](.github/workflows/browser-tests.yml) runs the same tests,
one job per browser, on pull requests, on pushes to `main` and every Monday, and writes the
table to the run's summary.

Releases
--------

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

Configuration
-------------

Request budget, batching, and back-off limits are in [`src/config.js`](./src/config.js).
