import { expect, test, describe } from 'vitest'
import { currentStats, recordSearchInStats, recordUploadInStats } from '../src/stats'

const day1 = Date.UTC(2026, 11, 18, 23, 0);
const day2 = Date.UTC(2026, 11, 19, 1, 0);

describe('stats', () => {
  test('counts searches and results for today and all time, restarting today each UTC day', () => {
    let stats = recordSearchInStats(undefined, { success: true, resultCount: 10 }, day1);
    stats = recordSearchInStats(stats, { success: false, resultCount: 0 }, day1);
    expect(stats.today).toEqual({ searches: 2, successful: 1, results: 10 });

    stats = recordUploadInStats(stats, 10, day2);
    expect(currentStats(stats, day2).today).toEqual({ searches: 0, successful: 0, results: 0 });
    expect(stats.total).toEqual({ searches: 2, successful: 1, results: 10, uploadedResults: 10 });
  });
});
