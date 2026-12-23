// The browsers the compatibility tests know how to find and drive.
//
//   id        name on the command line (npm run test:browsers -- firefox brave)
//   engine    'chromium' or 'firefox': which build it gets and how Puppeteer drives it
//   commands  executable names looked up on PATH
//   paths     absolute paths tried as well (other platforms, unusual installs)
//   apt       the browser's official apt repository and package, for
//             `npm run browsers:install` (install.js) to add and install;
//             apt.extraPackages lists any runtime dependency the browser's
//             own package doesn't declare but needs installed alongside it
//   extraArgs optional command-line switches this browser needs under test
//
// A browser is looked for in this order: an environment variable named after
// its id (e.g. BRAVE_BIN=/opt/brave/brave), then PATH and `paths`. Browsers
// with an `apt` entry can be installed system-wide with `npm run
// browsers:install`, which puts them on PATH for the next lookup.
const fs = require('fs');
const path = require('path');

const BROWSERS = [
  {
    id: 'chrome', name: 'Google Chrome', engine: 'chromium',
    commands: ['google-chrome-stable', 'google-chrome'], paths: [],
    apt: {
      keyUrl: 'https://dl.google.com/linux/linux_signing_key.pub',
      repo: 'https://dl.google.com/linux/chrome/deb/', suite: 'stable', components: 'main',
      pkg: 'google-chrome-stable',
    },
  },
  { id: 'chromium', name: 'Chromium', engine: 'chromium', commands: ['chromium', 'chromium-browser'], paths: [] },
  {
    id: 'edge', name: 'Microsoft Edge', engine: 'chromium',
    commands: ['microsoft-edge-stable', 'microsoft-edge'], paths: [],
    apt: {
      keyUrl: 'https://packages.microsoft.com/keys/microsoft.asc',
      repo: 'https://packages.microsoft.com/repos/edge', suite: 'stable', components: 'main',
      pkg: 'microsoft-edge-stable',
    },
  },
  {
    id: 'brave', name: 'Brave', engine: 'chromium',
    commands: ['brave', 'brave-browser', 'brave-browser-stable'], paths: [],
    apt: {
      keyUrl: 'https://brave-browser-apt-release.s3.brave.com/brave-browser-archive-keyring.gpg',
      repo: 'https://brave-browser-apt-release.s3.brave.com/', suite: 'stable', components: 'main',
      pkg: 'brave-browser',
    },
  },
  {
    id: 'opera', name: 'Opera', engine: 'chromium',
    commands: ['opera'], paths: [],
    apt: {
      keyUrl: 'https://deb.opera.com/archive.key',
      repo: 'https://deb.opera.com/opera-stable/', suite: 'stable', components: 'non-free',
      pkg: 'opera-stable',
      // opera-stable's own dependencies don't include this, but Opera reads the
      // GNOME desktop background at startup and crashes without it.
      extraPackages: ['gsettings-desktop-schemas'],
    },
  },
  {
    id: 'vivaldi', name: 'Vivaldi', engine: 'chromium',
    commands: ['vivaldi', 'vivaldi-stable'], paths: [],
    apt: {
      keyUrl: 'https://repo.vivaldi.com/archive/linux_signing_key.pub',
      repo: 'https://repo.vivaldi.com/archive/deb/', suite: 'stable', components: 'main',
      pkg: 'vivaldi-stable',
    },
  },
  {
    id: 'yandex', name: 'Yandex Browser', engine: 'chromium',
    commands: ['yandex-browser', 'yandex-browser-stable'], paths: [],
    apt: {
      keyUrl: 'https://repo.yandex.ru/yandex-browser/YANDEX-BROWSER-KEY.GPG',
      repo: 'https://repo.yandex.ru/yandex-browser/deb', suite: 'stable', components: 'main',
      pkg: 'yandex-browser-stable',
    },
  },
  { id: 'firefox', name: 'Firefox', engine: 'firefox', commands: ['firefox'], paths: [] },
];

const envVarFor = (id) => `${id.toUpperCase().replace(/-/g, '_')}_BIN`;

function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function onPath(command) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of process.platform === 'win32' ? ['.exe', '.cmd', ''] : ['']) {
      const candidate = path.join(dir, command + ext);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return null;
}

/** The executable for a browser, or null when it isn't installed. */
function findExecutable(browser) {
  const fromEnv = process.env[envVarFor(browser.id)];
  if (fromEnv) return fromEnv;
  for (const command of browser.commands) {
    const found = onPath(command);
    if (found) return found;
  }
  return browser.paths.find(isExecutable) || null;
}

module.exports = { BROWSERS, findExecutable, envVarFor };
