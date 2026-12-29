import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

/**
 * Text recognition files (tesseract.js worker, its WebAssembly core and the English model) are served from our own
 * origin, so a drawing never has to leave the browser to be read. They are loaded only when needed (see scaleOcr.ts)
 * and are not part of the install-time cache.
 */
const OCR_FILES: Record<string, string> = {
  'ocr/worker.min.js': 'node_modules/tesseract.js/dist/worker.min.js',
  'ocr/core/tesseract-core-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
  'ocr/core/tesseract-core-simd-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'ocr/lang/eng.traineddata.gz': 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
};
const ocrAssets = (base: string) => ({
  name: 'kubiro-ocr-assets',
  configureServer(server: { middlewares: { use: (fn: (req: { url?: string }, res: { setHeader: (k: string, v: string) => void; end: (b: Buffer) => void; statusCode: number }, next: () => void) => void) => void } }) {
    server.middlewares.use((req, res, next) => {
      const url = (req.url ?? '').split('?')[0].replace(base === './' ? '' : base.replace(/\/$/, ''), '').replace(/^\//, '');
      const src = OCR_FILES[url];
      if (!src) return next();
      res.setHeader('Content-Type', url.endsWith('.js') ? 'text/javascript' : 'application/gzip');
      res.end(fs.readFileSync(path.resolve(src)));
    });
  },
  generateBundle(this: { emitFile: (f: { type: 'asset'; fileName: string; source: Buffer }) => void }) {
    for (const [name, src] of Object.entries(OCR_FILES)) {
      this.emitFile({ type: 'asset', fileName: name, source: fs.readFileSync(path.resolve(src)) });
    }
  },
});

// the folder the build writes to (the copy plugin below follows --outDir)
let outDirResolved = "";

export default defineConfig(() => {
  const isElectron = process.env.ELECTRON === 'true';
  const basePath = isElectron ? './' : (process.env.VITE_BASE_PATH || '/');

  // Build info shown in the header and the About panel (see src/buildInfo.ts).
  const pkg = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8'));
  let commit = process.env.GITHUB_SHA?.slice(0, 7) || '';
  if (!commit) {
    try {
      commit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      commit = 'dev';
    }
  }
  const buildDate = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Budapest' }).slice(0, 16);

  return {
    base: basePath,
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __BUILD_COMMIT__: JSON.stringify(commit || 'dev'),
      __BUILD_DATE__: JSON.stringify(buildDate),
      __HAS_SERVICE_WORKER__: JSON.stringify(!isElectron),
    },
    worker: { format: 'es' as const },
    plugins: [
      react(),
      ocrAssets(basePath),
      tailwindcss(),
      VitePWA({
        disable: isElectron,
        registerType: 'autoUpdate',
        // src/main.tsx registers the service worker: not in a Kubiro shown inside another site
        injectRegister: false as const,
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'wasm/web-ifc.wasm'],
        manifest: {
          id: basePath,
          name: 'Kubiro — 3D BIM Viewer',
          short_name: 'Kubiro',
          description:
            'Cross-platform 3D IFC viewer with WASD navigation, precise measurement, layer control and multi-file clash detection.',
          theme_color: '#0E1116',
          background_color: '#0F2342',
          display: 'standalone',
          start_url: basePath,
          scope: basePath,
          icons: [
            {
              src: `${basePath}pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${basePath}pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${basePath}pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm,mjs,woff,woff2}'],
          // The 8 MB LibreDWG WASM (DWG/DXF import) is cached on first use instead of at install time.
          globIgnores: ['**/libredwg-web-*.wasm', '**/occt-import-js-*.wasm', '**/rvt_wasm_bg-*.wasm', '**/ocr/**'],
          // New builds take over at once and old caches are removed, so a reload always gets the latest version.
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          // Page loads go to the network first (the precached index.html would otherwise serve old builds).
          // The last copy is kept for offline use.
          navigateFallback: null,
          // Stop the precache route from answering "/" with the old index.html; navigations reach the rule below.
          directoryIndex: '__no_directory_index__',
          runtimeCaching: [
            {
              urlPattern: ({ request }) => request.mode === 'navigate',
              handler: 'NetworkFirst',
              options: {
                cacheName: 'pages',
                networkTimeoutSeconds: 4,
                // Offline, even on the very first visit: serve the precached index.html.
                precacheFallback: { fallbackURL: 'index.html' },
                expiration: { maxEntries: 10 },
              },
            },
            {
              urlPattern: /occt-import-js-.*\.wasm$/i,
              handler: 'CacheFirst',
              options: { cacheName: 'occt-wasm', expiration: { maxEntries: 2 } },
            },
            {
              urlPattern: /rvt_wasm_bg-.*\.wasm$/i,
              handler: 'CacheFirst',
              options: { cacheName: 'rvt-wasm', expiration: { maxEntries: 2 } },
            },
            {
              urlPattern: /\/ocr\/.*(\.js|\.gz)$/i,
              handler: 'CacheFirst',
              options: { cacheName: 'ocr-files', expiration: { maxEntries: 8 } },
            },
            {
              urlPattern: /libredwg-web-.*\.wasm$/i,
              handler: 'CacheFirst',
              options: { cacheName: 'libredwg-wasm', expiration: { maxEntries: 2 } },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        configResolved(config): void {
          outDirResolved = path.resolve(config.root, config.build.outDir);
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = outDirResolved || path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
