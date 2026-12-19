import { CONFIG } from "~/config";
import { KEYS, retrieveMany, store, removeKeys } from "~/storage";
import { currentStats } from "~/stats";
import { effectiveIntervalMinutes, isPaused, prefersSavingData } from "~/timing";

const MINUTE_MS = 60 * 1000;
const WATCHED_KEYS = [KEYS.PAUSED_UNTIL, KEYS.INTERVAL_MINUTES, KEYS.LAST_CRAWL_TIME, KEYS.STATS, KEYS.ACTIVITY];

const elements = {
  status: document.querySelector('.status'),
  statusText: document.querySelector('#status-text'),
  statusDetail: document.querySelector('#status-detail'),
  todayResults: document.querySelector('#today-results'),
  todayBlocked: document.querySelector('#today-blocked'),
  todayBlockedPercent: document.querySelector('#today-blocked-percent'),
  totalResults: document.querySelector('#total-results'),
  interval: document.querySelector('#interval'),
  saveDataNote: document.querySelector('#save-data-note'),
  pause: document.querySelector('#pause'),
  resume: document.querySelector('#resume'),
  activity: document.querySelector('#activity'),
};

let state = {};

const formatNumber = (n) => n.toLocaleString();
const formatTime = (timestamp) => new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function formatMinutes(minutes) {
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? '1 hour' : `${hours} hours`;
  }
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

function formatCountdown(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : formatMinutes(Math.round(minutes / 60) * 60);
}

function describeActivity(entry) {
  if (entry.kind === 'upload') {
    return entry.ok
      ? `Sent ${formatNumber(entry.results)} results from ${entry.searches} searches to Mwmbl`
      : `Couldn't send results: ${entry.error}`;
  }
  return entry.ok
    ? `"${entry.query}": ${entry.results} results${entry.engine ? ` (${entry.engine})` : ''}`
    : `"${entry.query}": ${entry.error || 'failed'}`;
}

function renderStatus(now) {
  const paused = isPaused(state.pausedUntil, now);
  elements.status.classList.toggle('paused', paused);
  elements.pause.textContent = paused ? 'Pause 1 more hour' : 'Pause for 1 hour';
  elements.resume.hidden = !paused;

  if (paused) {
    elements.statusText.textContent = `Paused until ${formatTime(state.pausedUntil)}`;
    elements.statusDetail.textContent = 'Nothing is searched while paused.';
    return;
  }

  const intervalMs = effectiveIntervalMinutes(state.intervalMinutes, prefersSavingData()) * MINUTE_MS;
  const nextCrawl = (state.lastCrawlTime || 0) + intervalMs;
  elements.statusText.textContent = 'Helping Mwmbl';
  const lastSearch = (state.activity || []).find(entry => entry.kind === 'search');
  const next = nextCrawl > now ? `Next search in ${formatCountdown(nextCrawl - now)}.` : 'Searching now…';
  elements.statusDetail.textContent = lastSearch ? `${next} Last: ${describeActivity(lastSearch)}` : next;
}

function renderStats(now) {
  const stats = currentStats(state.stats, now);
  elements.todayResults.textContent = formatNumber(stats.today.results);
  const { requests = 0, blocked = 0 } = stats.today;
  elements.todayBlocked.textContent = formatNumber(blocked);
  elements.todayBlockedPercent.hidden = requests === 0;
  elements.todayBlockedPercent.textContent = `(${Math.round(100 * blocked / requests)}% blocked)`;
  elements.totalResults.textContent = formatNumber(stats.total.uploadedResults);
}

function renderActivity() {
  const entries = state.activity || [];
  elements.activity.replaceChildren(...(entries.length > 0 ? entries : [null]).map(entry => {
    const item = document.createElement('li');
    if (!entry) {
      item.classList.add('empty');
      item.textContent = 'Nothing yet.';
      return item;
    }
    item.classList.add(entry.ok ? 'result-good' : 'result-bad');
    const icon = entry.kind === 'upload' ? (entry.ok ? '📤' : '⚠️') : (entry.ok ? '✅' : '❌');
    item.textContent = `${formatTime(entry.time)} ${icon} ${describeActivity(entry)}`;
    item.title = item.textContent;
    return item;
  }));
}

function render() {
  const now = Date.now();
  renderStatus(now);
  renderStats(now);
  renderActivity();
  elements.interval.value = String(state.intervalMinutes);
  elements.saveDataNote.hidden = !(prefersSavingData() && state.intervalMinutes < CONFIG.SAVE_DATA_MIN_INTERVAL_MINUTES);
}

async function load() {
  const stored = await retrieveMany(WATCHED_KEYS);
  state = {
    pausedUntil: stored[KEYS.PAUSED_UNTIL] || null,
    intervalMinutes: stored[KEYS.INTERVAL_MINUTES] || CONFIG.DEFAULT_INTERVAL_MINUTES,
    lastCrawlTime: stored[KEYS.LAST_CRAWL_TIME] || null,
    stats: stored[KEYS.STATS],
    activity: stored[KEYS.ACTIVITY] || [],
  };
  render();
}

for (const minutes of CONFIG.INTERVAL_CHOICES_MINUTES) {
  elements.interval.append(new Option(formatMinutes(minutes), String(minutes)));
}

elements.interval.addEventListener('change', () => store(KEYS.INTERVAL_MINUTES, Number(elements.interval.value)));

elements.pause.addEventListener('click', () => {
  const now = Date.now();
  const from = isPaused(state.pausedUntil, now) ? state.pausedUntil : now;
  return store(KEYS.PAUSED_UNTIL, from + CONFIG.PAUSE_STEP_MS);
});

elements.resume.addEventListener('click', () => removeKeys([KEYS.PAUSED_UNTIL]));

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && WATCHED_KEYS.some(key => key in changes)) {
    load();
  }
});

// Keeps the countdown ticking.
setInterval(() => renderStatus(Date.now()), 1000);

load();
