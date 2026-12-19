/**
 * The crawler's two actions, crawl (one search) and upload, plus the activity
 * log and storage migration.
 */

import { CONFIG } from "./config.js";
import { search } from "./search.js";
import { addSuggestions, fetchSuggestions, pickRandom, pickSuggestQuery, takeQuery } from "./queries.js";
import { KEYS, PAUSED_INDEFINITELY, getUserId, removeKeys, retrieveMany, store, storeMany } from "./storage.js";
import { currentStats, getDateString, recordSearchInStats, recordUploadInStats } from "./stats.js";

const SCHEMA_VERSION = 2;

/**
 * How long to wait before retrying after `failures` consecutive failed uploads.
 */
export function uploadRetryDelay(failures, config = CONFIG) {
    return Math.min(config.UPLOAD_RETRY_BASE_MS * 2 ** (failures - 1), config.UPLOAD_RETRY_MAX_MS);
}

/**
 * Whether a failed upload is worth retrying. Other client errors mean the server
 * will never accept this data, and retrying would block every later upload.
 */
export function isRetryableStatus(status) {
    return status === undefined || status >= 500 || status === 408 || status === 429;
}

export function appendCapped(list, items, max) {
    const combined = [...(list || []), ...items];
    return combined.slice(Math.max(0, combined.length - max));
}

async function logActivity(entry) {
    const activity = (await retrieveMany([KEYS.ACTIVITY]))[KEYS.ACTIVITY] || [];
    await store(KEYS.ACTIVITY, [{ time: Date.now(), ...entry }, ...activity].slice(0, CONFIG.ACTIVITY_LIMIT));
}

/**
 * Grow the query pool with one Google Suggest request, if it's running low.
 * Returns the updated pool and terms plus the dataset entries to upload.
 */
async function topUpQueryPool({ pool, terms, searchedQueries }) {
    if (pool.length >= CONFIG.QUERY_POOL_LOW_WATER) {
        return { pool, terms, entries: [] };
    }
    const { term, query } = pickSuggestQuery(terms);
    try {
        const suggestions = await fetchSuggestions(query);
        const timestamp = Date.now();
        const entries = suggestions.map(suggestion => ({ query, suggestion, source_term: term, timestamp }));
        return { ...addSuggestions({ pool, terms, searchedQueries }, suggestions), entries };
    } catch (error) {
        console.warn(`Google Suggest request for "${query}" failed:`, error);
        return { pool, terms, entries: [] };
    }
}

/**
 * One crawl: top up the query pool if needed, then search for one query.
 */
export async function crawl() {
    // Recorded first, so a crawl that's interrupted isn't immediately retried in a loop.
    await store(KEYS.LAST_CRAWL_TIME, Date.now());
    if (globalThis.navigator?.onLine === false) {
        console.log('Offline, skipping this crawl');
        return;
    }

    const stored = await retrieveMany([
        KEYS.QUERY_POOL, KEYS.TERMS, KEYS.SEARCHED_QUERIES, KEYS.PENDING_SUGGESTIONS, KEYS.STATS,
    ]);
    const searchedQueries = stored[KEYS.SEARCHED_QUERIES] || [];
    const topUp = await topUpQueryPool({
        pool: stored[KEYS.QUERY_POOL] || [],
        terms: stored[KEYS.TERMS] || CONFIG.DEFAULT_SEED_TERMS,
        searchedQueries,
    });

    // With nothing in the pool (Suggest unreachable), a term is still a reasonable query.
    const { query, pool } = topUp.pool.length > 0
        ? takeQuery(topUp.pool)
        : { query: pickRandom(topUp.terms), pool: topUp.pool };

    await storeMany({
        [KEYS.QUERY_POOL]: pool,
        [KEYS.TERMS]: topUp.terms,
        [KEYS.SEARCHED_QUERIES]: appendCapped(searchedQueries, [query], CONFIG.SEARCHED_QUERIES_MAX),
        [KEYS.PENDING_SUGGESTIONS]: appendCapped(stored[KEYS.PENDING_SUGGESTIONS], topUp.entries, CONFIG.MAX_PENDING_SUGGESTIONS),
    });

    console.log(`Searching for "${query}"`);
    const resultSet = await search(query);
    if (!resultSet) {
        // Couldn't reach any instance: probably our connection. Keep the query for later.
        await store(KEYS.QUERY_POOL, [...pool, query]);
        await logActivity({ kind: 'search', ok: false, query, error: 'No search server reachable right now' });
        return;
    }

    // Re-read: the popup doesn't write these, but a long search shouldn't clobber anything.
    const latest = await retrieveMany([KEYS.PENDING_SEARCHES, KEYS.STATS]);
    const stats = recordSearchInStats(latest[KEYS.STATS] || stored[KEYS.STATS], resultSet);
    const record = { ...resultSet, searchIndex: stats.total.searches };
    await storeMany({
        [KEYS.PENDING_SEARCHES]: appendCapped(latest[KEYS.PENDING_SEARCHES], [record], CONFIG.MAX_PENDING_SEARCHES),
        [KEYS.STATS]: stats,
    });

    await logActivity(resultSet.success
        ? { kind: 'search', ok: true, query, results: resultSet.resultCount, engine: resultSet.engine }
        : { kind: 'search', ok: false, query, error: resultSet.error_message });
}

async function postDataset(payload) {
    try {
        const response = await fetch(CONFIG.BACKEND_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            credentials: 'omit',
            signal: AbortSignal.timeout(CONFIG.UPLOAD_TIMEOUT_MS),
        });
        return { ok: response.ok, status: response.status, error: response.ok ? null : `HTTP ${response.status}` };
    } catch (error) {
        return { ok: false, status: undefined, error: error.message || String(error) };
    }
}

/**
 * Send everything collected so far to Mwmbl. On a temporary failure the data
 * is kept and the next attempt is backed off.
 */
export async function upload() {
    const stored = await retrieveMany([
        KEYS.PENDING_SEARCHES, KEYS.PENDING_SUGGESTIONS, KEYS.UPLOAD_FAILURES, KEYS.STATS,
    ]);
    const searchResults = stored[KEYS.PENDING_SEARCHES] || [];
    const queryDataset = stored[KEYS.PENDING_SUGGESTIONS] || [];
    if (searchResults.length === 0) {
        return;
    }

    const now = Date.now();
    const payload = {
        user_id: await getUserId(),
        date: getDateString(now),
        timestamp: now,
        extensionVersion: chrome.runtime.getManifest().version,
        queryDataset,
        searchResults,
    };
    const result = await postDataset(payload);
    const resultCount = searchResults.reduce((sum, resultSet) => sum + resultSet.resultCount, 0);

    if (result.ok || !isRetryableStatus(result.status)) {
        // Only what was sent: crawls can't run during an upload, but stay safe.
        const latest = await retrieveMany([KEYS.PENDING_SEARCHES, KEYS.PENDING_SUGGESTIONS]);
        await storeMany({
            [KEYS.PENDING_SEARCHES]: (latest[KEYS.PENDING_SEARCHES] || []).slice(searchResults.length),
            [KEYS.PENDING_SUGGESTIONS]: (latest[KEYS.PENDING_SUGGESTIONS] || []).slice(queryDataset.length),
            [KEYS.UPLOAD_FAILURES]: 0,
            [KEYS.UPLOAD_RETRY_AT]: null,
            [KEYS.STATS]: result.ok
                ? recordUploadInStats(stored[KEYS.STATS], resultCount, now)
                : currentStats(stored[KEYS.STATS], now),
        });
        await logActivity(result.ok
            ? { kind: 'upload', ok: true, results: resultCount, searches: searchResults.length }
            : { kind: 'upload', ok: false, error: `${result.error}; data discarded` });
        return;
    }

    const failures = (stored[KEYS.UPLOAD_FAILURES] || 0) + 1;
    await storeMany({
        [KEYS.UPLOAD_FAILURES]: failures,
        [KEYS.UPLOAD_RETRY_AT]: now + uploadRetryDelay(failures),
    });
    await logActivity({ kind: 'upload', ok: false, error: `${result.error}; will retry` });
}

const LEGACY_KEYS = [
    'generate_dataset', 'google', 'current_date', 'daily_query_dataset', 'completed_searches', 'search_count',
    'daily_complete', 'last_search_time', 'query_generation_state', 'unsent_data', 'unsent_last_attempt',
    'seed_terms', 'num_queries', 'event_history',
];

function legacySearchToPending(resultSet) {
    const { error, ...rest } = resultSet;
    return { ...rest, error_message: error ? error.message || String(error) : null };
}

/**
 * One-off conversion from the old once-a-day design's storage: keeps the
 * user's on/off choice (off becomes paused), unsent data and seed terms.
 */
export async function migrateStorage() {
    const stored = await retrieveMany([KEYS.SCHEMA_VERSION, KEYS.PENDING_SEARCHES, KEYS.PENDING_SUGGESTIONS, ...LEGACY_KEYS]);
    if (stored[KEYS.SCHEMA_VERSION] >= SCHEMA_VERSION) {
        return;
    }

    const updates = { [KEYS.SCHEMA_VERSION]: SCHEMA_VERSION };
    if (stored.generate_dataset === false) {
        updates[KEYS.PAUSED_UNTIL] = PAUSED_INDEFINITELY;
    }
    if (Array.isArray(stored.seed_terms) && stored.seed_terms.length > 0) {
        updates[KEYS.TERMS] = stored.seed_terms;
    }

    const searches = [...(stored.unsent_data?.searchResults || [])];
    const suggestions = [...(stored.unsent_data?.queryDataset || [])];
    if (!stored.daily_complete) {
        searches.push(...(stored.completed_searches || []));
        suggestions.push(...(stored.daily_query_dataset || []));
    }
    if (searches.length > 0) {
        updates[KEYS.PENDING_SEARCHES] = appendCapped(
            stored[KEYS.PENDING_SEARCHES], searches.map(legacySearchToPending), CONFIG.MAX_PENDING_SEARCHES);
        updates[KEYS.PENDING_SUGGESTIONS] = appendCapped(
            stored[KEYS.PENDING_SUGGESTIONS], suggestions, CONFIG.MAX_PENDING_SUGGESTIONS);
    }

    await storeMany(updates);
    await removeKeys(LEGACY_KEYS);
    console.log('Migrated storage to schema version', SCHEMA_VERSION);
}
