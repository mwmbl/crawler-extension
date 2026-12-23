// Zips the built extensions in dist/ into the files we upload to the stores:
//   release/mwmbl-crawler-firefox-<version>.zip   (addons.mozilla.org)
//   release/mwmbl-crawler-chromium-<version>.zip  (Chrome Web Store, Edge Add-ons, ...)
//   release/mwmbl-crawler-source-<version>.zip    (source code for AMO reviewers)
// Run it after building both targets; `npm run build` does both.
const fs = require('fs');
const { execFileSync } = require('child_process');

const { r } = require('./utils');

const TARGETS = ['firefox', 'chromium'];
const RELEASE_DIR = r('release');
const WEB_EXT = r('node_modules', '.bin', 'web-ext');

function readVersion(target) {
  const manifestPath = r('dist', target, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`${manifestPath} not found: build the ${target} extension first`);
  }
  return JSON.parse(fs.readFileSync(manifestPath, 'utf-8')).version;
}

const versions = TARGETS.map(readVersion);
if (new Set(versions).size !== 1) {
  throw new Error(`dist/ builds have different versions (${versions.join(', ')}): rebuild both`);
}
const version = versions[0];

fs.rmSync(RELEASE_DIR, { recursive: true, force: true });
fs.mkdirSync(RELEASE_DIR);

for (const target of TARGETS) {
  execFileSync(WEB_EXT, [
    'build',
    '--source-dir', r('dist', target),
    '--artifacts-dir', RELEASE_DIR,
    '--filename', `mwmbl-crawler-${target}-${version}.zip`,
    '--overwrite-dest',
    '--no-config-discovery',
  ], { stdio: ['ignore', 'ignore', 'inherit'] });
}

// AMO wants the source of bundled code. This is the committed tree (HEAD), so
// uncommitted changes aren't in it.
execFileSync('git', [
  'archive', '--format=zip',
  '-o', `${RELEASE_DIR}/mwmbl-crawler-source-${version}.zip`,
  'HEAD',
], { cwd: r(), stdio: 'inherit' });

console.log(`\nStore uploads (version ${version}) in release/:`);
for (const file of fs.readdirSync(RELEASE_DIR).sort()) {
  console.log(`  ${file}`);
}
console.log('Unpacked builds for local testing: dist/firefox, dist/chromium');
