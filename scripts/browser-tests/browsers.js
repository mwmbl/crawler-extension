// The browsers the compatibility tests know how to find and drive.
//
//   id        name on the command line (npm run test:browsers -- firefox brave)
//   engine    'chromium' or 'firefox': which build it gets and how Puppeteer drives it
//   commands  executable names looked up on PATH
//   paths     absolute paths tried as well (other platforms, unusual installs)
//
//   extraArgs optional command-line switches this browser needs under test
//             (an installer module can also export `extraArgs`)
//
// A browser is looked for in this order: an environment variable named after
// its id (e.g. BRAVE_BIN=/opt/brave/brave), PATH and `paths`, then a copy that
// `npm run browsers:install` put in .cache/browsers/<id> using
// installers/<id>.js, if the browser has an installer.
const fs = require('fs');
const path = require('path');

const BROWSERS = [
  { id: 'chrome', name: 'Google Chrome', engine: 'chromium', commands: ['google-chrome-stable', 'google-chrome'], paths: [] },
  { id: 'chrome-for-testing', name: 'Chrome for Testing', engine: 'chromium', commands: [], paths: [] },
  { id: 'chromium', name: 'Chromium', engine: 'chromium', commands: ['chromium', 'chromium-browser'], paths: [] },
  { id: 'edge', name: 'Microsoft Edge', engine: 'chromium', commands: ['microsoft-edge-stable', 'microsoft-edge'], paths: [] },
  { id: 'brave', name: 'Brave', engine: 'chromium', commands: ['brave', 'brave-browser', 'brave-browser-stable'], paths: [] },
  { id: 'opera', name: 'Opera', engine: 'chromium', commands: ['opera'], paths: [] },
  { id: 'vivaldi', name: 'Vivaldi', engine: 'chromium', commands: ['vivaldi', 'vivaldi-stable'], paths: [] },
  { id: 'yandex', name: 'Yandex Browser', engine: 'chromium', commands: ['yandex-browser', 'yandex-browser-stable'], paths: [] },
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

/** The browser's installer module (installers/<id>.js), or null if it has none. */
function installerFor(browser) {
  const file = path.join(__dirname, 'installers', `${browser.id}.js`);
  return fs.existsSync(file) ? require(file) : null;
}

/** The executable for a browser, or null when it isn't installed. */
async function findExecutable(browser, { cacheDir }) {
  const fromEnv = process.env[envVarFor(browser.id)];
  if (fromEnv) return fromEnv;
  for (const command of browser.commands) {
    const found = onPath(command);
    if (found) return found;
  }
  const fromPaths = browser.paths.find(isExecutable);
  if (fromPaths) return fromPaths;
  const installer = installerFor(browser);
  return installer ? (await installer.executablePath(path.join(cacheDir, browser.id))) || null : null;
}

module.exports = { BROWSERS, findExecutable, envVarFor, installerFor };
