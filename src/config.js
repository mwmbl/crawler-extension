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

    // Bandwidth guard: at most this many outbound requests (searches, Suggest,
    // the instance list) in any window. Most requests to some instances end
    // in an anti-bot check, so a crawl that fails would otherwise cost several.
    MAX_REQUESTS_PER_WINDOW: 4,
    REQUEST_WINDOW_MS: MINUTE_MS,
    // After a crawl that found nothing, the interval doubles, up to this.
    CRAWL_BACKOFF_MAX_MS: 30 * MINUTE_MS,

    // Query pool: Google Suggest is called at most once per crawl, and only
    // when fewer than this many queries are left to search.
    QUERY_POOL_LOW_WATER: 20,
    QUERY_POOL_MAX: 500,
    TERMS_MAX: 500,
    SEARCHED_QUERIES_MAX: 2000,
    DEFAULT_SEED_TERMS: [
        // Knowledge and Encyclopedias
        "wikipedia", "britannica", "encyclopedia", "wikidata", "archive", "library",
        "dictionary", "thesaurus", "openlibrary",

        // Programming and Development
        "github", "gitlab", "stackoverflow", "developer", "programming", "python",
        "javascript", "rust", "golang", "linux", "opensource", "api documentation",
        "software engineering", "pypi",

        // Communities and Discussions
        "reddit", "hacker news", "quora", "lobsters", "discussions", "forums",
        "community", "blog comments",

        // Science and Research
        "arxiv", "pubmed", "research papers", "scientific journals", "astronomy",
        "biology", "chemistry", "physics", "mathematics", "neuroscience",
        "climate science", "nature", "science",

        // News and Journalism
        "news", "world news", "technology news", "investigative journalism",
        "politics", "economics", "business news", "local news", "press releases",
        "reuters", "associated press",

        // Education
        "courses", "tutorials", "lectures", "textbooks", "university",
        "online learning", "educational resources", "academic resources",
        "khan academy", "mit open courseware",

        // Arts and Entertainment
        "youtube", "movies", "literature", "poetry", "books", "blogs",
        "art history", "photography", "video games", "animation", "podcasts",

        // Everyday Knowledge
        "recipes", "cooking", "gardening", "home improvement", "travel",
        "geography", "history", "culture", "psychology", "personal finance",
        "health education",

        // Business and Industry
        "startups", "entrepreneurship", "marketing", "accounting",
        "supply chain", "manufacturing", "engineering", "real estate",
        "market research",

        // Technology
        "artificial intelligence", "machine learning", "cybersecurity",
        "cloud computing", "databases", "robotics", "electronics",
        "networking", "data science", "computer vision",

        // Public Information and Open Data
        "open data", "government", "public records", "statistics",
        "census", "environmental data", "patents", "standards",
        "legal resources",

        // Specialized Topics
        "mythology", "linguistics", "philosophy", "architecture",
        "anthropology", "archaeology", "marine biology", "paleontology",
        "meteorology", "cartography"
    ],

    // Searching
    SEARCH_ATTEMPTS_PER_CRAWL: 2,
    // Instances behind an anti-bot check don't use up an attempt, but this caps
    // how many instances one crawl may contact in total.
    SEARCH_MAX_INSTANCES_PER_CRAWL: 5,
    SEARCH_TIMEOUT_MS: 15000,
    SUGGEST_TIMEOUT_MS: 10000,
    SEARCH_LANGUAGE: 'en',
    INSTANCE_LIST_MAX_AGE_MS: 24 * HOUR_MS,
    INSTANCE_LIST_RETRY_MS: HOUR_MS,
    INSTANCE_MIN_SUCCESS_PERCENTAGE: 80,
    INSTANCE_COOLDOWN_BASE_MS: 30 * MINUTE_MS,
    INSTANCE_COOLDOWN_MAX_MS: 24 * HOUR_MS,
    INSTANCE_BLOCKED_COOLDOWN_MS: 24 * HOUR_MS,
    // Only the test build's local mock instance is plain http.
    ALLOW_HTTP_INSTANCES: false,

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

// The browser-compatibility test build (npm run build:test) points every
// endpoint at a local mock server, so automated runs never touch Mwmbl or
// real search servers, and uploads after each search so a run is quick.
// __TEST_SERVER__ is replaced at build time; it's '' in release builds.
const TEST_SERVER = typeof __TEST_SERVER__ !== 'undefined' ? __TEST_SERVER__ : '';
if (TEST_SERVER) {
    Object.assign(CONFIG, {
        BACKEND_ENDPOINT: `${TEST_SERVER}/dataset`,
        SEARXNG_INSTANCES_URL: `${TEST_SERVER}/instances.json`,
        GOOGLE_SUGGEST_ENDPOINT: `${TEST_SERVER}/suggest`,
        ALLOW_HTTP_INSTANCES: true,
        UPLOAD_BATCH_SIZE: 1,
    });
}
