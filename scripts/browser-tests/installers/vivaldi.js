// Vivaldi: the official stable .deb from Vivaldi's apt repository, unpacked
// without root. The latest stable version is resolved from the repo index.
const path = require('path');
const zlib = require('zlib');
const { download, extractDeb, executableOrNull } = require('./util');

const REPO = 'https://repo.vivaldi.com/archive/deb';

function executablePath(dir) {
  return executableOrNull(path.join(dir, 'opt/vivaldi/vivaldi-bin'));
}

async function latestStableDeb() {
  const response = await fetch(`${REPO}/dists/stable/main/binary-amd64/Packages.gz`);
  if (!response.ok) throw new Error(`Fetching Vivaldi package index failed: HTTP ${response.status}`);
  const index = zlib.gunzipSync(Buffer.from(await response.arrayBuffer())).toString('utf8');
  const entry = index.split(/\n\n+/).find(block => /^Package: vivaldi-stable$/m.test(block));
  const filename = entry && /^Filename: (.+)$/m.exec(entry)?.[1];
  if (!filename) throw new Error('vivaldi-stable not found in the Vivaldi package index');
  return `${REPO}/${filename}`;
}

async function install(dir) {
  const url = await latestStableDeb();
  const deb = await download(url, path.join(dir, 'vivaldi-stable.deb'));
  extractDeb(deb, dir);
  const exe = executablePath(dir);
  if (!exe) throw new Error('Vivaldi executable not found after unpacking');
  return exe;
}

module.exports = { executablePath, install };
