/**
 * Daily Scheduler Module
 *
 * Event-driven replacement for the old infinite-loop scheduler, so it works in
 * MV3 service workers (and Firefox event pages), which can be shut down at any
 * moment. Each "tick" loads all state from storage, asks the pure
 * decideNextAction() what to do, performs that one action, persists the result
 * and repeats until there's nothing to do right now. It then schedules a
 * chrome.alarms alarm for when the next action is due. Alarms survive the
 * background context being unloaded; in-memory timers don't.
 */

import { QueryGenerator, extractSeedTermsFromDataset } from "./queries.js";
import { performSearch } from "./search.js";
import {
    getDateString,
    getNextDayStart,
    initializeNewDay,
    storeDailyQueryDataset,
    getDailyQueryDataset,
    getRandomQuery,
    addSearchResult,
    markDailyComplete,
    isDailyComplete,
    getSearchCount,
    getLastSearchTime,
    packageDataForBackend,
    storeUnsentData,
    hasUnsentData,
    getUnsentData,
    clearUnsentData,
    markUnsentAttempt,
    getLastUnsentAttempt
} from "./data-manager.js";
import { transmitCrawlerData } from "./backend.js";
import { reportProgress } from "./messaging.js";
import { retrieve, store } from "./storage.js";
import { CONFIG } from "./config.js";

export const TICK_ALARM = 'crawler-tick';

export const ACTIONS = {
    DISABLED: 'disabled',
    START_NEW_DAY: 'start-new-day',
    SEND_UNSENT: 'send-unsent',
    GENERATE_DATASET: 'generate-dataset',
    SEARCH: 'search',
    COMPLETE_QUOTA: 'complete-quota',
    WAIT: 'wait',
};

// Safety cap on actions per tick; anything left over continues on the next alarm.
const MAX_ACTIONS_PER_TICK = 20;
const QUERY_GENERATION_STATE_KEY = 'query_generation_state';
const MINUTE_MS = 60 * 1000;

/**
 * Pure decision function: given a snapshot of the scheduler state and the
 * current time, returns the single next action to take. WAIT actions carry an
 * `until` timestamp for when to check again.
 *
 * @param {Object} state - see loadSchedulerState()
 * @param {number} now - current timestamp (ms)
 * @param {Object} config - CONFIG-shaped object
 */
export function decideNextAction(state, now, config = CONFIG) {
    if (!state.enabled) {
        return { type: ACTIONS.DISABLED };
    }

    if (state.currentDate !== getDateString(now)) {
        return { type: ACTIONS.START_NEW_DAY };
    }

    const unsentRetryAt = state.hasUnsentData
        ? (state.lastUnsentAttempt || 0) + config.UNSENT_RETRY_MINUTES * MINUTE_MS
        : Infinity;
    if (now >= unsentRetryAt) {
        return { type: ACTIONS.SEND_UNSENT };
    }

    if (state.dailyComplete) {
        return { type: ACTIONS.WAIT, until: Math.min(getNextDayStart(now), unsentRetryAt) };
    }

    if (state.datasetSize === 0) {
        return { type: ACTIONS.GENERATE_DATASET };
    }

    if (state.searchCount >= config.SEARCHES_PER_DAY) {
        return { type: ACTIONS.COMPLETE_QUOTA };
    }

    const nextSearchAt = state.lastSearchTime
        ? state.lastSearchTime + config.SEARCH_INTERVAL_MINUTES * MINUTE_MS
        : 0;
    if (now >= nextSearchAt) {
        return { type: ACTIONS.SEARCH };
    }

    return { type: ACTIONS.WAIT, until: Math.min(nextSearchAt, unsentRetryAt) };
}

/**
 * Load the snapshot of persisted state that decideNextAction() needs
 */
export async function loadSchedulerState() {
    return {
        enabled: Boolean(await retrieve('generate_dataset')),
        currentDate: await retrieve('current_date'),
        hasUnsentData: await hasUnsentData(),
        lastUnsentAttempt: await getLastUnsentAttempt(),
        dailyComplete: await isDailyComplete(),
        datasetSize: (await getDailyQueryDataset()).length,
        searchCount: await getSearchCount(),
        lastSearchTime: await getLastSearchTime(),
    };
}

function scheduleAlarm(when) {
    chrome.alarms.create(TICK_ALARM, { when });
}

// If the background context is unloaded mid-action, this alarm resumes from the
// persisted state. A tick replaces it once it knows when the next action is due.
function armWatchdog() {
    scheduleAlarm(Date.now() + CONFIG.ERROR_RETRY_MINUTES * MINUTE_MS);
}

function clearAlarm() {
    return new Promise(resolve => chrome.alarms.clear(TICK_ALARM, () => resolve()));
}

let activeTick = null;
let rerunRequested = false;

/**
 * Run a scheduler tick unless one is already in progress. If one is, it's
 * re-run once finished so state changes made meanwhile (e.g. the user
 * toggling the crawler) aren't missed.
 */
export function runTick(reason) {
    if (activeTick) {
        rerunRequested = true;
        // Long actions can outlast the watchdog alarm set at tick start; when it
        // fires mid-tick, re-arm it so a tick evicted later still gets resumed.
        armWatchdog();
        return activeTick;
    }

    activeTick = (async () => {
        try {
            do {
                rerunRequested = false;
                await tick(reason);
            } while (rerunRequested);
        } finally {
            activeTick = null;
        }
    })();
    return activeTick;
}

async function tick(reason) {
    console.log(`Scheduler tick (${reason})`);

    armWatchdog();

    for (let i = 0; i < MAX_ACTIONS_PER_TICK; i++) {
        const action = decideNextAction(await loadSchedulerState(), Date.now());

        if (action.type === ACTIONS.DISABLED) {
            console.log('Crawler is disabled, not scheduling further work');
            await clearAlarm();
            return;
        }

        if (action.type === ACTIONS.WAIT) {
            console.log(`Nothing to do until ${new Date(action.until).toISOString()}`);
            scheduleAlarm(action.until);
            return;
        }

        try {
            console.log(`Scheduler action: ${action.type}`);
            await performAction(action);
        } catch (error) {
            console.error(`Error performing scheduler action "${action.type}":`, error);
            scheduleAlarm(Date.now() + CONFIG.ERROR_RETRY_MINUTES * MINUTE_MS);
            return;
        }
    }

    scheduleAlarm(Date.now());
}

async function performAction(action) {
    switch (action.type) {
        case ACTIONS.START_NEW_DAY:
            await initializeNewDay();
            await reportProgress('new-day', { message: 'New day initialized, starting fresh cycle' });
            break;
        case ACTIONS.SEND_UNSENT:
            await sendUnsentData();
            break;
        case ACTIONS.GENERATE_DATASET:
            await generateDailyQueryDataset();
            break;
        case ACTIONS.SEARCH:
            await performSingleSearch();
            break;
        case ACTIONS.COMPLETE_QUOTA:
            await completeDailyQuota();
            break;
        default:
            throw new Error(`Unknown scheduler action: ${action.type}`);
    }
}

async function sendUnsentData() {
    const unsentData = await getUnsentData();
    await reportProgress('sending-unsent', { message: 'Sending unsent data from previous day' });

    const result = await transmitCrawlerData(unsentData);

    if (result.success) {
        await clearUnsentData();
        console.log('Successfully sent unsent data');
        await reportProgress('unsent-sent', { message: 'Unsent data successfully transmitted' });
    } else {
        await markUnsentAttempt();
        console.warn('Failed to send unsent data, will retry later');
        await reportProgress('unsent-failed', {
            message: 'Failed to send unsent data, will retry later',
            error: result.error
        });
    }
}

/**
 * Generate the daily query dataset. Progress is persisted after every query,
 * so if the background context is unloaded part-way, the next tick resumes
 * where this one left off. Also stops early (keeping progress) if the user
 * disables the crawler.
 */
async function generateDailyQueryDataset() {
    const queryProgressCallback = (progressData) => {
        return reportProgress('query-generation-progress', {
            query: progressData.query,
            current: progressData.current,
            total: progressData.total,
            suggestions: progressData.suggestions.length,
            error: progressData.error?.message
        });
    };

    const savedState = await retrieve(QUERY_GENERATION_STATE_KEY);
    let generator;
    if (savedState) {
        generator = QueryGenerator.fromState(savedState, queryProgressCallback);
        console.log(`Resuming query generation at ${generator.doneQueries.size}/${generator.numQueries}`);
    } else {
        const seedTerms = await retrieve('seed_terms') || CONFIG.DEFAULT_SEED_TERMS;
        const numQueries = await retrieve('num_queries') || CONFIG.DEFAULT_NUM_QUERIES;
        generator = new QueryGenerator(seedTerms, numQueries, queryProgressCallback);
        await reportProgress('generating-dataset', { message: 'Generating daily query dataset...' });
    }

    while (!generator.isComplete()) {
        if (!(await retrieve('generate_dataset'))) {
            console.log('Crawler disabled during query generation, pausing');
            return;
        }
        await generator.step();
        await store(QUERY_GENERATION_STATE_KEY, generator.toState());
    }

    const dataset = generator.dataset;
    await store(QUERY_GENERATION_STATE_KEY, null);

    if (dataset.length === 0) {
        await reportProgress('dataset-error', {
            message: 'Error generating daily query dataset',
            error: 'No suggestions were returned'
        });
        throw new Error('Query generation produced an empty dataset');
    }

    await storeDailyQueryDataset(dataset);
    await updateSeedTermsFromDataset(dataset);

    console.log(`Daily query dataset generated: ${dataset.length} entries`);
    await reportProgress('dataset-complete', {
        message: `Daily query dataset generated with ${dataset.length} entries`,
        datasetSize: dataset.length
    });
}

/**
 * Extract random sample of terms from dataset to use as seed terms for next day
 */
async function updateSeedTermsFromDataset(dataset) {
    const newSeedTerms = extractSeedTermsFromDataset(dataset, 50);

    if (newSeedTerms.length === 0) {
        console.log('No seed terms could be extracted from dataset');
        return;
    }

    await store('seed_terms', newSeedTerms);
    console.log(`Updated seed terms with ${newSeedTerms.length} terms extracted from dataset`);
    await reportProgress('seed-terms-updated', {
        message: `Updated seed terms with ${newSeedTerms.length} terms from dataset`,
        sampleSize: newSeedTerms.length
    });
}

async function performSingleSearch() {
    const query = await getRandomQuery();

    console.log(`Performing search for: "${query}"`);
    await reportProgress('search-start', { query, message: `Searching for: "${query}"` });

    const searchResult = await performSearch(query);
    const searchIndex = await addSearchResult(searchResult);

    console.log(`Search ${searchIndex}/${CONFIG.SEARCHES_PER_DAY} completed for "${query}" - ${searchResult.success ? 'Success' : 'Failed'}`);
    await reportProgress('search-complete', {
        query,
        searchIndex,
        success: searchResult.success,
        resultCount: searchResult.resultCount,
        error: searchResult.error,
        message: `Search ${searchIndex}/${CONFIG.SEARCHES_PER_DAY} completed`
    });
}

/**
 * Package the day's data and send it to the backend. On failure it's kept as
 * unsent data and retried later; the day is marked complete either way.
 */
async function completeDailyQuota() {
    console.log('Daily search quota completed, preparing data for backend...');
    await reportProgress('quota-complete', { message: 'Daily search quota completed, preparing data...' });

    const packagedData = await packageDataForBackend();

    await reportProgress('sending-backend', { message: 'Sending data to backend...' });
    const result = await transmitCrawlerData(packagedData);

    if (result.success) {
        console.log('Successfully sent data to backend');
        await markDailyComplete();
        await reportProgress('backend-success', {
            message: 'Data successfully sent to backend',
            dataSize: result.dataSize,
            duration: result.duration
        });
    } else {
        console.error('Failed to send data to backend:', result.error);
        await storeUnsentData(packagedData);
        await markUnsentAttempt();
        await markDailyComplete();
        await reportProgress('backend-failed', {
            message: 'Failed to send data to backend, stored for later retry',
            error: result.error
        });
    }
}

/**
 * Make sure the scheduler is running after the background context starts for
 * a reason other than an install/startup/alarm event (e.g. the extension was
 * re-enabled, or Firefox reloaded the event page).
 */
export function ensureScheduled() {
    chrome.alarms.get(TICK_ALARM, (alarm) => {
        if (!alarm) {
            runTick('wake');
        }
    });
}
