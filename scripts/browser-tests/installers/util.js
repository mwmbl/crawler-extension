// Helpers for the browser installers: each installer downloads a browser's
// official Linux build and unpacks it into its own folder, without root, so
// tests (and CI) can run browsers that aren't installed system-wide.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

/** Downloads `url` to `dest`, following redirects. */
async function download(url, dest) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Download of ${url} failed: HTTP ${response.status}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(await response.arrayBuffer()));
  return dest;
}

/** Fetches `url` as text (e.g. a release index to find the latest version). */
async function fetchText(url) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Fetching ${url} failed: HTTP ${response.status}`);
  return response.text();
}

/** Unpacks a .deb's files (its data archive) into `dir`, as if `dir` were /. */
function extractDeb(debPath, dir) {
  const work = fs.mkdtempSync(path.join(path.dirname(debPath), 'deb-'));
  try {
    execFileSync('ar', ['x', path.resolve(debPath)], { cwd: work });
    const data = fs.readdirSync(work).find(name => name.startsWith('data.tar'));
    if (!data) throw new Error(`${debPath} has no data archive`);
    fs.mkdirSync(dir, { recursive: true });
    execFileSync('tar', ['-xf', path.join(work, data), '-C', dir]);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  return dir;
}

/** Unpacks a .zip into `dir`. */
function extractZip(zipPath, dir) {
  fs.mkdirSync(dir, { recursive: true });
  execFileSync('unzip', ['-q', '-o', zipPath, '-d', dir]);
  return dir;
}

/** `file` if it exists and is executable, else null. */
function executableOrNull(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return file;
  } catch {
    return null;
  }
}

module.exports = { download, fetchText, extractDeb, extractZip, executableOrNull };
