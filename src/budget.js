/**
 * A sliding-window budget for outbound requests, so a run of failing servers
 * (e.g. every instance answering with an anti-bot check) can't burn through
 * the user's bandwidth. Pure functions over a list of request timestamps; the
 * list is persisted by the callers.
 */

import { CONFIG } from './config.js';

export function recentRequests(log, now, config = CONFIG) {
    return (log || []).filter(time => time > now - config.REQUEST_WINDOW_MS && time <= now);
}

export function hasBudget(log, now, config = CONFIG) {
    return recentRequests(log, now, config).length < config.MAX_REQUESTS_PER_WINDOW;
}

/**
 * When a request is next allowed: now if there's budget, otherwise when the
 * oldest counted request leaves the window.
 */
export function budgetFreeAt(log, now, config = CONFIG) {
    const recent = recentRequests(log, now, config);
    if (recent.length < config.MAX_REQUESTS_PER_WINDOW) {
        return now;
    }
    const oldestCounted = recent[recent.length - config.MAX_REQUESTS_PER_WINDOW];
    return oldestCounted + config.REQUEST_WINDOW_MS;
}

/**
 * How long to wait before the next crawl after `failures` crawls in a row that
 * found nothing: the interval doubles each time, up to a cap (never below the interval).
 */
export function backedOffIntervalMs(intervalMs, failures, config = CONFIG) {
    const cap = Math.max(intervalMs, config.CRAWL_BACKOFF_MAX_MS);
    return Math.min(intervalMs * 2 ** (failures || 0), cap);
}
