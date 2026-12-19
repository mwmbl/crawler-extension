/**
 * Local contribution counters shown in the popup.
 */

export function getDateString(now = Date.now()) {
    return new Date(now).toISOString().split('T')[0];
}

export function emptyStats(now = Date.now()) {
    return {
        day: getDateString(now),
        today: { searches: 0, successful: 0, results: 0, requests: 0, blocked: 0 },
        total: { searches: 0, successful: 0, results: 0, uploadedResults: 0, requests: 0, blocked: 0 },
    };
}

/**
 * Stats as of now: today's counters start again on a new (UTC) day.
 */
export function currentStats(stats, now = Date.now()) {
    const base = stats || emptyStats(now);
    if (base.day === getDateString(now)) {
        return base;
    }
    return { ...base, day: getDateString(now), today: emptyStats(now).today };
}

export function recordSearchInStats(stats, resultSet, now = Date.now()) {
    const current = currentStats(stats, now);
    const add = (counts) => ({
        ...counts,
        searches: counts.searches + 1,
        successful: counts.successful + (resultSet.success ? 1 : 0),
        results: counts.results + resultSet.resultCount,
    });
    return { ...current, today: add(current.today), total: add(current.total) };
}

/**
 * Count requests to search instances, and how many an anti-bot check blocked.
 */
export function recordRequestsInStats(stats, { requests, blocked }, now = Date.now()) {
    const current = currentStats(stats, now);
    const add = (counts) => ({
        ...counts,
        requests: (counts.requests ?? 0) + requests,
        blocked: (counts.blocked ?? 0) + blocked,
    });
    return { ...current, today: add(current.today), total: add(current.total) };
}

export function recordUploadInStats(stats, uploadedResults, now = Date.now()) {
    const current = currentStats(stats, now);
    return { ...current, total: { ...current.total, uploadedResults: current.total.uploadedResults + uploadedResults } };
}
