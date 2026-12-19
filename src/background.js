import { runTick, ensureScheduled, TICK_ALARM } from "./scheduler.js";
import { KEYS } from "./storage.js";

// Listeners must be registered synchronously at the top level so the browser
// can wake this service worker / event page to deliver them.
chrome.runtime.onInstalled.addListener(() => {
  runTick('installed');
});

chrome.runtime.onStartup.addListener(() => {
  runTick('startup');
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === TICK_ALARM) {
    runTick('alarm');
  }
});

// React straight away when the user pauses, resumes or changes the interval in the popup.
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && (KEYS.PAUSED_UNTIL in changes || KEYS.INTERVAL_MINUTES in changes)) {
    runTick('settings-changed');
  }
});

ensureScheduled();
