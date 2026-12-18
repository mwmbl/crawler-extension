import { expect, test, describe } from 'vitest'
import { decideNextAction, ACTIONS } from '../src/scheduler'

const config = { SEARCHES_PER_DAY: 2, SEARCH_INTERVAL_MINUTES: 1, UNSENT_RETRY_MINUTES: 60 };
const MINUTE = 60 * 1000;
const now = Date.UTC(2026, 11, 18, 12, 0, 0);
const nextMidnight = Date.UTC(2026, 11, 19);

const state = (overrides = {}) => ({
  enabled: true,
  currentDate: '2026-12-18',
  hasUnsentData: false,
  lastUnsentAttempt: null,
  dailyComplete: false,
  datasetSize: 100,
  searchCount: 0,
  lastSearchTime: null,
  ...overrides,
});

describe('decideNextAction', () => {
  test('does nothing when disabled, even if work is pending', () => {
    expect(decideNextAction(state({ enabled: false, currentDate: '2026-12-17' }), now, config))
      .toEqual({ type: ACTIONS.DISABLED });
  });

  test('starts a new day when the stored date is stale or missing', () => {
    expect(decideNextAction(state({ currentDate: '2026-12-17' }), now, config).type).toBe(ACTIONS.START_NEW_DAY);
    expect(decideNextAction(state({ currentDate: undefined }), now, config).type).toBe(ACTIONS.START_NEW_DAY);
  });

  test('generates the dataset before searching', () => {
    expect(decideNextAction(state({ datasetSize: 0 }), now, config).type).toBe(ACTIONS.GENERATE_DATASET);
  });

  test('searches immediately at first, then waits for the search interval', () => {
    expect(decideNextAction(state(), now, config).type).toBe(ACTIONS.SEARCH);
    expect(decideNextAction(state({ searchCount: 1, lastSearchTime: now - 10 * 1000 }), now, config))
      .toEqual({ type: ACTIONS.WAIT, until: now + 50 * 1000 });
    expect(decideNextAction(state({ searchCount: 1, lastSearchTime: now - MINUTE }), now, config).type)
      .toBe(ACTIONS.SEARCH);
  });

  test('completes the quota once enough searches are done', () => {
    expect(decideNextAction(state({ searchCount: 2, lastSearchTime: now }), now, config).type)
      .toBe(ACTIONS.COMPLETE_QUOTA);
  });

  test('waits for the next UTC day once the daily cycle is complete', () => {
    expect(decideNextAction(state({ dailyComplete: true }), now, config))
      .toEqual({ type: ACTIONS.WAIT, until: nextMidnight });
  });

  test('sends unsent data right away, then spaces out retries after a failure', () => {
    expect(decideNextAction(state({ hasUnsentData: true }), now, config).type).toBe(ACTIONS.SEND_UNSENT);

    const recentlyFailed = state({ hasUnsentData: true, lastUnsentAttempt: now - 10 * MINUTE, dailyComplete: true });
    expect(decideNextAction(recentlyFailed, now, config))
      .toEqual({ type: ACTIONS.WAIT, until: now + 50 * MINUTE });

    // A pending retry doesn't block today's searches.
    expect(decideNextAction({ ...recentlyFailed, dailyComplete: false }, now, config).type).toBe(ACTIONS.SEARCH);
  });
});
