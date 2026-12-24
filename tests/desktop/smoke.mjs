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

// Everything the window says is kept and printed when the test fails: a slow machine and a blank app look the same otherwise.
const log = [];
const note = (kind, text) => log.push(`${new Date().toISOString().slice(11, 23)} ${kind} ${text}`);
const app = await electron.launch({
  args: [
    root,
    ...(process.platform === 'linux' ? ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] : []),
    // The macOS runner has no GPU (Metal/Vulkan fail to start): draw in software, as the Linux run does
    ...(process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : []),
  ],
  cwd: root,
  timeout: 90_000,
});
try {
  const win = await app.firstWindow({ timeout: 90_000 });
  const errors = [];
  win.on('pageerror', (e) => errors.push(e.message));
  win.on('console', (m) => note(`console.${m.type()}`, m.text().slice(0, 300)));
  win.on('pageerror', (e) => note('pageerror', e.message));
  win.on('requestfailed', (r) => note('requestfailed', `${r.url().slice(0, 160)} ${r.failure()?.errorText ?? ''}`));
  win.on('crash', () => note('crash', 'renderer process crashed'));
  app.process().stdout?.on('data', (d) => note('main.stdout', String(d).trim().slice(0, 300)));
  app.process().stderr?.on('data', (d) => note('main.stderr', String(d).trim().slice(0, 300)));
  note('window', `url ${win.url()}`);
  // A machine with no way to create a WebGL context (the macOS test VM) cannot draw anything: there the test checks only
  // what it can, that the packaged app starts and its window opens, and says that drawing was not tested.
  if (process.env.SMOKE_ALLOW_NO_WEBGL === '1') {
    await win.waitForLoadState('domcontentloaded', { timeout: 60_000 });
    const gl = await win.evaluate(() => {
      try {
        return !!document.createElement('canvas').getContext('webgl2');
      } catch {
        return false;
      }
    });
    if (!gl) {
      const title = await win.title();
      // domcontentloaded comes before the app's module has run: wait for the app (or its error screen) to draw into the root
      const rendered = await win
        .waitForFunction(() => (document.getElementById('root')?.childElementCount ?? 0) > 0, undefined, { timeout: 60_000 })
        .then(() => true)
        .catch(() => false);
      if (!title || !rendered) throw new Error(`window opened without the app (title "${title}")`);
      console.log('ok   window opened without WebGL:', title);
      console.log('skip drawing is not tested on this machine (no WebGL context)');
      await app.close().catch(() => undefined);
      process.exit(0);
    }
  }
  await win.waitForSelector('input[type=file]', { state: 'attached', timeout: 60_000 });
  console.log('ok   window opened:', await win.title());
  await win.setInputFiles('input[type=file] >> nth=0', path.join(root, 'tests/fixtures/red-box.glb'));
  await win.getByText('red-box.glb').first().waitFor({ timeout: 60_000 });
  console.log('ok   sample model listed');
  const canvases = await win.locator('main canvas').count();
  if (canvases < 1) fail('no 3D canvas on screen');
  else console.log('ok   3D canvas present');
  // The same window also opens a STEP file (needs the bundled engine) and a PDF (needs the bundled PDF reader): both
  // work from the app's own files, so they must not depend on a network.
  for (const [file, label] of [
    ['box.step', 'STEP'],
    ['plan.pdf', 'PDF'],
  ]) {
    await win.setInputFiles('input[type=file] >> nth=0', path.join(root, 'tests/fixtures', file));
    // the model card, not just the name: a failure message names the file too ("box.step: This file could not be read")
    await win.getByTestId('file-name').filter({ hasText: file }).first().waitFor({ timeout: 90_000 });
    console.log(`ok   ${label} file opened`);
  }
  const version = await app.evaluate(({ app: a }) => a.getVersion());
  console.log('ok   app version', version);
  if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
} catch (e) {
  fail(e instanceof Error ? e.message : String(e));
  try {
    const win = app.windows()[0];
    if (win) {
      const info = await win.evaluate(() => ({
        url: location.href,
        ready: document.readyState,
        text: document.body?.innerText?.slice(0, 300) ?? '',
        children: document.getElementById('root')?.childElementCount ?? -1,
        webgl: (() => {
          try {
            const gl = document.createElement('canvas').getContext('webgl2');
            return gl ? String(gl.getParameter(gl.VERSION)) : 'none';
          } catch (err) {
            return 'error ' + err;
          }
        })(),
      }));
      console.error('window state:', JSON.stringify(info));
    } else console.error('window state: no window');
  } catch (err) {
    console.error('window state unavailable:', err instanceof Error ? err.message : err);
  }
  console.error(`--- window log (${log.length} lines) ---\n${log.slice(-80).join('\n')}`);
} finally {
  await app.close().catch(() => undefined);
}
process.exit(process.exitCode ?? 0);
