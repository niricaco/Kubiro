// Build info injected by vite.config.ts `define` at build time.
declare const __APP_VERSION__: string;
declare const __BUILD_COMMIT__: string;
declare const __BUILD_DATE__: string;

export const buildLabel = `v${__APP_VERSION__} · ${__BUILD_COMMIT__} · ${__BUILD_DATE__}`;
export const appVersion = __APP_VERSION__;
