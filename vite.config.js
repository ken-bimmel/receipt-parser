import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './', // relative URLs: GitHub Pages serves the app from /<repo>/
  test: { include: ['tests/*.test.ts'] }, // Vitest unit tests; tests/e2e and tests/local run separately
  build: {
    rolldownOptions: {
      // MUI marks files 'use client' for server rendering, which means nothing in this app.
      onwarn(warning, warn) { if (warning.code !== 'MODULE_LEVEL_DIRECTIVE') warn(warning); },
    },
  },
  plugins: [
    VitePWA({
      // Our own service worker; the plugin only fills in the list of built files.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      injectRegister: false, // registered in src/main.js
      manifest: false,       // public/manifest.webmanifest
      injectManifest: {
        rollupFormat: 'iife',
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}', 'vendor/fflate/LICENSE'],
        globIgnores: ['vendor/tesseract/**'], // large: cached on first use instead
      },
    }),
  ],
});
