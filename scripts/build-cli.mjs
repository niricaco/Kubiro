// Bundles the command line tools and the MCP server (src/cli) into build/cli/kubiro.mjs for Node 22+,
// with the WASM files next to it. Run: npm run build:cli, then: node build/cli/kubiro.mjs help
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'build/cli');

// WASM files the loaders need at run time (looked up next to the bundle, see src/cli/runtime.ts)
const WASM = [
  'node_modules/web-ifc/web-ifc.wasm',
  'node_modules/web-ifc/web-ifc-mt.wasm',
  'node_modules/web-ifc/web-ifc-node.wasm',
  'node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm',
  'node_modules/laz-perf/lib/laz-perf.wasm',
  'node_modules/occt-import-js/dist/occt-import-js.wasm',
  'src/vendor/rvt/rvt_wasm_bg.wasm',
];

/** Vite `?url` imports (WASM): the file's path next to the bundle. */
const wasmUrlPlugin = {
  name: 'wasm-url',
  setup(b) {
    b.onResolve({ filter: /\?url$/ }, (args) => ({ path: path.basename(args.path.replace(/\?url$/, '')), namespace: 'wasm-url' }));
    b.onLoad({ filter: /.*/, namespace: 'wasm-url' }, (args) => ({
      contents: `import { fileURLToPath } from 'node:url';\nexport default fileURLToPath(new URL(${JSON.stringify('./' + args.path)}, import.meta.url));`,
      loader: 'js',
    }));
  },
};

export async function buildCli() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  let commit = 'local';
  try {
    commit = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim();
  } catch {
    /* not a git checkout */
  }
  fs.rmSync(outDir, { recursive: true, force: true });
  await build({
    entryPoints: [path.join(root, 'src/cli/kubiro.ts')],
    outfile: path.join(outDir, 'kubiro.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    plugins: [wasmUrlPlugin],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __BUILD_COMMIT__: JSON.stringify(commit),
      __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    },
    // CommonJS dependencies (Emscripten glue) expect require / __dirname inside an ES module bundle
    banner: {
      js: [
        '#!/usr/bin/env node',
        "import { createRequire as __kubiroRequire } from 'node:module';",
        "import { fileURLToPath as __kubiroPath } from 'node:url';",
        "import { dirname as __kubiroDir } from 'node:path';",
        'const require = __kubiroRequire(import.meta.url);',
        'const __filename = __kubiroPath(import.meta.url);',
        'const __dirname = __kubiroDir(__filename);',
      ].join('\n'),
    },
    logLevel: 'warning',
    logOverride: { 'empty-import-meta': 'silent', 'commonjs-variable-in-esm': 'silent' },
  });
  for (const f of WASM) fs.copyFileSync(path.join(root, f), path.join(outDir, path.basename(f)));
  fs.chmodSync(path.join(outDir, 'kubiro.mjs'), 0o755);
  console.log(`CLI built: ${path.relative(root, outDir)}/kubiro.mjs (v${pkg.version})`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildCli();
}
