// Chrome for Testing: Google's automation-friendly Chrome builds, via
// @puppeteer/browsers. The reference Chromium for these tests.
//
// Every installer exports:
//   executablePath(dir)  the browser's executable inside `dir` if installed there, else null
//   install(dir)         downloads and unpacks the browser into `dir`; resolves to the executable
// `dir` is .cache/browsers/<id>, which the installer owns.
async function executablePath(dir) {
  const { getInstalledBrowsers, Browser } = await import('@puppeteer/browsers');
  const installed = (await getInstalledBrowsers({ cacheDir: dir }).catch(() => []))
    .filter(b => b.browser === Browser.CHROME)
    .sort((a, b) => b.buildId.localeCompare(a.buildId, undefined, { numeric: true }));
  return installed[0]?.executablePath || null;
}

async function install(dir) {
  const { install: installBrowser, resolveBuildId, detectBrowserPlatform, Browser } = await import('@puppeteer/browsers');
  const platform = detectBrowserPlatform();
  const buildId = await resolveBuildId(Browser.CHROME, platform, 'stable');
  const installed = await installBrowser({ browser: Browser.CHROME, buildId, cacheDir: dir, platform });
  return installed.executablePath;
}

module.exports = { executablePath, install };
