import { runTick, ensureScheduled, TICK_ALARM } from "./scheduler.js";

// Listeners must be registered synchronously at the top level so the browser
// can wake this service worker / event page to deliver them.
chrome.runtime.onInstalled.addListener(() => {
  console.log("Installed");
  runTick('installed');
});

chrome.runtime.onStartup.addListener(() => {
  console.log("Startup");
  runTick('startup');
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === TICK_ALARM) {
    runTick('alarm');
  }
});

// React immediately when the user toggles the crawler on or off in the popup.
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && 'generate_dataset' in changes) {
    runTick('toggled');
  }
});

ensureScheduled();
