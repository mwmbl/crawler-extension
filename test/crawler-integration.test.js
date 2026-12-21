import { expect, test, describe, beforeEach } from 'vitest'
import { crawl, upload } from '../src/crawler'
import { runTick } from '../src/scheduler'
import { KEYS } from '../src/storage'

const RESULTS_PAGE = `<html><body>${[1, 2, 3].map(i => `
<article class="result"><h3><a href="https://site${i}.example/">Site ${i}</a></h3><p class="content">About ${i}</p></article>`).join('')}
</body></html>`;

let storage;
let requests;
let backendStatus;
let alarms;

function fakeChrome() {
  return {
    runtime: { lastError: undefined, getManifest: () => ({ version: '0.10.0' }) },
    storage: { local: {
      get: (keys, callback) => callback(Object.fromEntries(keys.filter(k => k in storage).map(k => [k, structuredClone(storage[k])]))),
      set: (items, callback) => { Object.assign(storage, structuredClone(items)); callback(); },
      remove: (keys, callback) => { keys.forEach(k => delete storage[k]); callback(); },
    } },
    alarms: {
      create: (name, { when }) => { alarms[name] = when; },
      clear: (name, callback) => { delete alarms[name]; callback(); },
    },
  };
}

async function fakeFetch(url, options = {}) {
  requests.push({ url: String(url), options });
  const respond = (body, status = 200) => ({
    ok: status >= 200 && status < 300, status, url: String(url),
    text: async () => body, json: async () => JSON.parse(body),
  });
  if (String(url).startsWith('https://searx.space/')) {
    return respond(JSON.stringify({ instances: { 'https://searx.example/': {
      http: { status_code: 200 }, timing: { search: { success_percentage: 100, working_engine_names: ['bing', 'mwmbl'] } },
    } } }));
  }
  if (String(url).startsWith('https://suggestqueries.google.com/')) {
    return respond(JSON.stringify(['wi', ['wikipedia english', 'wind forecast'], [], {}]));
  }
  if (String(url).startsWith('https://searx.example/search')) {
    return respond(RESULTS_PAGE);
  }
  if (String(url).startsWith('https://api.mwmbl.org/')) {
    return respond('{"status": "ok"}', backendStatus);
  }
  throw new Error(`Unexpected request to ${url}`);
}

beforeEach(() => {
  storage = {};
  requests = [];
  alarms = {};
  backendStatus = 200;
  globalThis.chrome = fakeChrome();
  globalThis.fetch = fakeFetch;
});

describe('crawl and upload', () => {
  test('a crawl makes one Suggest request and one single-engine search, and records it', async () => {
    await crawl();

    const searchUrl = new URL(requests.find(r => r.url.startsWith('https://searx.example/')).url);
    expect(searchUrl.searchParams.get('engines')).toBe('bing');
    expect(requests.filter(r => r.url.includes('suggestqueries'))).toHaveLength(1);

    const [pending] = storage[KEYS.PENDING_SEARCHES];
    expect(['wikipedia english', 'wind forecast']).toContain(pending.query);
    expect(pending).toMatchObject({ success: true, resultCount: 3, engine: 'bing', instance: 'https://searx.example/', error_message: null, searchIndex: 1 });
    expect(storage[KEYS.QUERY_POOL]).toHaveLength(1);
    expect(storage[KEYS.PENDING_SUGGESTIONS]).toHaveLength(2);
    expect(storage[KEYS.STATS].today).toEqual({ searches: 1, successful: 1, results: 3 });
    expect(storage[KEYS.ACTIVITY][0]).toMatchObject({ kind: 'search', ok: true, results: 3, engine: 'bing' });
  });

  test('a failing instance is put on cooldown and the failure recorded', async () => {
    globalThis.fetch = async (url, options) => String(url).startsWith('https://searx.example/search')
      ? { ok: false, status: 429, text: async () => 'Too Many Requests' }
      : fakeFetch(url, options);

    const { warn } = console;
    const warned = [];
    console.warn = message => warned.push(message);
    try {
      await crawl();
    } finally {
      console.warn = warn;
    }

    // When every attempt fails, each failure is logged.
    expect(warned).toEqual([expect.stringMatching(/on https:\/\/searx\.example\/ failed, attempt 1\/5: Rate limited \(HTTP 429\)$/)]);

    expect(storage[KEYS.PENDING_SEARCHES][0]).toMatchObject({ success: false, resultCount: 0, error_message: 'Rate limited (HTTP 429)' });
    expect(storage[KEYS.INSTANCE_HEALTH]['https://searx.example/'].failures).toBe(1);
  });

  test('an instance behind an anti-bot check is benched and the search moves on without using up an attempt', async () => {
    const ANUBIS_PAGE = '<html><body><script id="anubis_challenge" type="application/json">{}</script></body></html>';
    globalThis.fetch = async (url, options) => {
      const u = String(url);
      if (u.startsWith('https://searx.space/')) {
        const entry = { http: { status_code: 200 }, timing: { search: { success_percentage: 100, working_engine_names: ['bing'] } } };
        requests.push({ url: u, options });
        return { ok: true, status: 200, url: u, json: async () => ({ instances: {
          'https://walled.example/': entry, 'https://teapot.example/': entry, 'https://searx.example/': entry,
        } }) };
      }
      if (u.startsWith('https://walled.example/')) {
        requests.push({ url: u, options });
        return { ok: true, status: 200, url: u, text: async () => ANUBIS_PAGE };
      }
      if (u.startsWith('https://teapot.example/')) {
        requests.push({ url: u, options });
        return { ok: false, status: 418, url: u, text: async () => 'Checking you are not a bot' };
      }
      return fakeFetch(url, options);
    };

    // A fresh instance list, so the request budget isn't spent on downloading it.
    storage[KEYS.INSTANCES] = { fetchedAt: Date.now(), instances: [
      { url: 'https://walled.example/', engines: ['bing'] },
      { url: 'https://teapot.example/', engines: ['bing'] },
      { url: 'https://searx.example/', engines: ['bing'] },
    ] };

    // Always pick the first available instance, so the walled ones are tried first.
    const random = Math.random;
    const { log, warn } = console;
    const logged = [];
    const warned = [];
    Math.random = () => 0;
    console.log = message => logged.push(message);
    console.warn = message => warned.push(message);
    try {
      await crawl();
    } finally {
      Math.random = random;
      Object.assign(console, { log, warn });
    }

    // Failures before a success aren't logged, only which attempt succeeded.
    expect(warned).toEqual([]);
    expect(logged).toContainEqual(expect.stringMatching(/on https:\/\/searx\.example\/ succeeded, attempt 3\/5$/));

    const health = storage[KEYS.INSTANCE_HEALTH];
    expect(health['https://walled.example/']).toMatchObject({ blocked: true });
    expect(health['https://walled.example/'].cooldownUntil).toBeGreaterThan(Date.now() + 23 * 60 * 60 * 1000);
    expect(health['https://teapot.example/']).toMatchObject({ blocked: true });
    expect(storage[KEYS.PENDING_SEARCHES]).toHaveLength(1);
    expect(storage[KEYS.PENDING_SEARCHES][0]).toMatchObject({ success: true, instance: 'https://searx.example/' });
  });

  test('when only anti-bot checks answer, nothing is recorded and the query is kept', async () => {
    globalThis.fetch = async (url, options) => String(url).startsWith('https://searx.example/search')
      ? { ok: false, status: 418, url: String(url), text: async () => 'Checking you are not a bot' }
      : fakeFetch(url, options);

    await crawl();

    expect(storage[KEYS.PENDING_SEARCHES]).toBeUndefined();
    expect(storage[KEYS.QUERY_POOL]).toHaveLength(2);
    expect(storage[KEYS.ACTIVITY][0]).toMatchObject({ kind: 'search', ok: false, error: 'Blocked by an anti-bot check (go-away) on searx.example' });
  });

  test('when every instance is resting, the crawl says so in the console', async () => {
    storage[KEYS.INSTANCE_HEALTH] = { 'https://searx.example/': { blocked: true, cooldownUntil: Date.now() + 60 * 60 * 1000 } };

    const { warn } = console;
    const warned = [];
    console.warn = message => warned.push(message);
    try {
      await crawl();
    } finally {
      console.warn = warn;
    }

    expect(requests.some(r => r.url.startsWith('https://searx.example/search'))).toBe(false);
    expect(warned).toContainEqual(expect.stringMatching(/gave up: Every search server is resting after recent failures$/));
  });

  test('network errors are not blamed on the instance, and the query is kept for later', async () => {
    globalThis.fetch = async (url, options) => {
      if (String(url).startsWith('https://searx.example/search')) {
        throw new TypeError('NetworkError when attempting to fetch resource.');
      }
      return fakeFetch(url, options);
    };

    await crawl();

    expect(storage[KEYS.INSTANCE_HEALTH]).toEqual({});
    expect(storage[KEYS.PENDING_SEARCHES]).toBeUndefined();
    expect(storage[KEYS.QUERY_POOL]).toHaveLength(2);
    expect(storage[KEYS.STATS]).toBeUndefined();
  });

  test('stops contacting servers once the request budget is used up, keeping the query', async () => {
    storage[KEYS.INSTANCES] = { fetchedAt: Date.now(), instances: Array.from({ length: 5 }, (_, i) => ({ url: `https://walled${i}.example/`, engines: ['bing'] })) };
    storage[KEYS.QUERY_POOL] = Array.from({ length: 20 }, (_, i) => `query ${i}`);
    storage[KEYS.REQUEST_LOG] = [Date.now() - 1000, Date.now() - 900, Date.now() - 800];
    globalThis.fetch = async (url, options) => {
      requests.push({ url: String(url), options });
      return { ok: false, status: 418, url: String(url), text: async () => 'Checking you are not a bot' };
    };

    await crawl();

    // Only one request was left in the budget, so only one instance was tried.
    expect(requests).toHaveLength(1);
    expect(storage[KEYS.REQUEST_LOG]).toHaveLength(4);
    expect(storage[KEYS.QUERY_POOL]).toHaveLength(20);
    expect(storage[KEYS.PENDING_SEARCHES]).toBeUndefined();
  });

  test('counts crawls that find nothing, so the scheduler can back off, but not budget stops', async () => {
    storage[KEYS.INSTANCES] = { fetchedAt: Date.now(), instances: [{ url: 'https://searx.example/', engines: ['bing'] }] };
    storage[KEYS.QUERY_POOL] = Array.from({ length: 20 }, (_, i) => `query ${i}`);
    const blocked = async (url) => ({ ok: false, status: 418, url: String(url), text: async () => 'Checking you are not a bot' });
    globalThis.fetch = blocked;
    await crawl();
    delete storage[KEYS.REQUEST_LOG];
    delete storage[KEYS.INSTANCE_HEALTH];
    await crawl();
    expect(storage[KEYS.FAILED_CRAWLS]).toBe(2);

    storage[KEYS.REQUEST_LOG] = Array(4).fill(Date.now());
    delete storage[KEYS.INSTANCE_HEALTH];
    await crawl();
    expect(storage[KEYS.FAILED_CRAWLS]).toBe(2);

    storage[KEYS.REQUEST_LOG] = [];
    delete storage[KEYS.INSTANCE_HEALTH];
    globalThis.fetch = fakeFetch;
    await crawl();
    expect(storage[KEYS.FAILED_CRAWLS]).toBe(0);
  });

  test('does nothing while the browser is offline', async () => {
    const navigator = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
    try {
      await crawl();
    } finally {
      Object.defineProperty(globalThis, 'navigator', { value: navigator, configurable: true });
    }

    expect(requests).toEqual([]);
    expect(storage[KEYS.LAST_CRAWL_TIME]).toBeGreaterThan(0);
  });

  test('upload sends everything pending in the backend format, then clears it', async () => {
    await crawl();
    // Real crawls are further apart than the request budget's window.
    delete storage[KEYS.REQUEST_LOG];
    await crawl();
    await upload();

    const post = requests.find(r => r.url.startsWith('https://api.mwmbl.org/'));
    const body = JSON.parse(post.options.body);
    expect(body.user_id).toHaveLength(36);
    expect(body.extensionVersion).toBe('0.10.0');
    expect(body.searchResults).toHaveLength(2);
    // The pool is below its low-water mark, so each crawl made one Suggest request.
    expect(body.queryDataset).toHaveLength(4);
    expect(storage[KEYS.PENDING_SEARCHES]).toEqual([]);
    expect(storage[KEYS.STATS].total.uploadedResults).toBe(6);
  });

  test('a temporary upload failure keeps the data and schedules a retry', async () => {
    await crawl();
    backendStatus = 503;
    await upload();

    expect(storage[KEYS.PENDING_SEARCHES]).toHaveLength(1);
    expect(storage[KEYS.UPLOAD_FAILURES]).toBe(1);
    expect(storage[KEYS.UPLOAD_RETRY_AT]).toBeGreaterThan(Date.now());
  });
});

describe('runTick', () => {
  test('crawls once, then sets an alarm for the next crawl', async () => {
    await runTick('test');

    expect(storage[KEYS.PENDING_SEARCHES]).toHaveLength(1);
    expect(alarms['crawler-tick']).toBe(storage[KEYS.LAST_CRAWL_TIME] + 60 * 1000);
  });
});
