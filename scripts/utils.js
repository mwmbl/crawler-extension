const { resolve } = require('path');

const port = parseInt(process.env.PORT || '') || 3303;
const r = (...args) => resolve(__dirname, '..', ...args);
const isDev = process.env.NODE_ENV !== 'production';
// Which browser's manifest/build flavor to produce: 'firefox' (default) or 'chromium'.
const target = process.env.TARGET || 'firefox';

module.exports = { port, r, isDev, target };
