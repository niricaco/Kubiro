import { defineConfig } from '@playwright/test';

// PW_BROWSER=firefox|webkit runs the suite in that engine (see .github/workflows/e2e-browsers.yml); default Chromium.
const engine = (process.env.PW_BROWSER ?? 'chromium') as 'chromium' | 'firefox' | 'webkit';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: engine === 'firefox' ? 120_000 : 60_000, // software WebGL in Firefox on a CI runner is slow
  retries: 1, // the first test of a cold run can be slow (WASM, service worker)
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1280, height: 800 },
    trace: 'off',
    browserName: engine,
    launchOptions:
      engine === 'chromium'
        ? {
            executablePath: process.env.PW_CHROMIUM_PATH || undefined,
            args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'],
          }
        : engine === 'firefox'
          ? { firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false } }
          : {},
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
