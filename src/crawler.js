/**
 * The crawler's two actions, crawl (one search) and upload, plus the activity
 * log.
 */

import { CONFIG } from "./config.js";
import { search } from "./search.js";
import { recordRequest, takeRequest } from "./rate-limit.js";
import { addSuggestions, fetchSuggestions, pickRandom, pickSuggestQuery, takeQuery } from "./queries.js";
import { KEYS, getUserId, retrieveMany, store, storeMany } from "./storage.js";
import { currentStats, getDateString, recordSearchInStats, recordUploadInStats } from "./stats.js";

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
    if (!await takeRequest()) {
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
        KEYS.QUERY_POOL, KEYS.TERMS, KEYS.SEARCHED_QUERIES, KEYS.PENDING_SUGGESTIONS, KEYS.STATS, KEYS.FAILED_CRAWLS,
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
    const { resultSet, error, throttled } = await search(query);
    // Consecutive crawls that found nothing make the scheduler back off. Running
    // out of request budget says nothing about the servers, so it doesn't count.
    if (!throttled) {
        await store(KEYS.FAILED_CRAWLS, resultSet?.success ? 0 : (stored[KEYS.FAILED_CRAWLS] || 0) + 1);
    }
    if (!resultSet) {
        // Nothing to record (unreachable, or only anti-bot checks). Keep the query for later.
        console.warn(`Search for "${query}" gave up: ${error}`);
        await store(KEYS.QUERY_POOL, [...pool, query]);
        await logActivity({ kind: 'search', ok: false, query, error });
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
    await recordRequest();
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
