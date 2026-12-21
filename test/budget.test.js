import { expect, test, describe } from 'vitest'
import { backedOffIntervalMs, budgetFreeAt, hasBudget } from '../src/budget'

const config = { MAX_REQUESTS_PER_WINDOW: 2, REQUEST_WINDOW_MS: 60 * 1000, CRAWL_BACKOFF_MAX_MS: 30 * 60 * 1000 };
const now = 1_000_000;

describe('request budget', () => {
  test('allows requests until the window is full, then frees up as the oldest age out', () => {
    expect(hasBudget([], now, config)).toBe(true);
    expect(hasBudget([now - 10_000], now, config)).toBe(true);
    expect(hasBudget([now - 10_000, now - 5_000], now, config)).toBe(false);
    expect(budgetFreeAt([now - 10_000, now - 5_000], now, config)).toBe(now + 50_000);
    // Requests older than the window don't count.
    expect(hasBudget([now - 70_000, now - 65_000, now - 5_000], now, config)).toBe(true);
    expect(budgetFreeAt([], now, config)).toBe(now);
  });
});

describe('crawl backoff', () => {
  test('doubles per failed crawl, capped, and never goes below the interval', () => {
    const minute = 60 * 1000;
    expect([0, 1, 2, 3].map(n => backedOffIntervalMs(minute, n, config))).toEqual([minute, 2 * minute, 4 * minute, 8 * minute]);
    expect(backedOffIntervalMs(minute, 20, config)).toBe(30 * minute);
    expect(backedOffIntervalMs(60 * minute, 3, config)).toBe(60 * minute);
  });
});
