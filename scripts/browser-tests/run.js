// Browser-compatibility tests: installs the test build of the extension in each
// browser and checks that it really works there, end to end, against a local
// mock of every server it talks to (mock-server.js). Nothing reaches Mwmbl or
// real search servers: the test build only knows the mock's address, and each
// browser is also given a dead proxy so any other request fails.
//
//   npm run test:browsers                    every browser found on this machine
//   npm run test:browsers -- firefox brave   just these
//   npm run test:browsers -- --headful       show the browser windows
//   npm run test:browsers -- --jobs=4        test up to 4 browsers at once (default 1)
//   npm run test:browsers -- --dumpio        show the browsers' own output (to debug launch failures)
//   npm run test:browsers -- --list          which browsers were found
//
// Results go to test-results/browsers.json and test-results/browsers.md.
// Exits non-zero if any browser that was tested failed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const puppeteer = require('puppeteer-core');

const { r } = require('../utils');
const { BROWSERS, findExecutable, envVarFor, installerFor } = require('./browsers');
const { createMockServer, RESULT_COUNT } = require('./mock-server');
const { markdownTable } = require('./report');

// The origin the test build is compiled with (npm run build:test). Each run
// copies the build and points it at its own mock server on a free port, so
// several runs can go at once.
const BUILD_TEST_SERVER = 'http://127.0.0.1:8737';
const RESULTS_DIR = process.env.RESULTS_DIR || r('test-results');
const CACHE_DIR = r('.cache', 'browsers');

// Firefox gives each add-on a random internal UUID for its moz-extension://
// URLs; this pref fixes it so the tests can open the popup page.
const GECKO_ID = '{53f57a68-a73e-4b31-ba0c-97cf722602ae}';
const FIREFOX_UUID = '6d0c4f3e-6a1b-4b8e-9a35-1f2b3c4d5e6f';

// A port nothing listens on: every request not to the mock (which is on
// loopback, and so bypasses the proxy) fails instead of leaving the machine.
const DEAD_PROXY = { host: '127.0.0.1', port: 9 };

const TIMEOUTS = {
  FIRST_SEARCH_MS: 60_000,
  UPLOAD_MS: 30_000,
  POPUP_MS: 15_000,
  // The next crawl is due a minute after the first (the shortest interval),
  // and the alarm has to wake the background context, which is unloaded by then.
  NEXT_SEARCH_MS: 150_000,
};

function parseArgs(argv) {
  const flags = new Set(argv.filter(arg => arg.startsWith('--')));
  const ids = argv.filter(arg => !arg.startsWith('--'));
  const unknown = ids.filter(id => !BROWSERS.some(b => b.id === id));
  if (unknown.length > 0) {
    throw new Error(`Unknown browser ${unknown.join(', ')}. Known: ${BROWSERS.map(b => b.id).join(', ')}`);
  }
  const jobsFlag = [...flags].find(flag => flag.startsWith('--jobs='));
  const jobs = jobsFlag ? Number(jobsFlag.slice('--jobs='.length)) : 1;
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error(`Bad ${jobsFlag}`);
  return { ids, headless: !flags.has('--headful'), list: flags.has('--list'), dumpio: flags.has('--dumpio'), jobs };
}

function testBuildDir(engine) {
  const dir = r('dist', `${engine}-test`);
  const background = path.join(dir, 'assets', 'background.js');
  if (!fs.existsSync(background)) {
    throw new Error(`${dir} not found: run "npm run build:test" first`);
  }
  if (!fs.readFileSync(background, 'utf-8').includes(BUILD_TEST_SERVER)) {
    throw new Error(`${dir} wasn't built for ${BUILD_TEST_SERVER}: run "npm run build:test"`);
  }
  return dir;
}

/** A copy of the test build that talks to the mock server at `origin`. */
function copyBuildFor(engine, origin, into) {
  fs.cpSync(testBuildDir(engine), into, { recursive: true });
  for (const file of fs.readdirSync(into, { recursive: true })) {
    const full = path.join(into, file);
    if (!/\.(js|json|html)$/.test(file) || !fs.statSync(full).isFile()) continue;
    const text = fs.readFileSync(full, 'utf-8');
    if (text.includes(BUILD_TEST_SERVER)) {
      fs.writeFileSync(full, text.split(BUILD_TEST_SERVER).join(origin));
    }
  }
  return into;
}

function launchOptions(engine, executablePath, userDataDir, headless) {
  if (engine === 'firefox') {
    return {
      browser: 'firefox',
      executablePath,
      headless,
      userDataDir,
      // WebDriver BiDi refuses to open moz-extension:// pages (the popup) without this.
      env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
      extraPrefsFirefox: {
        'extensions.webextensions.uuids': JSON.stringify({ [GECKO_ID]: FIREFOX_UUID }),
        'network.proxy.type': 1,
        'network.proxy.http': DEAD_PROXY.host,
        'network.proxy.http_port': DEAD_PROXY.port,
        'network.proxy.ssl': DEAD_PROXY.host,
        'network.proxy.ssl_port': DEAD_PROXY.port,
        'network.proxy.no_proxies_on': '127.0.0.1',
      },
    };
  }
  return {
    browser: 'chrome',
    executablePath,
    headless,
    userDataDir,
    pipe: true,
    enableExtensions: true,
    args: [
      '--no-first-run',
      '--no-default-browser-check',
      `--proxy-server=http://${DEAD_PROXY.host}:${DEAD_PROXY.port}`,
    ],
  };
}

function popupUrl(engine, extensionId) {
  return engine === 'firefox'
    ? `moz-extension://${FIREFOX_UUID}/popup/index.html`
    : `chrome-extension://${extensionId}/popup/index.html`;
}

/** Stops the extension's service worker and waits until it's gone. */
async function stopServiceWorker(browser, extensionId) {
  const isWorker = (target) => target.type() === 'service_worker' && target.url().startsWith(`chrome-extension://${extensionId}/`);
  const page = await browser.newPage();
  try {
    const session = await page.createCDPSession();
    await session.send('ServiceWorker.enable');
    await session.send('ServiceWorker.stopAllWorkers');
  } finally {
    await page.close();
  }
  const deadline = Date.now() + 10_000;
  while (browser.targets().some(isWorker)) {
    if (Date.now() > deadline) throw new Error("Couldn't stop the service worker");
    await new Promise(resolve => setTimeout(resolve, 200));
  }
}

/**
 * Evaluates `fn(arg)` in the page every half second until `done(value)`, or
 * until `timeoutMs`; resolves to the last value (undefined if it never ran).
 */
async function pollPage(page, fn, arg, timeoutMs, done) {
  const deadline = Date.now() + timeoutMs;
  let value;
  while (Date.now() < deadline) {
    try {
      value = await Promise.race([
        page.evaluate(fn, arg),
        new Promise((_, reject) => setTimeout(() => reject(new Error('evaluate timed out')), 2000)),
      ]);
      if (done(value)) return value;
    } catch {
      // The page is mid-navigation; try again.
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  return value;
}

/**
 * The browser's own name and version, e.g. "Vivaldi 8.3.4191.64": Chromium
 * browsers report only their Chromium version over the automation protocol.
 */
function productVersion(spec, executablePath) {
  try {
    const out = execFileSync(executablePath, ['--version'], { encoding: 'utf-8', timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'] });
    const line = out.trim().split('\n').pop().trim();
    // Opera prints just the number.
    return /^[\d.]+$/.test(line) ? `${spec.name} ${line}` : line || null;
  } catch {
    return null;
  }
}

const isSearch = (req) => req.method === 'GET' && req.path === '/searx/search';
const isUpload = (req) => req.method === 'POST' && req.path === '/dataset';

/**
 * Runs the checks against one browser. Each check gets a result; once one
 * fails, the ones after it (which depend on it) are skipped.
 */
async function testBrowser(spec, executablePath, { headless, dumpio }) {
  const report = { id: spec.id, name: spec.name, engine: spec.engine, executablePath, version: null, checks: [], warnings: [] };
  // Each browser gets its own mock server, so browsers can be tested at once.
  const mock = createMockServer('http://127.0.0.1:0');
  await mock.start();
  const log = (line) => console.log(`[${spec.id}] ${line}`);
  log(`testing ${executablePath}`);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `mwmbl-${spec.id}-`));
  const extensionDir = copyBuildFor(spec.engine, mock.origin, path.join(workDir, 'extension'));
  const manifest = JSON.parse(fs.readFileSync(path.join(extensionDir, 'manifest.json'), 'utf-8'));
  const userDataDir = path.join(workDir, 'profile');
  fs.mkdirSync(userDataDir);
  const start = mock.mark();
  let browser;
  let extensionId;
  let failed = false;

  async function check(name, fn) {
    if (failed) {
      report.checks.push({ name, status: 'skipped' });
      return;
    }
    const started = Date.now();
    try {
      const detail = await fn();
      report.checks.push({ name, status: 'passed', detail: detail || null, seconds: (Date.now() - started) / 1000 });
      log(`✓ ${name}${detail ? ` (${detail})` : ''}`);
    } catch (error) {
      failed = true;
      const message = String(error.message).split('\n')[0];
      report.checks.push({ name, status: 'failed', error: message, seconds: (Date.now() - started) / 1000 });
      log(`✗ ${name}: ${message}`);
    }
  }

  try {
    await check('launches', async () => {
      const options = launchOptions(spec.engine, executablePath, userDataDir, headless);
      options.args = [...(options.args || []), ...(spec.extraArgs || []), ...(installerFor(spec)?.extraArgs || [])];
      browser = await puppeteer.launch({ ...options, dumpio });
      report.engineVersion = await browser.version();
      report.version = productVersion(spec, executablePath) || report.engineVersion;
      return report.version === report.engineVersion ? report.version : `${report.version}, ${report.engineVersion}`;
    });

    await check('installs the extension', async () => {
      const extension = await browser.installExtension(extensionDir);
      extensionId = extension.id;
      return extensionId;
    });

    let firstSearch;
    await check('searches by itself after install', async () => {
      firstSearch = await mock.waitFor(isSearch, { from: start, timeoutMs: TIMEOUTS.FIRST_SEARCH_MS, description: 'a search' });
      const before = mock.requests.slice(start, firstSearch.index + 1);
      if (!before.some(req => req.path === '/instances.json')) report.warnings.push('No instance list request before the first search');
      if (!before.some(req => req.path === '/suggest')) report.warnings.push('No Suggest request before the first search');
      return `"${firstSearch.query.q}"`;
    });

    await check('uploads the results', async () => {
      const upload = await mock.waitFor(isUpload, { from: firstSearch.index, timeoutMs: TIMEOUTS.UPLOAD_MS, description: 'an upload' });
      const { json } = upload;
      const resultSet = json?.searchResults?.[0];
      if (!resultSet) throw new Error('Upload had no search results');
      if (resultSet.query !== firstSearch.query.q) throw new Error(`Uploaded query "${resultSet.query}", searched "${firstSearch.query.q}"`);
      if (!resultSet.success || resultSet.results?.length !== RESULT_COUNT) {
        throw new Error(`Expected ${RESULT_COUNT} parsed results, got ${resultSet.results?.length} (${resultSet.error_message || 'no error'})`);
      }
      if (json.extensionVersion !== manifest.version) throw new Error(`Uploaded version ${json.extensionVersion}, expected ${manifest.version}`);
      if (!json.user_id) throw new Error('Upload had no user id');
      return `${resultSet.results.length} results`;
    });

    await check('popup shows status and stats', async () => {
      const page = await browser.newPage();
      try {
        // Firefox loads the page but never reports the navigation as finished
        // (it moves the tab into the extension's process), and Puppeteer's
        // waitForFunction can stay stuck in the old page. So poll with fresh
        // evaluations, and only report the navigation's error if the page
        // never shows up.
        const url = popupUrl(spec.engine, extensionId);
        const navigation = page.goto(url, { timeout: TIMEOUTS.POPUP_MS }).then(() => null, error => error);
        const shown = await pollPage(page, (expected) => location.href === expected && document.readyState === 'complete'
          ? document.querySelector('#total-results')?.textContent
          : undefined, url, TIMEOUTS.POPUP_MS * 2, (value) => value === String(RESULT_COUNT));
        if (shown === undefined) {
          throw (await navigation) || new Error(`Popup page didn't load at ${url}`);
        }
        if (shown !== String(RESULT_COUNT)) {
          throw new Error(`"results sent to Mwmbl" shows ${shown}, expected ${RESULT_COUNT}`);
        }
        const popup = await page.evaluate(() => ({
          status: document.querySelector('#status-text')?.textContent,
          activity: document.querySelectorAll('#activity li:not(.empty)').length,
          intervals: document.querySelectorAll('#interval option').length,
          name: chrome.i18n.getMessage('manifest_name'),
        }));
        if (popup.status !== 'Helping Mwmbl') throw new Error(`Status says "${popup.status}"`);
        if (popup.activity === 0) throw new Error('Recent activity is empty');
        if (popup.intervals === 0) throw new Error('Interval menu is empty');
        if (!popup.name) throw new Error('Translated extension name is empty');
        return `${popup.activity} activity entries`;
      } finally {
        await page.close();
      }
    });

    await check('wakes up for the next search', async () => {
      // Make sure the alarm really has to wake the background context. Firefox
      // unloads its event page after 30 idle seconds, well before the next
      // search; Chromium would too, but a debugger connection can keep a
      // service worker alive, so stop it explicitly.
      if (spec.engine === 'chromium') {
        await stopServiceWorker(browser, extensionId);
      }
      const next = await mock.waitFor(isSearch, { from: firstSearch.index + 1, timeoutMs: TIMEOUTS.NEXT_SEARCH_MS, description: 'a second search' });
      return `${Math.round((next.time - firstSearch.time) / 1000)}s after the first`;
    });
  } finally {
    await browser?.close().catch(() => {});
    fs.rmSync(workDir, { recursive: true, force: true });
    await mock.stop();
  }

  const unexpected = mock.requests.slice(start).filter(req => req.status === 404);
  if (unexpected.length > 0) {
    report.warnings.push(`Unexpected requests: ${unexpected.map(req => `${req.method} ${req.path}`).join(', ')}`);
  }
  report.warnings.forEach(warning => log(`! ${warning}`));
  report.status = failed ? 'failed' : 'passed';
  return report;
}

async function main() {
  const { ids, headless, list, dumpio, jobs } = parseArgs(process.argv.slice(2));
  const wanted = ids.length > 0 ? BROWSERS.filter(b => ids.includes(b.id)) : BROWSERS;

  const found = [];
  const missing = [];
  for (const spec of wanted) {
    const executablePath = await findExecutable(spec, { cacheDir: CACHE_DIR });
    (executablePath ? found : missing).push({ ...spec, executablePath });
  }

  if (list) {
    found.forEach(b => console.log(`${b.id.padEnd(20)} ${b.executablePath}`));
    missing.forEach(b => console.log(`${b.id.padEnd(20)} not found (set ${envVarFor(b.id)})`));
    return;
  }
  if (ids.length > 0 && missing.length > 0) {
    throw new Error(`Not found: ${missing.map(b => `${b.id} (set ${envVarFor(b.id)})`).join(', ')}`);
  }
  if (found.length === 0) {
    throw new Error('No supported browsers found');
  }

  const queue = [...found];
  const reports = [];
  await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => {
    while (queue.length > 0) {
      const spec = queue.shift();
      reports.push(await testBrowser(spec, spec.executablePath, { headless, dumpio }));
    }
  }));
  reports.sort((a, b) => a.name.localeCompare(b.name));

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.writeFileSync(path.join(RESULTS_DIR, 'browsers.json'), JSON.stringify({
    testedAt: new Date().toISOString(),
    platform: `${process.platform}-${process.arch}`,
    reports,
    notInstalled: missing.map(b => b.id),
  }, null, 2) + '\n');
  const table = markdownTable(reports, missing);
  fs.writeFileSync(path.join(RESULTS_DIR, 'browsers.md'), table);
  console.log(`\n${table}`);

  if (reports.some(report => report.status !== 'passed')) {
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
