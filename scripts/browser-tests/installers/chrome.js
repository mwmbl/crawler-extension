// Google Chrome (stable, branded): the .deb Google publishes for Linux,
// unpacked without root. Not Chrome for Testing (see chrome-for-testing.js).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { download, extractDeb, executableOrNull } = require('./util');

const DEB_URL = 'https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb';

function executablePath(dir) {
  return executableOrNull(path.join(dir, 'opt', 'google', 'chrome', 'chrome'));
}

async function install(dir) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-deb-'));
  try {
    const deb = await download(DEB_URL, path.join(tmp, 'chrome.deb'));
    extractDeb(deb, dir);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const exe = executablePath(dir);
  if (!exe) throw new Error(`Chrome binary not found in ${dir} after unpacking`);
  return exe;
}

module.exports = { executablePath, install };
