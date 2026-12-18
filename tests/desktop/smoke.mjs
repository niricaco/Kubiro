// Desktop start-up smoke test: the real Electron app starts from the desktop build, shows the main window, opens a
// sample model and shows it. Run after `npm run build:desktop` with Electron installed (see
// .github/workflows/desktop-smoke.yml). On Linux run it under xvfb: `xvfb-run -a node tests/desktop/smoke.mjs`.
import { _electron as electron } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fail = (m) => {
  console.error(`FAIL ${m}`);
  process.exitCode = 1;
};

const app = await electron.launch({
  args: [root, ...(process.platform === 'linux' ? ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] : [])],
  cwd: root,
  timeout: 90_000,
});
try {
  const win = await app.firstWindow({ timeout: 90_000 });
  const errors = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.waitForSelector('input[type=file]', { state: 'attached', timeout: 60_000 });
  console.log('ok   window opened:', await win.title());
  await win.setInputFiles('input[type=file] >> nth=0', path.join(root, 'tests/fixtures/red-box.glb'));
  await win.getByText('red-box.glb').first().waitFor({ timeout: 60_000 });
  console.log('ok   sample model listed');
  const canvases = await win.locator('main canvas').count();
  if (canvases < 1) fail('no 3D canvas on screen');
  else console.log('ok   3D canvas present');
  const version = await app.evaluate(({ app: a }) => a.getVersion());
  console.log('ok   app version', version);
  if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
} catch (e) {
  fail(e instanceof Error ? e.message : String(e));
} finally {
  await app.close().catch(() => undefined);
}
process.exit(process.exitCode ?? 0);
