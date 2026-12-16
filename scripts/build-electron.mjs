import { execSync } from 'node:child_process';
import { buildElectronMain } from './build-electron-main.mjs';

execSync('npx vite build', {
  stdio: 'inherit',
  env: {
    ...process.env,
    ELECTRON: 'true',
  },
});

await buildElectronMain();
