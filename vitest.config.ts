import { defineConfig } from 'vitest/config';

export default defineConfig({
  // build constants that vite.config.ts injects (src/buildInfo.ts): modules that read them can be tested too
  define: {
    __APP_VERSION__: JSON.stringify('test'),
    __BUILD_COMMIT__: JSON.stringify('test'),
    __BUILD_DATE__: JSON.stringify('test'),
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
