import { expect, test, describe } from 'vitest'
import { buildManifest, deepMerge } from '../scripts/generate-manifest'

describe('deepMerge', () => {
  test('merges plain objects recursively, overlay wins on conflicts', () => {
    const result = deepMerge({ a: 1, nested: { x: 1, y: 2 } }, { b: 2, nested: { y: 3, z: 4 } });
    expect(result).toEqual({ a: 1, b: 2, nested: { x: 1, y: 3, z: 4 } });
  });

  test('unions and de-duplicates arrays instead of replacing them', () => {
    const result = deepMerge({ permissions: ['storage', 'management'] }, { permissions: ['management', 'https://*/'] });
    expect(result.permissions).toEqual(['storage', 'management', 'https://*/']);
  });
});

describe('buildManifest', () => {
  test('firefox manifest keeps manifest_version 2 with a persistent background page', () => {
    const manifest = buildManifest('firefox');
    expect(manifest.manifest_version).toBe(2);
    expect(manifest.background).toEqual({
      scripts: ['./assets/background.js', './assets/worker.js'],
      persistent: true,
    });
    expect(manifest.browser_action).toBeDefined();
    expect(manifest.permissions).toEqual(expect.arrayContaining(['storage', 'management', 'https://*/', 'http://*/']));
  });

  test('chromium manifest uses manifest_version 3 with a single service worker and host_permissions', () => {
    const manifest = buildManifest('chromium');
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background).toEqual({ service_worker: './assets/background.js', type: 'module' });
    expect(manifest.action).toBeDefined();
    expect(manifest.host_permissions).toEqual(['https://*/', 'http://*/']);
    expect(manifest.permissions).not.toContain('https://*/');
  });

  test('throws for an unknown target', () => {
    expect(() => buildManifest('safari')).toThrow(/Unknown manifest target/);
  });
});
