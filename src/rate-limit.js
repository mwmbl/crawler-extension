/**
 * Persisted request budget (see budget.js). Every outbound request goes through
 * takeRequest() or recordRequest(), so the limit holds across crawls and
 * across the background context being unloaded.
 */

import { CONFIG } from "./config.js";
import { hasBudget, recentRequests } from "./budget.js";
import { KEYS, retrieve, store } from "./storage.js";

async function appendRequest(now) {
    const log = recentRequests(await retrieve(KEYS.REQUEST_LOG), now);
    await store(KEYS.REQUEST_LOG, [...log, now]);
}

/**
 * Claim one request from the budget. Returns false, and claims nothing, when
 * the budget is used up; the caller should skip the request.
 */
export async function takeRequest(now = Date.now()) {
    if (!hasBudget(await retrieve(KEYS.REQUEST_LOG), now)) {
        return false;
    }
    await appendRequest(now);
    return true;
}

/**
 * Count a request that must be sent regardless (an upload of data already
 * collected), so it still counts against the budget for everything else.
 */
export const recordRequest = (now = Date.now()) => appendRequest(now);

export const REQUEST_BUDGET_EXHAUSTED = `Request limit reached (${CONFIG.MAX_REQUESTS_PER_WINDOW} per minute)`;
