/**
 * Searching via public SearXNG instances.
 */

import { CONFIG } from "./config.js";
import { detectBotWall, isSearxngResultsPage, parseSearchResults } from "./searxng-parser.js";
import { FALLBACK_INSTANCES, pickEngine, pickInstance, recordInstanceBlocked, recordInstanceOutcome, selectInstances } from "./instances.js";
import { KEYS, retrieve, store } from "./storage.js";
import { REQUEST_BUDGET_EXHAUSTED, takeRequest } from "./rate-limit.js";

/**
 * The usable instances, refreshed from searx.space at most once a day.
 */
export async function getInstances(now = Date.now()) {
    const cached = await retrieve(KEYS.INSTANCES);
    if (cached && now - cached.fetchedAt < CONFIG.INSTANCE_LIST_MAX_AGE_MS) {
        return cached.instances;
    }
    if (!await takeRequest()) {
        return cached?.instances || FALLBACK_INSTANCES;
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

// An anti-bot check answered instead of SearXNG. That says nothing about the
// query or engine, so it isn't recorded as a search, but the instance is benched.
class BlockedError extends Error {}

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
    const pageUrl = response.url || searchUrl.toString();
    const html = await response.text().catch(() => '');

    const wall = detectBotWall({ html, status: response.status, url: pageUrl });
    if (wall) {
        throw new BlockedError(`Blocked by an anti-bot check (${wall})`);
    }
    if (!response.ok) {
        throw new InstanceError(response.status === 429 ? 'Rate limited (HTTP 429)' : `HTTP ${response.status}`);
    }

    const results = parseSearchResults(html, pageUrl);
    if (results.length === 0) {
        if (!isSearxngResultsPage(html)) {
            // e.g. a decoy page of generated text that some instances serve to bots.
            throw new BlockedError('Blocked: got a page that isn\'t search results');
        }
        // SearXNG answers 200 with no results when the engine failed.
        throw new InstanceError('No results');
    }
    return results.map(({ title, url, extract, timestamp }) => ({ title, url, extract, timestamp }));
}

/**
 * Search for a query on up to SEARCH_ATTEMPTS_PER_CRAWL different instances,
 * skipping past instances that answer with an anti-bot check. Resolves to
 * `{ resultSet, error }`: a result set in the backend's format (`success` says
 * whether it has results), or a null resultSet and the reason when nothing
 * worth recording happened, e.g. no instance could be reached.
 */
export async function search(query) {
    const instances = await getInstances();
    let health = await retrieve(KEYS.INSTANCE_HEALTH) || {};
    const tried = [];
    let attempts = 0;
    let resultSet = null;
    let lastError = null;
    // Failures are only logged if no instance succeeds, to keep retries quiet.
    const failures = [];
    let succeeded = false;
    let throttled = false;

    while (attempts < CONFIG.SEARCH_ATTEMPTS_PER_CRAWL && tried.length < CONFIG.SEARCH_MAX_INSTANCES_PER_CRAWL) {
        const instance = pickInstance(instances, health, Date.now(), Math.random, tried);
        if (!instance) {
            lastError ??= 'Every search server is resting after recent failures';
            break;
        }
        if (!await takeRequest()) {
            throttled = true;
            lastError ??= REQUEST_BUDGET_EXHAUSTED;
            break;
        }
        tried.push(instance.url);
        const engine = pickEngine(instance.engines);
        const startTime = Date.now();

        try {
            const results = await fetchResults(instance.url, engine, query);
            health = recordInstanceOutcome(health, instance.url, true, Date.now());
            resultSet = buildResultSet(query, instance.url, engine, startTime, results, null);
            succeeded = true;
            console.log(`Search for "${query}" via ${engine} on ${instance.url} succeeded, attempt ${tried.length}/${CONFIG.SEARCH_MAX_INSTANCES_PER_CRAWL}`);
            break;
        } catch (error) {
            failures.push(`Search for "${query}" via ${engine} on ${instance.url} failed, attempt ${tried.length}/${CONFIG.SEARCH_MAX_INSTANCES_PER_CRAWL}: ${error.message}`);
            if (error instanceof BlockedError) {
                health = recordInstanceBlocked(health, instance.url, Date.now());
                lastError = `${error.message} on ${new URL(instance.url).host}`;
                continue;
            }
            attempts++;
            if (error instanceof InstanceError) {
                health = recordInstanceOutcome(health, instance.url, false, Date.now());
                resultSet = buildResultSet(query, instance.url, engine, startTime, [], error.message);
            } else {
                lastError = 'No search server reachable right now';
            }
        }
    }

    if (!succeeded) {
        failures.forEach(failure => console.warn(failure));
    }

    await store(KEYS.INSTANCE_HEALTH, health);
    return { resultSet, throttled: throttled && !resultSet, error: resultSet ? null : lastError || 'No search server reachable right now' };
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
