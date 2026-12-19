/**
 * Background <-> popup messaging and the persistent event history the popup
 * displays. All runtime messages sent by the extension go through here.
 */

import { retrieve, store } from "./storage.js";

export const MESSAGE_TYPES = {
    QUERY_GENERATED: 'finish-query-generation',
    SEARCH_FINISHED: 'finish-search',
    CRAWLER_PROGRESS: 'crawler-progress',
};

const EVENT_HISTORY_KEY = 'event_history';
const EVENT_HISTORY_LIMIT = 50;

/**
 * Sends a message to any open extension page (e.g. the popup). Resolves
 * without error when nothing is listening, which is the normal case whenever
 * the popup is closed.
 */
export function sendToPopup(message) {
    return new Promise(resolve => {
        chrome.runtime.sendMessage(message, () => {
            // Reading lastError marks it as handled ("Receiving end does not exist").
            void chrome.runtime.lastError;
            resolve();
        });
    });
}

async function addEventToHistory(eventItem) {
    const eventHistory = await retrieve(EVENT_HISTORY_KEY) || [];
    eventHistory.unshift(eventItem);
    await store(EVENT_HISTORY_KEY, eventHistory.slice(0, EVENT_HISTORY_LIMIT));
}

/**
 * Converts a scheduler progress update into the popup's message format,
 * sends it, and records displayable events in the persistent history.
 */
export async function reportProgress(type, data) {
    const timestamp = Date.now();
    let eventItem = null;

    try {
        switch (type) {
            case 'query-generation-progress':
                eventItem = {
                    query: data.query,
                    timestamp,
                    status: data.error ? null : (data.suggestions > 0 ? 200 : 404),
                    suggestions: new Array(data.suggestions).fill('suggestion'), // Placeholder
                    error: data.error ? { name: 'QueryError', message: String(data.error) } : null
                };
                await sendToPopup({
                    type: MESSAGE_TYPES.QUERY_GENERATED,
                    item: eventItem,
                    progress: {
                        current: data.current,
                        total: data.total,
                        totalSuggestions: data.suggestions,
                        totalTerms: 0,
                        totalDatasetEntries: 0
                    }
                });
                break;

            case 'search-complete':
                eventItem = {
                    query: data.query,
                    timestamp,
                    status: data.success ? 200 : 500,
                    searchIndex: data.searchIndex,
                    resultCount: data.resultCount,
                    error: data.error || null
                };
                await sendToPopup({ type: MESSAGE_TYPES.SEARCH_FINISHED, item: eventItem });
                break;

            case 'dataset-complete':
                break;

            default:
                await sendToPopup({
                    type: MESSAGE_TYPES.CRAWLER_PROGRESS,
                    progressType: type,
                    data,
                    timestamp
                });
        }

        if (eventItem) {
            await addEventToHistory(eventItem);
        }
    } catch (error) {
        console.error('Error reporting progress:', error);
    }
}
