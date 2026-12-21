// Yandex Browser: official stable .deb from Yandex's apt repository, unpacked
// without root. The latest version is resolved from the repository's Packages index.
const path = require('path');
const zlib = require('zlib');
const { download, extractDeb, executableOrNull } = require('./util');

const REPO = 'https://repo.yandex.ru/yandex-browser/deb/';

function executablePath(dir) {
  return executableOrNull(path.join(dir, 'opt/yandex/browser/yandex-browser'));
}

async function latestDebUrl() {
  const response = await fetch(`${REPO}dists/stable/main/binary-amd64/Packages.gz`);
  if (!response.ok) throw new Error(`Fetching Yandex Packages index failed: HTTP ${response.status}`);
  const index = zlib.gunzipSync(Buffer.from(await response.arrayBuffer())).toString('utf8');
  const stanza = index.split(/\n\n+/).find(s => /^Package: yandex-browser-stable$/m.test(s));
  const filename = stanza && /^Filename: (.+)$/m.exec(stanza)?.[1];
  if (!filename) throw new Error('yandex-browser-stable not found in the Yandex Packages index');
  return REPO + filename;
}

async function install(dir) {
  const debPath = path.join(dir, 'yandex-browser-stable.deb');
  await download(await latestDebUrl(), debPath);
  extractDeb(debPath, dir);
  require('fs').rmSync(debPath, { force: true });
  const exe = executablePath(dir);
  if (!exe) throw new Error('yandex-browser executable not found after extraction');
  return exe;
}

module.exports = { executablePath, install };
