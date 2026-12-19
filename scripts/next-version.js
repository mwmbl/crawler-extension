const fs = require('fs');
const { execSync } = require('child_process');

const { r } = require('./utils');

const VERSION_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

/**
 * Computes the next release version.
 *
 * The major.minor comes from manifest/base.json (bump it there by hand for
 * bigger releases); the patch number auto-increments from the highest existing
 * `vMAJOR.MINOR.PATCH` git tag on that same major.minor, starting at 0.
 */
function computeNextVersion(baseVersion, tags) {
  const match = /^(\d+)\.(\d+)(?:\.\d+)?$/.exec(baseVersion);
  if (!match) {
    throw new Error(`manifest/base.json version "${baseVersion}" must look like MAJOR.MINOR`);
  }
  const [, major, minor] = match.map(Number);

  const patches = tags
    .map((tag) => VERSION_TAG.exec(tag.trim()))
    .filter((m) => m && Number(m[1]) === major && Number(m[2]) === minor)
    .map((m) => Number(m[3]));

  const patch = patches.length ? Math.max(...patches) + 1 : 0;
  return `${major}.${minor}.${patch}`;
}

module.exports = { computeNextVersion };

if (require.main === module) {
  const base = JSON.parse(fs.readFileSync(r('manifest', 'base.json'), 'utf-8'));
  const tags = execSync("git tag --list 'v*'", { encoding: 'utf-8' }).split('\n').filter(Boolean);
  console.log(computeNextVersion(base.version, tags));
}
