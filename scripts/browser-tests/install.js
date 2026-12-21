// Downloads browsers for the compatibility tests into .cache/browsers/<id>,
// using installers/<id>.js. No root needed; nothing is installed system-wide.
//
//   npm run browsers:install                    every browser that has an installer
//   npm run browsers:install -- brave vivaldi   just these
const fs = require('fs');
const path = require('path');
const { r } = require('../utils');
const { BROWSERS, installerFor } = require('./browsers');

const CACHE_DIR = r('.cache', 'browsers');

async function main() {
  const ids = process.argv.slice(2);
  const withInstaller = BROWSERS.filter(b => installerFor(b));
  const wanted = ids.length > 0 ? ids.map(id => {
    const browser = withInstaller.find(b => b.id === id);
    if (!browser) throw new Error(`No installer for "${id}". Available: ${withInstaller.map(b => b.id).join(', ')}`);
    return browser;
  }) : withInstaller;

  let failed = false;
  for (const browser of wanted) {
    const dir = path.join(CACHE_DIR, browser.id);
    fs.mkdirSync(dir, { recursive: true });
    try {
      const executable = await installerFor(browser).install(dir);
      console.log(`${browser.id.padEnd(20)} ${executable}`);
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
