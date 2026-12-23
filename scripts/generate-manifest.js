const fs = require('fs');
const path = require('path');

const { r } = require('./utils');

const MANIFEST_DIR = r('manifest');
const VALID_TARGETS = ['firefox', 'chromium'];

/**
 * Deep-merges an overlay object onto a base object.
 * - Plain objects are merged key by key (recursively).
 * - Arrays are concatenated and de-duplicated, so e.g. "permissions" from the
 *   base manifest and a browser overlay combine instead of one replacing the other.
 * - Any other value in the overlay replaces the base value.
 */
function deepMerge(base, overlay) {
  if (Array.isArray(base) && Array.isArray(overlay)) {
    return [...new Set([...base, ...overlay])];
  }

  if (isPlainObject(base) && isPlainObject(overlay)) {
    const result = { ...base };
    for (const key of Object.keys(overlay)) {
      result[key] = key in result ? deepMerge(result[key], overlay[key]) : overlay[key];
    }
    return result;
  }

  return overlay;
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readManifestFragment(name) {
  const filePath = path.join(MANIFEST_DIR, `${name}.json`);
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

/**
 * Builds the merged manifest.json for the given target browser by combining
 * manifest/base.json with the target-specific overlay (manifest/<target>.json).
 * If `version` is given (CI sets EXTENSION_VERSION for releases), it replaces
 * the version from base.json.
 */
function buildManifest(target, version = process.env.EXTENSION_VERSION) {
  if (!VALID_TARGETS.includes(target)) {
    throw new Error(`Unknown manifest target "${target}". Expected one of: ${VALID_TARGETS.join(', ')}`);
  }

  const base = readManifestFragment('base');
  const overlay = readManifestFragment(target);
  const manifest = deepMerge(base, overlay);

  if (version) {
    // Both Chrome and Firefox require 1-4 dot-separated integers.
    if (!/^\d+(\.\d+){0,3}$/.test(version)) {
      throw new Error(`Invalid extension version "${version}". Expected 1-4 dot-separated integers.`);
    }
    manifest.version = version;
  }

  return manifest;
}

/**
 * The test build talks to a local mock server over plain http, which the
 * https-only host permission doesn't cover, so it also gets that origin.
 */
function addTestServerPermission(manifest, testServer) {
  const pattern = `${new URL(testServer).origin}/*`;
  const key = manifest.manifest_version === 3 ? 'host_permissions' : 'permissions';
  return { ...manifest, [key]: [...(manifest[key] || []), pattern] };
}

/**
 * Builds the manifest for the given target and writes it to <outDir>/manifest.json.
 */
function generateManifest(target, outDir, { testServer } = {}) {
  const built = buildManifest(target);
  const manifest = testServer ? addTestServerPermission(built, testServer) : built;
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

module.exports = { buildManifest, generateManifest, deepMerge, addTestServerPermission };

// Allow running directly for manual inspection, e.g. `node scripts/generate-manifest.js chromium`
if (require.main === module) {
  const target = process.argv[2];
  console.log(JSON.stringify(buildManifest(target), null, 2));
}
