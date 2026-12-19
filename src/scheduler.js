/**
 * Scheduler
 *
 * Event-driven so it works in MV3 service workers and Firefox event pages,
 * which can be unloaded at any moment. Each "tick" loads state from storage,
 * asks the pure decideNextAction() what to do, does it, and repeats until
 * there's nothing to do right now. It then sets a chrome.alarms alarm for when
 * the next action is due; alarms survive the background context being
 * unloaded, in-memory timers don't. All progress is persisted after every
 * action, so the crawler picks up where it left off whenever the browser runs.
 */

import { crawl, upload, migrateStorage } from "./crawler.js";
import { KEYS, PAUSED_INDEFINITELY, retrieveMany } from "./storage.js";
import { CONFIG } from "./config.js";
import { effectiveIntervalMinutes, isPaused, prefersSavingData } from "./timing.js";

export const TICK_ALARM = 'crawler-tick';

export const ACTIONS = {
    CRAWL: 'crawl',
    UPLOAD: 'upload',
    WAIT: 'wait',
    IDLE: 'idle',
};

const MAX_ACTIONS_PER_TICK = 5;
const MINUTE_MS = 60 * 1000;

/**
 * When the pending results should be uploaded: once there's a full batch, once
 * the oldest has waited long enough, or straight away when paused (so pausing
 * doesn't strand what was collected), but never before a failed upload's retry time.
 */
function uploadDueAt(state, paused, config) {
    if (state.pendingSearchCount === 0) {
        return Infinity;
    }
    const readyAt = state.pendingSearchCount >= config.UPLOAD_BATCH_SIZE || paused
        ? 0
        : state.oldestPendingTime + config.UPLOAD_MAX_AGE_MS;
    return Math.max(readyAt, state.uploadRetryAt || 0);
}

function crawlDueAt(state, paused, now, config) {
    if (paused) {
        return state.pausedUntil >= PAUSED_INDEFINITELY ? Infinity : state.pausedUntil;
    }
    if (!state.lastCrawlTime) {
        return 0;
    }
    const intervalMs = effectiveIntervalMinutes(state.intervalMinutes, state.saveData, config) * MINUTE_MS;
    // A last crawl time in the future means the clock went backwards; don't wait for it.
    return Math.min(state.lastCrawlTime, now) + intervalMs;
}

/**
 * Pure decision function: given a snapshot of the scheduler state and the
 * current time, returns the single next action to take. WAIT carries an
 * `until` timestamp; IDLE means nothing is due until the user changes something.
 */
export function decideNextAction(state, now, config = CONFIG) {
    const paused = isPaused(state.pausedUntil, now);
    const uploadAt = uploadDueAt(state, paused, config);
    const crawlAt = crawlDueAt(state, paused, now, config);

    if (now >= uploadAt) {
        return { type: ACTIONS.UPLOAD };
    }
    if (now >= crawlAt) {
        return { type: ACTIONS.CRAWL };
    }
    const until = Math.min(uploadAt, crawlAt);
    return until === Infinity ? { type: ACTIONS.IDLE } : { type: ACTIONS.WAIT, until };
}

export async function loadSchedulerState() {
    const stored = await retrieveMany([
        KEYS.PAUSED_UNTIL, KEYS.INTERVAL_MINUTES, KEYS.LAST_CRAWL_TIME, KEYS.PENDING_SEARCHES, KEYS.UPLOAD_RETRY_AT,
    ]);
    const pendingSearches = stored[KEYS.PENDING_SEARCHES] || [];
    return {
        pausedUntil: stored[KEYS.PAUSED_UNTIL] || null,
        intervalMinutes: stored[KEYS.INTERVAL_MINUTES] || CONFIG.DEFAULT_INTERVAL_MINUTES,
        lastCrawlTime: stored[KEYS.LAST_CRAWL_TIME] || null,
        pendingSearchCount: pendingSearches.length,
        oldestPendingTime: pendingSearches.length > 0 ? pendingSearches[0].timestamp : null,
        uploadRetryAt: stored[KEYS.UPLOAD_RETRY_AT] || null,
        saveData: prefersSavingData(),
    };
}

function scheduleAlarm(when) {
    chrome.alarms.create(TICK_ALARM, { when });
}

// If the background context is unloaded mid-action, this alarm resumes from
// the persisted state. The tick replaces it once it knows when to run next.
function armWatchdog() {
    scheduleAlarm(Date.now() + CONFIG.ERROR_RETRY_MS);
}

function clearAlarm() {
    return new Promise(resolve => chrome.alarms.clear(TICK_ALARM, () => resolve()));
}

let activeTick = null;
let rerunRequested = false;
let migrated = null;

/**
 * Run a scheduler tick unless one is already in progress. If one is, it's
 * re-run once finished so changes made meanwhile (e.g. the user pausing)
 * aren't missed.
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
            migrated = migrated || migrateStorage();
            await migrated;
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

        if (action.type === ACTIONS.IDLE) {
            console.log('Paused, nothing to do until resumed');
            await clearAlarm();
            return;
        }

        if (action.type === ACTIONS.WAIT) {
            scheduleAlarm(action.until);
            return;
        }

        try {
            console.log(`Scheduler action: ${action.type}`);
            await (action.type === ACTIONS.CRAWL ? crawl() : upload());
        } catch (error) {
            console.error(`Error performing scheduler action "${action.type}":`, error);
            scheduleAlarm(Date.now() + CONFIG.ERROR_RETRY_MS);
            return;
        }
    }

    scheduleAlarm(Date.now());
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
