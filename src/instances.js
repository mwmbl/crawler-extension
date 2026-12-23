/**
 * Choosing which SearXNG instance, and which engine on it, to search with.
 *
 * Pure functions only, so they can be unit tested; search.js does the I/O.
 *
 * Most public instances don't have a working Google engine, so forcing
 * `engines=google` made most searches fail. Instead we use searx.space's own
 * measurements: an instance is used only if its test searches mostly succeed,
 * and only with engines that searx.space saw returning results. Each search
 * asks for exactly one engine, so the ranking we record is that engine's
 * ranking and not SearXNG's blend of several.
 */

import { CONFIG } from './config.js';

// The gold rankings are meant to come from established commercial search engines.
// Notably excludes `mwmbl`, which would make us grade ourselves.
export const RANKING_ENGINES = ['google', 'bing', 'duckduckgo', 'brave', 'yahoo', 'qwant', 'startpage', 'mojeek', 'yandex'];
const PREFERRED_ENGINES = ['google'];

// Used when searx.space can't be reached and nothing is cached.
export const FALLBACK_INSTANCES = [
    { url: 'https://search.rhscz.eu/', engines: ['bing'] },
    { url: 'https://searx.ro/', engines: ['duckduckgo'] },
    { url: 'https://search.inetol.net/', engines: ['bing', 'duckduckgo'] },
    { url: 'https://searx.tiekoetter.com/', engines: ['bing', 'yahoo'] },
    { url: 'https://search.pi.vps.pw/', engines: ['duckduckgo', 'yahoo'] },
    { url: 'https://libresearch.space/', engines: ['brave'] },
];

/**
 * Reduce searx.space's instances.json to the instances worth using, best first.
 * @returns {Array<{url: string, engines: string[]}>}
 */
export function selectInstances(instancesJson, minSuccessPercentage = CONFIG.INSTANCE_MIN_SUCCESS_PERCENTAGE) {
    const instances = Object.entries(instancesJson?.instances || {});

    return instances
        .map(([url, instance]) => {
            const search = instance?.timing?.search || {};
            const workingEngines = search.working_engine_names || [];
            return {
                url,
                engines: RANKING_ENGINES.filter(engine => workingEngines.includes(engine)),
                successPercentage: search.success_percentage || 0,
                usable: (url.startsWith('https://') || (CONFIG.ALLOW_HTTP_INSTANCES && url.startsWith('http://'))) &&
                    instance?.http?.status_code === 200 &&
                    (!instance.network_type || instance.network_type === 'normal'),
            };
        })
        .filter(instance => instance.usable &&
            instance.engines.length > 0 &&
            instance.successPercentage >= minSuccessPercentage)
        .sort((a, b) => b.successPercentage - a.successPercentage)
        .map(({ url, engines }) => ({ url, engines }));
}

/**
 * Pick a random instance that isn't cooling down after recent failures.
 * @returns {{url: string, engines: string[]} | null} null if every instance is cooling down
 */
export function pickInstance(instances, health, now, random = Math.random, exclude = []) {
    const available = instances.filter(instance =>
        !exclude.includes(instance.url) &&
        !((health[instance.url]?.cooldownUntil || 0) > now));
    if (available.length === 0) {
        return null;
    }
    return available[Math.floor(random() * available.length)];
}

export function pickEngine(engines, random = Math.random) {
    const preferred = engines.filter(engine => PREFERRED_ENGINES.includes(engine));
    const candidates = preferred.length > 0 ? preferred : engines;
    return candidates[Math.floor(random() * candidates.length)];
}

/**
 * Updated health map after a search: a success clears the instance's record, each
 * consecutive failure doubles how long it's left alone.
 */
export function recordInstanceOutcome(health, url, success, now, config = CONFIG) {
    const updated = { ...health };
    if (success) {
        delete updated[url];
        return updated;
    }
    const failures = (health[url]?.failures || 0) + 1;
    const cooldown = Math.min(config.INSTANCE_COOLDOWN_BASE_MS * 2 ** (failures - 1), config.INSTANCE_COOLDOWN_MAX_MS);
    updated[url] = { failures, cooldownUntil: now + cooldown };
    return updated;
}

/**
 * Updated health map after an instance answered with an anti-bot check. That
 * won't clear up by itself soon, so the instance is left alone for much longer.
 */
export function recordInstanceBlocked(health, url, now, config = CONFIG) {
    return { ...health, [url]: { failures: (health[url]?.failures || 0) + 1, blocked: true, cooldownUntil: now + config.INSTANCE_BLOCKED_COOLDOWN_MS } };
}
