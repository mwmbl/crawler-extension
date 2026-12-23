// Installs browsers for the compatibility tests from their official apt
// repositories (adding each vendor's signing key and a `deb` line, then
// `apt-get install`), the same way the vendor's own Linux install
// instructions do. Needs root; GitHub's ubuntu-latest runners have
// passwordless sudo. Nothing is downloaded or unpacked by hand: apt handles
// fetching the right build and most of its dependencies. A browser's
// `extraPackages` covers the rare runtime dependency its own package doesn't
// declare (e.g. opera-stable, which needs gsettings-desktop-schemas to not
// crash on startup, but doesn't list it).
//
//   npm run browsers:install                    every browser with an apt repo
//   npm run browsers:install -- brave vivaldi   just these
const { execFileSync } = require('child_process');
const { BROWSERS } = require('./browsers');

/** Fetches `url`'s body as a Buffer (a vendor's signing key). */
async function fetchBuffer(url) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Fetching ${url} failed: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/** Adds `browser`'s apt repository (signing key + a `deb` line) and installs its package. */
async function install(browser) {
  const { apt, id } = browser;
  const keyring = `/usr/share/keyrings/${id}.gpg`;
  // gpg --dearmor accepts a vendor's key whether it's ASCII-armored (most
  // are) or already binary (e.g. Brave's), producing a binary keyring either way.
  execFileSync('sudo', ['gpg', '--dearmor', '--yes', '-o', keyring], { input: await fetchBuffer(apt.keyUrl) });
  const sourceLine = `deb [arch=amd64 signed-by=${keyring}] ${apt.repo} ${apt.suite} ${apt.components}\n`;
  execFileSync('sudo', ['tee', `/etc/apt/sources.list.d/${id}.list`], { input: sourceLine });
  execFileSync('sudo', ['apt-get', 'update'], { stdio: 'inherit' });
  // extraPackages covers runtime dependencies the browser's own package doesn't
  // declare (see the comment on Opera's entry in browsers.js).
  execFileSync('sudo', ['apt-get', 'install', '-y', apt.pkg, ...(apt.extraPackages || [])], { stdio: 'inherit' });
}

async function main() {
  const ids = process.argv.slice(2);
  const withApt = BROWSERS.filter(b => b.apt);
  const wanted = ids.length > 0 ? ids.map(id => {
    const browser = withApt.find(b => b.id === id);
    if (!browser) throw new Error(`No apt repo for "${id}". Available: ${withApt.map(b => b.id).join(', ')}`);
    return browser;
  }) : withApt;

  let failed = false;
  for (const browser of wanted) {
    try {
      await install(browser);
      console.log(`${browser.id.padEnd(20)} installed (${browser.apt.pkg})`);
    } catch (error) {
      failed = true;
      console.error(`${browser.id.padEnd(20)} failed: ${error.message}`);
    }
  }
  if (failed) process.exitCode = 1;
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
