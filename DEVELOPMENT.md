# Development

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
