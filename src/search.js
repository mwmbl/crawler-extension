/**
 * Searching via public SearXNG instances.
 */

import { CONFIG } from "./config.js";
import { parseSearchResults } from "./searxng-parser.js";
import { FALLBACK_INSTANCES, pickEngine, pickInstance, recordInstanceOutcome, selectInstances } from "./instances.js";
import { KEYS, retrieve, store } from "./storage.js";

/**
 * The usable instances, refreshed from searx.space at most once a day.
 */
export async function getInstances(now = Date.now()) {
    const cached = await retrieve(KEYS.INSTANCES);
    if (cached && now - cached.fetchedAt < CONFIG.INSTANCE_LIST_MAX_AGE_MS) {
        return cached.instances;
    }

    try {
        const response = await fetch(CONFIG.SEARXNG_INSTANCES_URL, {
            headers: { 'Accept': 'application/json' },
            credentials: 'omit',
            signal: AbortSignal.timeout(CONFIG.SEARCH_TIMEOUT_MS),
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const instances = selectInstances(await response.json());
        if (instances.length === 0) {
            throw new Error('searx.space listed no usable instances');
        }
        await store(KEYS.INSTANCES, { fetchedAt: now, instances });
        console.log(`Loaded ${instances.length} SearXNG instances`);
        return instances;
    } catch (error) {
        console.warn('Could not refresh SearXNG instances, using previous list:', error);
        const instances = cached?.instances || FALLBACK_INSTANCES;
        // Try again in a while rather than on every search.
        const fetchedAt = now - CONFIG.INSTANCE_LIST_MAX_AGE_MS + CONFIG.INSTANCE_LIST_RETRY_MS;
        await store(KEYS.INSTANCES, { fetchedAt, instances });
        return instances;
    }
}

// The instance answered, but not with results: a sign the instance is struggling.
// Anything else (network errors, timeouts) may just be the user's own connection.
class InstanceError extends Error {}

async function fetchResults(instanceUrl, engine, query) {
    const searchUrl = new URL('search', instanceUrl);
    searchUrl.searchParams.set('q', query);
    searchUrl.searchParams.set('engines', engine);
    searchUrl.searchParams.set('language', CONFIG.SEARCH_LANGUAGE);

    const response = await fetch(searchUrl.toString(), {
        headers: {
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.5',
        },
        credentials: 'omit',
        signal: AbortSignal.timeout(CONFIG.SEARCH_TIMEOUT_MS),
    });
    if (!response.ok) {
        throw new InstanceError(response.status === 429 ? 'Rate limited (HTTP 429)' : `HTTP ${response.status}`);
    }

    const html = await response.text();
    const results = parseSearchResults(html, response.url || searchUrl.toString());
    if (results.length === 0) {
        // SearXNG answers 200 with no results when the engine failed or a bot check blocked us.
        throw new InstanceError('No results');
    }
    return results.map(({ title, url, extract, timestamp }) => ({ title, url, extract, timestamp }));
}

/**
 * Search for a query, trying up to SEARCH_ATTEMPTS_PER_CRAWL different
 * instances. Resolves to a result set in the backend's format (`success` says
 * whether it has results), or null if no instance could be reached at all, in
 * which case there's nothing worth recording.
 */
export async function search(query) {
    const instances = await getInstances();
    let health = await retrieve(KEYS.INSTANCE_HEALTH) || {};
    const tried = [];
    let resultSet = null;

    for (let attempt = 0; attempt < CONFIG.SEARCH_ATTEMPTS_PER_CRAWL; attempt++) {
        const instance = pickInstance(instances, health, Date.now(), Math.random, tried);
        if (!instance) {
            break;
        }
        tried.push(instance.url);
        const engine = pickEngine(instance.engines);
        const startTime = Date.now();

        try {
            const results = await fetchResults(instance.url, engine, query);
            health = recordInstanceOutcome(health, instance.url, true, Date.now());
            resultSet = buildResultSet(query, instance.url, engine, startTime, results, null);
            break;
        } catch (error) {
            console.warn(`Search for "${query}" via ${engine} on ${instance.url} failed:`, error.message);
            if (error instanceof InstanceError) {
                health = recordInstanceOutcome(health, instance.url, false, Date.now());
                resultSet = buildResultSet(query, instance.url, engine, startTime, [], error.message);
            }
        }
    }

    await store(KEYS.INSTANCE_HEALTH, health);
    return resultSet;
}

function buildResultSet(query, instance, engine, startTime, results, error) {
    return {
        query,
        results,
        timestamp: startTime,
        duration: Date.now() - startTime,
        success: results.length > 0,
        resultCount: results.length,
        engine,
        instance,
        error_message: error,
    };
}
