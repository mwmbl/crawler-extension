import { expect, test, describe } from 'vitest'
import { appendCapped, isRetryableStatus, uploadRetryDelay } from '../src/crawler'

describe('uploads', () => {
  test('retries server and network errors but drops data the server rejects', () => {
    expect([undefined, 500, 503, 408, 429].every(isRetryableStatus)).toBe(true);
    expect([400, 413, 422].some(isRetryableStatus)).toBe(false);
  });

  test('backs off exponentially up to a cap', () => {
    const config = { UPLOAD_RETRY_BASE_MS: 5, UPLOAD_RETRY_MAX_MS: 30 };
    expect([1, 2, 3, 4, 5].map(n => uploadRetryDelay(n, config))).toEqual([5, 10, 20, 30, 30]);
  });

  test('keeps only the newest items when the pending list overflows', () => {
    expect(appendCapped([1, 2], [3, 4], 3)).toEqual([2, 3, 4]);
    expect(appendCapped(undefined, [1], 3)).toEqual([1]);
  });
});
