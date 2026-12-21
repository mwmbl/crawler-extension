import { CONFIG } from "./config.js";

export function isPaused(pausedUntil, now) {
    return Boolean(pausedUntil) && now < pausedUntil;
}

export function effectiveIntervalMinutes(intervalMinutes, saveData, config = CONFIG) {
    const interval = intervalMinutes || config.DEFAULT_INTERVAL_MINUTES;
    return saveData ? Math.max(interval, config.SAVE_DATA_MIN_INTERVAL_MINUTES) : interval;
}

// Chromium only: the user's Data Saver / "reduce data usage" setting.
export function prefersSavingData() {
    return Boolean(globalThis.navigator?.connection?.saveData);
}
