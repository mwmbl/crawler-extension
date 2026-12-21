// A local stand-in for every server the extension talks to, used by the
// browser-compatibility tests (run.js) with the test build (npm run build:test):
//   GET  /instances.json   the searx.space instance list, naming one instance: /searx/
//   GET  /suggest          Google Suggest
//   GET  /searx/search     a SearXNG results page with RESULT_COUNT results
//   POST /dataset          the Mwmbl upload endpoint
// Every request is recorded so tests can wait for and inspect them.
const http = require('http');

const RESULT_COUNT = 3;

const resultsPage = (query) => `<!DOCTYPE html><html><body><div id="urls">${
  Array.from({ length: RESULT_COUNT }, (_, i) => `
  <article class="result">
    <h3><a href="https://site${i + 1}.example/">Result ${i + 1} for ${query}</a></h3>
    <p class="content">About result ${i + 1}.</p>
  </article>`).join('')}
</div></body></html>`;

// Port 0 picks a free port; `origin` is the real one once started.
function createMockServer(origin) {
  let url = new URL(origin);
  const requests = [];
  const waiters = [];
  let server;

  function instanceList() {
    return {
      instances: {
        [`${url.origin}/searx/`]: {
          http: { status_code: 200 },
          network_type: 'normal',
          timing: { search: { success_percentage: 100, working_engine_names: ['bing'] } },
        },
      },
    };
  }

  function record(entry) {
    requests.push(entry);
    for (const waiter of [...waiters]) {
      if (entry.index >= waiter.from && waiter.predicate(entry)) {
        waiters.splice(waiters.indexOf(waiter), 1);
        clearTimeout(waiter.timer);
        waiter.resolve(entry);
      }
    }
  }

  function handle(req, res, body) {
    const path = new URL(req.url, url.origin).pathname;
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    };
    const send = (status, type, payload) => {
      res.writeHead(status, { ...headers, 'Content-Type': type });
      res.end(payload);
      return status;
    };

    if (req.method === 'OPTIONS') return send(204, 'text/plain', '');
    if (req.method === 'GET' && path === '/instances.json') {
      return send(200, 'application/json', JSON.stringify(instanceList()));
    }
    if (req.method === 'GET' && path === '/suggest') {
      const q = new URL(req.url, url.origin).searchParams.get('q') || '';
      return send(200, 'application/json', JSON.stringify([q, [`${q} mock query one`, `${q} mock query two`], [], {}]));
    }
    if (req.method === 'GET' && path === '/searx/search') {
      const q = new URL(req.url, url.origin).searchParams.get('q') || '';
      return send(200, 'text/html; charset=utf-8', resultsPage(q));
    }
    if (req.method === 'POST' && path === '/dataset') {
      return send(200, 'application/json', '{"status": "ok"}');
    }
    return send(404, 'text/plain', 'Not found');
  }

  return {
    get origin() { return url.origin; },
    requests,

    start() {
      server = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf-8');
          const status = handle(req, res, raw);
          if (req.method === 'OPTIONS') return;
          let json = null;
          try { json = raw ? JSON.parse(raw) : null; } catch { /* not JSON */ }
          const parsed = new URL(req.url, url.origin);
          record({
            index: requests.length,
            time: Date.now(),
            method: req.method,
            path: parsed.pathname,
            query: Object.fromEntries(parsed.searchParams),
            status,
            json,
          });
        });
      });
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(Number(url.port), url.hostname, () => {
          url = new URL(`http://${url.hostname}:${server.address().port}`);
          resolve();
        });
      });
    },

    stop() {
      waiters.splice(0).forEach(waiter => clearTimeout(waiter.timer));
      return new Promise(resolve => server ? server.close(() => resolve()) : resolve());
    },

    /** Index the next recorded request will get; pass as `from` to wait only for later ones. */
    mark() {
      return requests.length;
    },

    /** Resolves with the first request from `from` on that matches, or rejects after `timeoutMs`. */
    waitFor(predicate, { from = 0, timeoutMs, description }) {
      const existing = requests.slice(from).find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const waiter = { predicate, from, resolve };
        waiter.timer = setTimeout(() => {
          waiters.splice(waiters.indexOf(waiter), 1);
          reject(new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s waiting for ${description}`));
        }, timeoutMs);
        waiters.push(waiter);
      });
    },
  };
}

module.exports = { createMockServer, RESULT_COUNT };
