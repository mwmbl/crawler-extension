/**
 * Configuration for the Mwmbl crawler extension.
 */

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

export const CONFIG = {
    BACKEND_ENDPOINT: 'https://api.mwmbl.org/api/v1/crawler/dataset',
    SEARXNG_INSTANCES_URL: 'https://searx.space/data/instances.json',
    GOOGLE_SUGGEST_ENDPOINT: 'https://suggestqueries.google.com/complete/search',

    // The one setting users can change: how often to search, in minutes.
    DEFAULT_INTERVAL_MINUTES: 1,
    INTERVAL_CHOICES_MINUTES: [1, 2, 5, 10, 30, 60],
    // Minimum interval when the browser reports a Data Saver / metered connection.
    SAVE_DATA_MIN_INTERVAL_MINUTES: 10,
    PAUSE_STEP_MS: HOUR_MS,

    // Query pool: Google Suggest is called at most once per crawl, and only
    // when fewer than this many queries are left to search.
    QUERY_POOL_LOW_WATER: 20,
    QUERY_POOL_MAX: 500,
    TERMS_MAX: 500,
    SEARCHED_QUERIES_MAX: 2000,
    DEFAULT_SEED_TERMS: ['wikipedia', 'github', 'stackoverflow', 'reddit', 'youtube', 'recipe', 'history', 'science', 'news', 'music'],

    // Searching
    SEARCH_ATTEMPTS_PER_CRAWL: 2,
    SEARCH_TIMEOUT_MS: 15000,
    SUGGEST_TIMEOUT_MS: 10000,
    SEARCH_LANGUAGE: 'en',
    INSTANCE_LIST_MAX_AGE_MS: 24 * HOUR_MS,
    INSTANCE_LIST_RETRY_MS: HOUR_MS,
    INSTANCE_MIN_SUCCESS_PERCENTAGE: 80,
    INSTANCE_COOLDOWN_BASE_MS: 30 * MINUTE_MS,
    INSTANCE_COOLDOWN_MAX_MS: 24 * HOUR_MS,

    // Uploading: small, frequent batches so short browser sessions still count.
    UPLOAD_BATCH_SIZE: 10,
    UPLOAD_MAX_AGE_MS: 30 * MINUTE_MS,
    UPLOAD_RETRY_BASE_MS: 5 * MINUTE_MS,
    UPLOAD_RETRY_MAX_MS: 6 * HOUR_MS,
    UPLOAD_TIMEOUT_MS: 30000,
    MAX_PENDING_SEARCHES: 300,
    MAX_PENDING_SUGGESTIONS: 3000,

    // Scheduler
    ERROR_RETRY_MS: MINUTE_MS,
    ACTIVITY_LIMIT: 30,
};
