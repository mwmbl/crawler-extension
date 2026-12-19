import { dirname, relative } from 'path'
import { defineConfig,  } from 'vite'
import { r, port, isDev, target } from './scripts/utils';
import { generateManifest } from './scripts/generate-manifest';

export default defineConfig(({ command }) => ({
  root: r('src'),
  publicDir: r('public'),
  define: {
    __DEV__: isDev,
  },
  resolve: {
    alias: {
      '~/': `${r('src')}/`,
    },
  },
  base: '/',
  server: {
    port,
    hmr: {
      host: 'localhost',
    },
  },
  plugins: [
    // Generates dist/<target>/manifest.json by merging manifest/base.json with
    // manifest/<target>.json (TARGET env var, default 'firefox'). Runs after the
    // public dir has been copied so it's not overwritten.
    {
      name: 'generate-manifest',
      apply: 'build',
      closeBundle() {
        generateManifest(target, r('dist', target));
      },
    },
  ],
  build: {
    outDir: r('dist', target),
    // In watch mode (`npm run dev`) the script builds write to the same dir concurrently.
    emptyOutDir: !process.argv.includes('--watch'),
    minify: false,
    sourcemap: isDev ? 'inline' : false,
    // https://developer.chrome.com/docs/webstore/program_policies/#:~:text=Code%20Readability%20Requirements
    terserOptions: {
      mangle: false,
    },
    rollupOptions: {
      // background.js and content.js are built separately as self-contained
      // scripts by vite.config.script.js.
      input: {
        popup: r('src/popup/index.html')
      },
      output: {
        entryFileNames: 'assets/[name].js',
      }
    },
  },
}));
