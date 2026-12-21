// Microsoft Edge (stable): the official .deb from Microsoft's apt repository,
// unpacked without root. The latest version is resolved at install time from
// the repository's package index.
const path = require('path');
const { download, fetchText, extractDeb, executableOrNull } = require('./util');

const REPO = 'https://packages.microsoft.com/repos/edge/';

function executablePath(dir) {
  return executableOrNull(path.join(dir, 'opt', 'microsoft', 'msedge', 'microsoft-edge'))
    || executableOrNull(path.join(dir, 'opt', 'microsoft', 'msedge', 'msedge'));
}

/** Finds the newest microsoft-edge-stable entry in the apt Packages index. */
function latestStable(index) {
  const versionParts = v => v.split(/[.-]/).map(n => parseInt(n, 10) || 0);
  const compare = (a, b) => {
    const [x, y] = [versionParts(a), versionParts(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
    }
    return 0;
  };
  let best = null;
  for (const stanza of index.split(/\n\n+/)) {
    const field = name => stanza.match(new RegExp(`^${name}: (.+)$`, 'm'))?.[1].trim();
    if (field('Package') !== 'microsoft-edge-stable') continue;
    const entry = { version: field('Version'), filename: field('Filename') };
    if (entry.filename && (!best || compare(entry.version, best.version) > 0)) best = entry;
  }
  if (!best) throw new Error('microsoft-edge-stable not found in the Edge package index');
  return best;
}

async function install(dir) {
  const index = await fetchText(`${REPO}dists/stable/main/binary-amd64/Packages`);
  const { filename } = latestStable(index);
  const deb = await download(`${REPO}${filename}`, path.join(dir, '..', 'edge-download', 'edge.deb'));
  extractDeb(deb, dir);
  const exe = executablePath(dir);
  if (!exe) throw new Error(`Edge executable not found in ${dir} after unpacking`);
  return exe;
}

module.exports = { executablePath, install };
