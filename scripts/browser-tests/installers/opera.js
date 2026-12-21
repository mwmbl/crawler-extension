// Opera stable: official .deb from Opera's own servers, unpacked without root.
const fs = require('fs');
const path = require('path');
const { download, fetchText, extractDeb, executableOrNull } = require('./util');

const BASE = 'https://get.geo.opera.com/pub/opera/desktop/';

const candidates = (dir) => [
  path.join(dir, 'usr/lib/x86_64-linux-gnu/opera-stable/opera'),
  path.join(dir, 'usr/lib/x86_64-linux-gnu/opera/opera'),
  path.join(dir, 'usr/lib/opera/opera'),
];

async function executablePath(dir) {
  for (const file of candidates(dir)) {
    if (executableOrNull(file)) return file;
  }
  return null;
}

async function install(dir) {
  const versions = [...(await fetchText(BASE)).matchAll(/href="(\d+(?:\.\d+)+)\/"/g)].map(m => m[1])
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  // Newest first; use the newest that actually has a Linux .deb.
  for (const version of versions.reverse()) {
    const url = `${BASE}${version}/linux/opera-stable_${version}_amd64.deb`;
    const deb = path.join(dir, 'opera.deb');
    try {
      await download(url, deb);
    } catch (e) {
      continue;
    }
    extractDeb(deb, dir);
    fs.rmSync(deb, { force: true });
    const exe = await executablePath(dir);
    if (!exe) throw new Error('Opera unpacked but its executable was not found');
    return exe;
  }
  throw new Error('No Opera Linux .deb found');
}


module.exports = { executablePath, install };
