import { expect, test, describe } from 'vitest'
import { currentStats, recordRequestsInStats, recordSearchInStats, recordUploadInStats } from '../src/stats'

const day1 = Date.UTC(2026, 11, 18, 23, 0);
const day2 = Date.UTC(2026, 11, 19, 1, 0);

describe('stats', () => {
  test('counts searches and results for today and all time, restarting today each UTC day', () => {
    let stats = recordSearchInStats(undefined, { success: true, resultCount: 10 }, day1);
    stats = recordSearchInStats(stats, { success: false, resultCount: 0 }, day1);
    expect(stats.today).toEqual({ searches: 2, successful: 1, results: 10, requests: 0, blocked: 0 });

    stats = recordUploadInStats(stats, 10, day2);
    expect(currentStats(stats, day2).today).toEqual({ searches: 0, successful: 0, results: 0, requests: 0, blocked: 0 });
    expect(stats.total).toEqual({ searches: 2, successful: 1, results: 10, uploadedResults: 10, requests: 0, blocked: 0 });
  });

  test('counts requests and blocked requests, including in stats saved before they were tracked', () => {
    const old = { day: '2026-12-18', today: { searches: 1, successful: 1, results: 5 }, total: { searches: 1, successful: 1, results: 5, uploadedResults: 0 } };
    const stats = recordRequestsInStats(old, { requests: 3, blocked: 2 }, day1);
    expect(stats.today).toMatchObject({ requests: 3, blocked: 2 });
    expect(stats.total).toMatchObject({ requests: 3, blocked: 2 });
  });
});
