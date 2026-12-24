// Smoke test of the bundled command line tools (build/cli/kubiro.mjs) on the test fixtures:
// every format loads in Node, and each command and the MCP server answer. Run: npm run test:cli
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(root, 'build/cli/kubiro.mjs');
const fx = (f) => path.join(root, 'tests/fixtures', f);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kubiro-cli-'));
let failed = 0;

function run(args, input) {
  const r = spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 180_000 });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? `\n     ${String(detail).slice(0, 600)}` : ''}`);
  if (!ok) failed++;
}

// every fixture the CLI supports loads (PDF stays in the app; the synthetic RVT has no geometry on purpose)
for (const f of fs.readdirSync(path.join(root, 'tests/fixtures')).sort()) {
  if (/\.(pdf)$/i.test(f) || f === 'synthetic-2024.rvt') continue;
  const r = run(['info', fx(f), '--json', '--quiet']);
  let els = -1;
  try {
    els = JSON.parse(r.out)[0].elements;
  } catch {
    /* reported below */
  }
  check(`info ${f}`, r.code === 0 && els > 0, r.err || r.out);
}

const rvt = run(['info', fx('synthetic-2024.rvt'), '--quiet']);
check('rvt without geometry fails cleanly', rvt.code === 1 && /no geometry/.test(rvt.err), rvt.err);

const cnt = run(['count', fx('storeys.ifc'), '--by', 'level', '--json', '--quiet']);
check('count by level', cnt.code === 0 && JSON.parse(cnt.out).groups.length === 2, cnt.out + cnt.err);

const lst = run(['list', fx('storeys.ifc'), '--level', 'level 2', '--json', '--quiet']);
check('list --level', lst.code === 0 && JSON.parse(lst.out).elements[0]?.name === 'Wall B', lst.out + lst.err);

const props = run(['props', fx('storeys.ifc'), '--ref', '3YvctVUKr0kugbFTf53O9L', '--json', '--quiet']);
check('props by GlobalId', props.code === 0 && JSON.parse(props.out).name === 'Wall A', props.out + props.err);

const qto = run(['qto', fx('storeys.ifc'), '-l', 'hu', '--quiet']);
check('qto csv (hu)', qto.code === 0 && qto.out.split('\r\n').length === 3 && qto.out.includes(';"3,6";'), qto.out + qto.err);

// FreeCAD document: only the shown objects, named by label, grouped, in metres with Y up (plate 1200x1200x200 mm + post 600x1200x800 mm at x=1300 mm)
const fc = run(['list', fx('two-parts.FCStd'), '--json', '--quiet']);
let fcEls = [];
try {
  fcEls = JSON.parse(fc.out).elements;
} catch {
  /* reported below */
}
check('FreeCAD document: shown objects by label and group', fc.code === 0 && fcEls.map((e) => `${e.name}/${e.level}`).join(',') === 'Base plate/3D Model,Post & beam/Frame', fc.out + fc.err);
const fcInfo = run(['info', fx('two-parts.FCStd'), '--json', '--quiet']);
check('FreeCAD document: size in metres', fcInfo.code === 0 && /1\.9/.test(JSON.stringify(JSON.parse(fcInfo.out)[0])), fcInfo.out + fcInfo.err);

const bcf = path.join(tmp, 'c.bcfzip');
const csv = path.join(tmp, 'c.csv');
const clash = run(['clash', fx('two-boxes.obj'), fx('two-boxes.3mf'), '-o', csv, '--bcf', bcf, '--quiet']);
check('clash -> csv + bcf', clash.code === 0 && fs.readFileSync(csv, 'utf8').split('\r\n').length === 3 && fs.statSync(bcf).size > 0, clash.err);
const rb = run(['bcf', bcf, fx('two-boxes.obj'), fx('two-boxes.3mf'), '--json', '--quiet']);
check('bcf read back, elements resolved', rb.code === 0 && JSON.parse(rb.out).every((t) => t.components.length === 2 && t.components.every((c) => c.ref)), rb.out + rb.err);

for (const [input, out] of [['layers.dxf', 'a.glb'], ['box.step', 'b.obj'], ['storeys.ifc', 'c.stl'], ['room.las', 'd.gltf']]) {
  const o = path.join(tmp, out);
  const r = run(['convert', fx(input), '-o', o, '--quiet']);
  const ok = r.code === 0 && fs.existsSync(o) && fs.statSync(o).size > 100;
  check(`convert ${input} -> ${out}`, ok && (!out.endsWith('.glb') || fs.readFileSync(o).subarray(0, 4).toString() === 'glTF'), r.err);
}

const rep = path.join(tmp, 'report');
const r2 = run(['report', fx('storeys.ifc'), fx('two-boxes.obj'), '-o', rep, '--quiet']);
check('report folder', r2.code === 0 && ['report.md', 'summary.json', 'quantities.csv', 'clashes.csv', 'clashes.json', 'clashes.bcfzip'].every((f) => fs.existsSync(path.join(rep, f))), r2.err);

const bad = run(['info', path.join(root, 'tests/fixtures'), '--quiet']);
check('folder batch skips unreadable files (exit 3)', bad.code === 3 && /storeys\.ifc/.test(bad.out), bad.err);

const usage = run(['clash']);
check('usage error exit 2', usage.code === 2, usage.err);

const typo = run(['infoo', fx('storeys.ifc')]);
check('a mistyped command is named and a fix suggested (exit 2)', typo.code === 2 && /did you mean "info"/.test(typo.err), typo.err);
const missing = run(['info', path.join(tmp, 'nope.ifc')]);
check('a missing file says so (exit 1)', missing.code === 1 && /not found/i.test(missing.err), missing.err);

// MCP server over stdio
const msgs = [
  { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } } },
  { jsonrpc: '2.0', method: 'notifications/initialized' },
  { jsonrpc: '2.0', id: 2, method: 'tools/list' },
  { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'open_models', arguments: { paths: [fx('storeys.ifc'), fx('box.stl')] } } },
  { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'count_elements', arguments: { by: 'level', category: 'wall' } } },
  { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'find_clashes', arguments: {} } },
];
const mcp = run(['mcp'], msgs.map((m) => JSON.stringify(m)).join('\n') + '\n');
const replies = new Map(
  mcp.out.trim().split('\n').filter(Boolean).map((l) => {
    const j = JSON.parse(l);
    return [j.id, j];
  }),
);
check('mcp initialize', replies.get(1)?.result?.serverInfo?.name === 'kubiro', mcp.out + mcp.err);
check('mcp tools/list', (replies.get(2)?.result?.tools?.length ?? 0) >= 8, mcp.out);
check('mcp open_models', replies.get(3)?.result?.isError === false, JSON.stringify(replies.get(3)));
check('mcp count_elements', replies.get(4)?.result?.structuredContent?.total === 2, JSON.stringify(replies.get(4)));
check('mcp find_clashes', typeof replies.get(5)?.result?.structuredContent?.count === 'number', JSON.stringify(replies.get(5)));
check('mcp stdout is protocol only', mcp.out.trim().split('\n').every((l) => l.startsWith('{"jsonrpc"')), mcp.out);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall CLI checks passed');
process.exit(failed ? 1 : 0);
