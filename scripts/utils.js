const { resolve } = require('path');

const port = parseInt(process.env.PORT || '') || 3303;
const r = (...args) => resolve(__dirname, '..', ...args);
const isDev = process.env.NODE_ENV !== 'production';
// Which browser's manifest/build flavor to produce: 'firefox' (default) or 'chromium'.
const target = process.env.TARGET || 'firefox';
// Set only for the browser-compatibility test build (npm run build:test): the
// origin of the local mock server that stands in for every network endpoint.
// That build goes to dist/<target>-test so it can't be packaged by mistake.
const testServer = process.env.TEST_SERVER || '';
const outDir = r('dist', testServer ? `${target}-test` : target);

module.exports = { port, r, isDev, target, testServer, outDir };
