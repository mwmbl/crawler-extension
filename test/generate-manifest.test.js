import { expect, test, describe } from 'vitest'
import { buildManifest, deepMerge, addTestServerPermission } from '../scripts/generate-manifest'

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
  test('firefox manifest keeps manifest_version 2 with a non-persistent event page', () => {
    const manifest = buildManifest('firefox');
    expect(manifest.manifest_version).toBe(2);
    expect(manifest.background).toEqual({
      scripts: ['./assets/background.js'],
      persistent: false,
    });
    expect(manifest.browser_action).toBeDefined();
    expect(manifest.permissions).toEqual(['storage', 'alarms', 'https://*/']);
  });

  test('firefox manifest keeps the AMO add-on id and is marked compatible with Firefox for Android', () => {
    const settings = buildManifest('firefox').browser_specific_settings;
    expect(settings.gecko.id).toBe('{53f57a68-a73e-4b31-ba0c-97cf722602ae}');
    expect(settings.gecko_android).toEqual({ strict_min_version: '142.0' });
  });

  test('chromium manifest uses manifest_version 3 with a single service worker and host_permissions', () => {
    const manifest = buildManifest('chromium');
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background).toEqual({ service_worker: './assets/background.js', type: 'module' });
    expect(manifest.action).toBeDefined();
    expect(manifest.host_permissions).toEqual(['https://*/']);
    expect(manifest.permissions).toEqual(['storage', 'alarms']);
  });

  test('throws for an unknown target', () => {
    expect(() => buildManifest('safari')).toThrow(/Unknown manifest target/);
  });

  test('overrides the version when one is given, and rejects invalid versions', () => {
    expect(buildManifest('chromium', '0.8.3').version).toBe('0.8.3');
    expect(() => buildManifest('firefox', '0.8.3-beta')).toThrow(/Invalid extension version/);
  });
});

describe('addTestServerPermission', () => {
  test('gives the MV3 build host access to the mock server', () => {
    const manifest = addTestServerPermission(buildManifest('chromium'), 'http://127.0.0.1:8737');
    expect(manifest.host_permissions).toEqual(['https://*/', 'http://127.0.0.1:8737/*']);
  });

  test('gives the MV2 build host access to the mock server', () => {
    const manifest = addTestServerPermission(buildManifest('firefox'), 'http://127.0.0.1:8737');
    expect(manifest.permissions).toEqual(['storage', 'alarms', 'https://*/', 'http://127.0.0.1:8737/*']);
  });

  test('release manifests have no test server permission', () => {
    expect(JSON.stringify(buildManifest('chromium'))).not.toContain('127.0.0.1');
    expect(JSON.stringify(buildManifest('firefox'))).not.toContain('127.0.0.1');
  });
});
