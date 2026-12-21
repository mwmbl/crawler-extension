import { expect, test, describe } from 'vitest'
import { decideNextAction, ACTIONS } from '../src/scheduler'

const MINUTE = 60 * 1000;
const config = {
  DEFAULT_INTERVAL_MINUTES: 1,
  SAVE_DATA_MIN_INTERVAL_MINUTES: 10,
  UPLOAD_BATCH_SIZE: 10,
  UPLOAD_MAX_AGE_MS: 30 * MINUTE,
  MAX_REQUESTS_PER_WINDOW: 4,
  REQUEST_WINDOW_MS: MINUTE,
  CRAWL_BACKOFF_MAX_MS: 30 * MINUTE,
};
const now = Date.UTC(2026, 11, 18, 12, 0, 0);

const state = (overrides = {}) => ({
  pausedUntil: null,
  intervalMinutes: 2,
  lastCrawlTime: null,
  pendingSearchCount: 0,
  oldestPendingTime: null,
  uploadRetryAt: null,
  saveData: false,
  requestLog: [],
  failedCrawls: 0,
  ...overrides,
});

const decide = (overrides) => decideNextAction(state(overrides), now, config);

describe('decideNextAction', () => {
  test('crawls straight away the first time, then every interval', () => {
    expect(decide({}).type).toBe(ACTIONS.CRAWL);
    expect(decide({ lastCrawlTime: now - 30 * 1000 })).toEqual({ type: ACTIONS.WAIT, until: now + 90 * 1000 });
    expect(decide({ lastCrawlTime: now - 2 * MINUTE }).type).toBe(ACTIONS.CRAWL);
  });

  test('keeps searches at least 10 minutes apart when the browser asks to save data', () => {
    expect(decide({ lastCrawlTime: now - 5 * MINUTE, saveData: true }))
      .toEqual({ type: ACTIONS.WAIT, until: now + 5 * MINUTE });
  });

  test('backs off after crawls that found nothing, up to a cap, and resets after a success', () => {
    const last = now - 2 * MINUTE;
    expect(decide({ lastCrawlTime: last, failedCrawls: 1 })).toEqual({ type: ACTIONS.WAIT, until: last + 4 * MINUTE });
    expect(decide({ lastCrawlTime: last, failedCrawls: 3 })).toEqual({ type: ACTIONS.WAIT, until: last + 16 * MINUTE });
    expect(decide({ lastCrawlTime: last, failedCrawls: 10 })).toEqual({ type: ACTIONS.WAIT, until: last + 30 * MINUTE });
    expect(decide({ lastCrawlTime: last, failedCrawls: 0 }).type).toBe(ACTIONS.CRAWL);
  });

  test('waits for the request budget to free up before crawling', () => {
    const requestLog = [now - 50 * 1000, now - 40 * 1000, now - 30 * 1000, now - 20 * 1000];
    expect(decide({ lastCrawlTime: now - 5 * MINUTE, requestLog }))
      .toEqual({ type: ACTIONS.WAIT, until: now + 10 * 1000 });
    expect(decide({ lastCrawlTime: now - 5 * MINUTE, requestLog: requestLog.slice(1) }).type).toBe(ACTIONS.CRAWL);
  });

  test('does not wait for a last crawl time in the future (clock went backwards)', () => {
    expect(decide({ lastCrawlTime: now + 60 * MINUTE })).toEqual({ type: ACTIONS.WAIT, until: now + 2 * MINUTE });
  });

  test('uploads once a batch is full or the oldest pending result has waited long enough', () => {
    const recent = { lastCrawlTime: now, oldestPendingTime: now - 5 * MINUTE };
    expect(decide({ ...recent, pendingSearchCount: 3 })).toEqual({ type: ACTIONS.WAIT, until: now + 2 * MINUTE });
    expect(decide({ ...recent, pendingSearchCount: 10 }).type).toBe(ACTIONS.UPLOAD);
    expect(decide({ ...recent, pendingSearchCount: 3, oldestPendingTime: now - 30 * MINUTE }).type).toBe(ACTIONS.UPLOAD);
  });

  test('backs off a failed upload without holding up crawling', () => {
    const failed = { pendingSearchCount: 10, oldestPendingTime: now - MINUTE, uploadRetryAt: now + 5 * MINUTE };
    expect(decide(failed).type).toBe(ACTIONS.CRAWL);
    expect(decide({ ...failed, lastCrawlTime: now })).toEqual({ type: ACTIONS.WAIT, until: now + 2 * MINUTE });
    expect(decide({ ...failed, lastCrawlTime: now, uploadRetryAt: now + MINUTE }))
      .toEqual({ type: ACTIONS.WAIT, until: now + MINUTE });
  });

  test('when paused, sends what was collected, then waits until the pause ends', () => {
    const paused = { pausedUntil: now + 60 * MINUTE };
    expect(decide({ ...paused, pendingSearchCount: 1, oldestPendingTime: now }).type).toBe(ACTIONS.UPLOAD);
    expect(decide(paused)).toEqual({ type: ACTIONS.WAIT, until: now + 60 * MINUTE });
    expect(decide({ pausedUntil: now - 1, lastCrawlTime: now - 5 * MINUTE }).type).toBe(ACTIONS.CRAWL);
  });

});
