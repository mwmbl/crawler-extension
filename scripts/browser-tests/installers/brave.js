// Brave: the official stable .deb from Brave's own apt repository, unpacked
// without root. The repo's Packages index lists every stable release, so the
// latest version is resolved at install time (no GitHub API rate limits).
const fs = require('fs');
const path = require('path');
const { download, fetchText, extractDeb, executableOrNull } = require('./util');

const REPO = 'https://brave-browser-apt-release.s3.brave.com';


async function executablePath(dir) {
  return executableOrNull(path.join(dir, 'opt/brave.com/brave/brave'));
}

async function latestDebPath() {
  const index = await fetchText(`${REPO}/dists/stable/main/binary-amd64/Packages`);
  const compare = (a, b) => a.version.localeCompare(b.version, undefined, { numeric: true });
  const packages = index.split('\n\n')
    .map(block => ({
      name: /^Package: (.+)$/m.exec(block)?.[1],
      version: /^Version: (.+)$/m.exec(block)?.[1],
      filename: /^Filename: (.+)$/m.exec(block)?.[1],
    }))
    .filter(p => p.name === 'brave-browser' && p.version && p.filename)
    .sort(compare);
  if (!packages.length) throw new Error('No brave-browser package found in Brave apt index');
  return packages[packages.length - 1].filename;
}

async function install(dir) {
  const filename = await latestDebPath();
  const debPath = path.join(dir, '..', `${path.basename(dir)}-download`, path.basename(filename));
  await download(`${REPO}/${filename}`, debPath);
  try {
    extractDeb(debPath, dir);
  } finally {
    fs.rmSync(path.dirname(debPath), { recursive: true, force: true });
  }
  const exe = await executablePath(dir);
  if (!exe) throw new Error(`Brave executable not found in ${dir} after install`);
  return exe;
}

module.exports = { executablePath, install };
