import { defineConfig } from 'vite'
import { r, isDev, target, testServer, outDir } from './scripts/utils';

// Builds a single extension script (ENTRY env var, currently only 'background')
// as one self-contained file. Firefox's MV2 background scripts are classic
// scripts and can't `import` shared chunks, so each entry gets its own build
// with all dependencies inlined.
const entry = process.env.ENTRY;
const VALID_ENTRIES = ['background'];
if (!VALID_ENTRIES.includes(entry)) {
  throw new Error(`Unknown script ENTRY "${entry}". Expected one of: ${VALID_ENTRIES.join(', ')}`);
}

export default defineConfig(() => ({
  root: r('src'),
  publicDir: false,
  define: {
    __DEV__: isDev,
    __TEST_SERVER__: JSON.stringify(testServer),
  },
  resolve: {
    alias: {
      '~/': `${r('src')}/`,
    },
  },
  base: '/',
  build: {
    outDir,
    emptyOutDir: false,
    minify: false,
    sourcemap: isDev ? 'inline' : false,
    // https://developer.chrome.com/docs/webstore/program_policies/#:~:text=Code%20Readability%20Requirements
    terserOptions: {
      mangle: false,
    },
    rollupOptions: {
      input: {
        [entry]: r(`src/${entry}.js`),
      },
      output: {
        entryFileNames: 'assets/[name].js',
        // Wrap in an IIFE so bundled top-level declarations (e.g. linkedom's
        // `const window`) don't collide with globals in a classic script.
        format: 'iife',
        // Vite 2 splits node_modules into a shared vendor chunk by default
        manualChunks: undefined,
      }
    },
  },
}));
