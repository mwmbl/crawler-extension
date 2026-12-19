export const KEYS = {
  PAUSED_UNTIL: 'paused_until',
  INTERVAL_MINUTES: 'crawl_interval_minutes',
  LAST_CRAWL_TIME: 'last_crawl_time',
  QUERY_POOL: 'query_pool',
  TERMS: 'terms',
  SEARCHED_QUERIES: 'searched_queries',
  PENDING_SUGGESTIONS: 'pending_suggestions',
  PENDING_SEARCHES: 'pending_searches',
  UPLOAD_RETRY_AT: 'upload_retry_at',
  UPLOAD_FAILURES: 'upload_failures',
  INSTANCES: 'searxng_instances',
  INSTANCE_HEALTH: 'instance_health',
  STATS: 'stats',
  ACTIVITY: 'activity',
  USER_ID: 'user_id',
  SCHEMA_VERSION: 'schema_version',
};

// Stored as a number (JSON has no Infinity): paused until the user resumes.
export const PAUSED_INDEFINITELY = Number.MAX_SAFE_INTEGER;

// Callback style: Firefox's MV2 `chrome.*` namespace doesn't return promises.
function callChrome(fn, ...args) {
  return new Promise((resolve, reject) => {
    fn(...args, (result) => {
      const error = chrome.runtime.lastError;
      error ? reject(new Error(error.message)) : resolve(result);
    });
  });
}

export const retrieveMany = (keys) => callChrome(chrome.storage.local.get.bind(chrome.storage.local), keys);

export const retrieve = async (key) => (await retrieveMany([key]))[key];

export const storeMany = (items) => callChrome(chrome.storage.local.set.bind(chrome.storage.local), items);

export const store = (key, value) => storeMany({[key]: value});

export const removeKeys = (keys) => callChrome(chrome.storage.local.remove.bind(chrome.storage.local), keys);

export const getUserId = async () => {
  let userId = await retrieve(KEYS.USER_ID);
  if (!userId) {
    userId = crypto.randomUUID();
    await store(KEYS.USER_ID, userId);
  }
  return userId;
}
