import { expect, test, describe, beforeEach } from 'vitest'
import { crawl, upload, migrateStorage } from '../src/crawler'
import { runTick } from '../src/scheduler'
import { KEYS, PAUSED_INDEFINITELY } from '../src/storage'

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

    await crawl();

    expect(storage[KEYS.PENDING_SEARCHES][0]).toMatchObject({ success: false, resultCount: 0, error_message: 'Rate limited (HTTP 429)' });
    expect(storage[KEYS.INSTANCE_HEALTH]['https://searx.example/'].failures).toBe(1);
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
    storage[KEYS.SCHEMA_VERSION] = 2;
    await runTick('test');

    expect(storage[KEYS.PENDING_SEARCHES]).toHaveLength(1);
    expect(alarms['crawler-tick']).toBe(storage[KEYS.LAST_CRAWL_TIME] + 60 * 1000);
  });
});

describe('migrateStorage', () => {
  test('keeps the old off switch as a pause, and unsent data and seed terms', async () => {
    Object.assign(storage, {
      generate_dataset: false,
      seed_terms: ['history'],
      daily_complete: true,
      completed_searches: [{ query: 'already sent' }],
      unsent_data: {
        queryDataset: [{ query: 'a', suggestion: 'ab', source_term: 'a', timestamp: 1 }],
        searchResults: [{ query: 'ab', results: [], success: false, resultCount: 0, error: { name: 'Error', message: 'boom' } }],
      },
      event_history: [],
    });

    await migrateStorage();

    expect(storage[KEYS.PAUSED_UNTIL]).toBe(PAUSED_INDEFINITELY);
    expect(storage[KEYS.TERMS]).toEqual(['history']);
    expect(storage[KEYS.PENDING_SEARCHES]).toEqual([{ query: 'ab', results: [], success: false, resultCount: 0, error_message: 'boom' }]);
    expect(storage[KEYS.PENDING_SUGGESTIONS]).toHaveLength(1);
    expect(storage.generate_dataset).toBeUndefined();
    expect(storage.unsent_data).toBeUndefined();
  });
});
