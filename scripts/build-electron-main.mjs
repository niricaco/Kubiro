// Bundles the Electron main process (electron/*.cjs + electron-updater) into one file,
// so the packaged app needs no node_modules folder.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

export async function buildElectronMain() {
  await build({
    entryPoints: ['electron/main.cjs'],
    outfile: 'build/electron/main.cjs',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    logLevel: 'info',
  });
  // the window's bridge to the OS; it runs sandboxed, so it is a file of its own beside main.cjs
  await build({
    entryPoints: ['electron/preload.cjs'],
    outfile: 'build/electron/preload.cjs',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    logLevel: 'info',
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildElectronMain();
}
