/**
 * The pool of queries to search for, grown a little at a time from Google
 * Suggest: each crawl makes at most one Suggest request, and only when the pool
 * is running low. Suggestions are realistic queries that people search for,
 * and their words become terms for later Suggest requests, so the pool drifts
 * across topics over time.
 */

import { CONFIG } from './config.js';

export function pickRandom(items, random = Math.random) {
    return items[Math.floor(random() * items.length)];
}

/**
 * A Suggest query made from a random term: either the whole term or its first
 * two letters, which brings in topics unrelated to the term.
 */
export function pickSuggestQuery(terms, random = Math.random) {
    const term = pickRandom(terms, random);
    const query = random() < 0.5 ? term : term.substring(0, 2);
    return { term, query };
}

export function wordsOf(suggestion) {
    return suggestion.toLowerCase().split(/\s+/).filter(word => word.length > 1);
}

function addCapped(list, additions, max, random) {
    const merged = [...new Set([...list, ...additions])];
    while (merged.length > max) {
        merged.splice(Math.floor(random() * merged.length), 1);
    }
    return merged;
}

/**
 * The query pool and term list after adding a batch of suggestions. Queries
 * searched recently aren't added again. Both stay bounded by randomly evicting
 * entries.
 */
export function addSuggestions({ pool, terms, searchedQueries }, suggestions, config = CONFIG, random = Math.random) {
    const searched = new Set(searchedQueries);
    const newQueries = suggestions.map(s => s.trim()).filter(s => s && !searched.has(s));
    return {
        pool: addCapped(pool, newQueries, config.QUERY_POOL_MAX, random),
        terms: addCapped(terms, suggestions.flatMap(wordsOf), config.TERMS_MAX, random),
    };
}

/**
 * Removes and returns a random query from the pool.
 */
export function takeQuery(pool, random = Math.random) {
    const remaining = [...pool];
    const [query] = remaining.splice(Math.floor(random() * remaining.length), 1);
    return { query, pool: remaining };
}

export async function fetchSuggestions(query) {
    const url = `${CONFIG.GOOGLE_SUGGEST_ENDPOINT}?client=chrome&q=${encodeURIComponent(query)}&hl=en&gl=gb`;
    const response = await fetch(url, {
        credentials: 'omit',
        headers: { 'Accept-Language': 'en-GB,en;q=0.9' },
        signal: AbortSignal.timeout(CONFIG.SUGGEST_TIMEOUT_MS),
    });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    // The response is ["query", ["suggestion1", "suggestion2", ...], ...]
    const data = JSON.parse(await response.text());
    return (data[1] || []).filter(suggestion => typeof suggestion === 'string');
}
