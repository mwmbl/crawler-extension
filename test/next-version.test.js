import { expect, test, describe } from 'vitest'
import { computeNextVersion } from '../scripts/next-version'

describe('computeNextVersion', () => {
  test('starts at patch 0 when there are no tags for the base major.minor', () => {
    expect(computeNextVersion('0.8', [])).toBe('0.8.0');
    expect(computeNextVersion('0.9', ['v0.8.0', 'v0.8.5'])).toBe('0.9.0');
  });

  test('increments the highest patch for the base major.minor, ignoring unrelated tags', () => {
    const tags = ['v0.8.0', 'v0.8.10', 'v0.8.2', 'v1.8.20', 'v0.8.99-rc', 'release-0.8.50'];
    expect(computeNextVersion('0.8', tags)).toBe('0.8.11');
  });

  test('rejects a malformed base version', () => {
    expect(() => computeNextVersion('latest', [])).toThrow(/MAJOR\.MINOR/);
  });
});
