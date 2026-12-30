// Kubiro command line tools: the browser app's loaders and checks, without a browser.
// Usage: kubiro <command> [options] <files or folders...>   (kubiro help)
import { setupNodeRuntime } from './runtime';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { LoadedIfcModel } from '../types/bim';
import type { Language } from '../i18n/LanguageContext';
import { parseBcfZip } from '../engine/bcf';
import { CLI_EXTENSIONS, expandInputs, loadModels } from './loadModel';
import {
  bcfSummary, clashBcf, clashCsv, clashJson, countElements, elementDetails, findElement, listElements, quantitiesCsv,
  quantityRows, quantityTotals, runClash, summarize, type CountBy, type ElementFilter,
} from './queries';
import { CONVERT_TARGETS, convertModels, type ConvertTarget } from './convert';
import { runMcpServer } from './mcp';

declare const __APP_VERSION__: string;
const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

const HELP = `Kubiro ${VERSION} command line tools (AGPL-3.0) - https://kubiro.app

Usage: kubiro <command> [options] <files or folders...>

Commands:
  info     <models...>             Summary: format, element count, levels, categories, size
  list     <models...>             List elements (filter with -c, --level, --file, -q)
  count    <models...>             Count elements --by category|level|file|category+level
  props    <models...> --ref R     All properties of one element (R = file#id or IFC GlobalId)
  qto      <models...>             Quantity take-off CSV (length, width, height, area, volume)
  clash    <models...>             Clash detection; every model against every other by default
  bcf      <file.bcfzip> [models]  Read a BCF file (topics, comments, referenced elements)
  convert  <models...> -o out.glb  Convert to glb, gltf, obj, stl or ply
  report   <models...> -o dir      Batch: summary, QTO, clashes (CSV, JSON, BCF) into one folder
  mcp      [models...]             Run the MCP server (stdio) for AI assistants
  formats                          Supported input formats

A folder stands for every supported file in it (-r: also sub-folders). Files given together share one origin,
exactly as when they are opened together in the app.

Options:
  -o, --out <path>          Output file (folder for report). Without it CSV/JSON goes to stdout
      --json                Machine-readable JSON output
  -l, --lang <en|hu>        Language of CSV headers and labels (hu: ";" separated, decimal comma)
  -r, --recursive           Include sub-folders
  -c, --category <text>     Filter: category / IFC type / layer (substring, e.g. "wall")
      --level <text>        Filter: level / storey name (substring)
      --file <text>         Filter: file name (substring)
  -q, --query <query>       Filter: property search, e.g. 'FireRating=REI60 "load bearing"'
      --limit <n>           Max rows for list (default 200) and clash results shown
      --bounds              list: add each element's box (model coordinates, metres, Z-up) to --json
      --by <key>            count: category (default), level, file, category+level
      --ref <ref>           props: element reference
      --tolerance <mm>      clash: ignore penetrations below this (default 0)
      --clearance <mm>      clash: also report elements closer than this (default 0 = off)
      --rules <file.json>   clash: clash rules (groups / disciplines) exported from the app
      --within              clash: also test elements of the same model against each other
      --bcf <file.bcfzip>   clash: also write the clashes as BCF topics
      --bcf-version <v>     2.1 (default) or 3.0
      --author <name>       BCF author (default "Kubiro CLI")
      --quiet               No progress messages on stderr
  -h, --help                This help
  -v, --version             Version

Examples:
  kubiro info model.ifc
  kubiro count arch.ifc --by category+level
  kubiro list arch.ifc -c door --level "Level 2"
  kubiro clash structure.ifc mep.ifc sprinkler.ifc --tolerance 10 -o clashes.csv --bcf clashes.bcfzip
  kubiro qto ./models -r -l hu -o quantities.csv
  kubiro convert plan.dwg -o plan.glb
  kubiro report ./incoming -o ./reports/2026-12-17
`;

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', short: 'o' },
    json: { type: 'boolean' },
    bounds: { type: 'boolean' },
    lang: { type: 'string', short: 'l' },
    recursive: { type: 'boolean', short: 'r' },
    category: { type: 'string', short: 'c' },
    level: { type: 'string' },
    file: { type: 'string' },
    query: { type: 'string', short: 'q' },
    limit: { type: 'string' },
    by: { type: 'string' },
    ref: { type: 'string' },
    tolerance: { type: 'string' },
    clearance: { type: 'string' },
    rules: { type: 'string' },
    within: { type: 'boolean' },
    bcf: { type: 'string' },
    'bcf-version': { type: 'string' },
    author: { type: 'string' },
    quiet: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
    version: { type: 'boolean', short: 'v' },
  },
});

const lang: Language = opt.lang === 'hu' ? 'hu' : 'en';
const log = (msg: string) => {
  if (!opt.quiet) process.stderr.write(`${msg}\n`);
};

class UsageError extends Error {}

const COMMANDS = ['info', 'list', 'count', 'props', 'qto', 'clash', 'bcf', 'convert', 'report', 'formats', 'mcp', 'help'];

/** The closest command name when the typed one is a likely typo (edit distance <= 2). */
function suggestCommand(cmd: string): string | undefined {
  const dist = (a: string, b: string) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  };
  const best = COMMANDS.map((c) => [c, dist(cmd.toLowerCase(), c)] as const).sort((x, y) => x[1] - y[1])[0];
  return best && best[1] <= 2 ? best[0] : undefined;
}

/** Files that could not be read in a batch (skipped); the exit code is 3 when there were any. */
let failedFiles = 0;

function num(v: string | undefined, name: string, def: number): number {
  if (v === undefined) return def;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new UsageError(`--${name} must be a non-negative number`);
  return n;
}

function filterFromOptions(): ElementFilter {
  return { category: opt.category, level: opt.level, file: opt.file, query: opt.query };
}

async function load(inputs: string[]): Promise<LoadedIfcModel[]> {
  if (inputs.length === 0) throw new UsageError('No model files given');
  return loadModels(inputs, {
    recursive: opt.recursive,
    lang,
    onFile: (f) => log(`Loading ${f}`),
    onNotice: (n) => log(`  note: ${n}`),
    onError: (f, m) => {
      failedFiles++;
      log(`  skipped ${f}: ${m}`);
    },
  });
}

/** Writes to the file, or to stdout (waits until a pipe has taken it all: the process exits right after). */
function write(text: string | Uint8Array, file?: string): Promise<void> {
  if (file) {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    fs.writeFileSync(file, text);
    log(`Wrote ${file}`);
    return Promise.resolve();
  }
  const data = typeof text === 'string' ? (text.endsWith('\n') ? text : `${text}\n`) : Buffer.from(text);
  return new Promise((resolve) => process.stdout.write(data, () => resolve()));
}

const json = (v: unknown) => JSON.stringify(v, null, 2);

/** Plain-text table (left aligned, numbers right aligned). */
function table(rows: (string | number)[][], header: string[]): string {
  const all = [header, ...rows.map((r) => r.map(String))];
  const w = header.map((_, i) => Math.min(60, Math.max(...all.map((r) => String(r[i] ?? '').length))));
  const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  return all
    .map((r, ri) => {
      const line = r.map((c, i) => {
        const s = cut(String(c ?? ''), w[i]);
        return typeof rows[ri - 1]?.[i] === 'number' ? s.padStart(w[i]) : s.padEnd(w[i]);
      });
      return ri === 0 ? `${line.join('  ')}\n${w.map((n) => '-'.repeat(n)).join('  ')}` : line.join('  ');
    })
    .join('\n');
}

async function cmdInfo(inputs: string[]) {
  const s = summarize(await load(inputs), lang);
  if (opt.json) return write(json(s), opt.out);
  const out: string[] = [];
  for (const m of s) {
    const b = m.bounds;
    out.push(`${m.file}  [${m.format}]  ${(m.fileSizeBytes / 1048576).toFixed(1)} MB`);
    out.push(`  elements: ${m.elements}   triangles: ${m.triangles}`);
    if (b) out.push(`  size (x × y × z): ${b.size.map((v) => v.toFixed(2)).join(' × ')} m`);
    if (m.levels.length) out.push(`  levels: ${m.levels.map((l) => `${l.name} (${l.elevation} m, ${l.elements})`).join(', ')}`);
    if (m.georef) out.push(`  georeference: ${m.georef.crs ?? '?'}  E ${m.georef.eastings}  N ${m.georef.northings}  H ${m.georef.height}`);
    out.push(table(m.categories.map((c) => [c.category, c.label, c.elements]), ['Category', 'Label', 'Elements']).replace(/^/gm, '  '));
    out.push('');
  }
  return write(out.join('\n'), opt.out);
}

async function cmdList(inputs: string[]) {
  const r = listElements(await load(inputs), filterFromOptions(), num(opt.limit, 'limit', 200), opt.bounds === true);
  if (opt.json) return write(json(r), opt.out);
  return write(
    `${table(r.elements.map((e) => [e.ref, e.category, e.name, e.level, e.globalId]), ['Ref', 'Category', 'Name', 'Level', 'GlobalId'])}\n${r.elements.length} of ${r.total} elements`,
    opt.out,
  );
}

async function cmdCount(inputs: string[]) {
  const by = (opt.by ?? 'category') as CountBy;
  if (!['category', 'level', 'file', 'category+level'].includes(by)) throw new UsageError('--by must be category, level, file or category+level');
  const r = countElements(await load(inputs), by, filterFromOptions());
  if (opt.json) return write(json(r), opt.out);
  return write(`${table(r.groups.map((g) => [g.key, g.count]), [by, 'Count'])}\nTotal: ${r.total}`, opt.out);
}

async function cmdProps(inputs: string[]) {
  if (!opt.ref) throw new UsageError('props needs --ref <file#id | GlobalId>');
  const models = await load(inputs);
  const hit = findElement(models, opt.ref);
  if (!hit) throw new Error(`Element not found: ${opt.ref}`);
  const d = elementDetails(hit.model, hit.el);
  if (opt.json) return write(json(d), opt.out);
  const lines = [`${d.ref}  ${d.category}  "${d.name}"`, `  level: ${d.level || '-'}   GlobalId: ${d.globalId || '-'}`];
  if (d.bounds) lines.push(`  bounds: [${d.bounds.min.join(', ')}] - [${d.bounds.max.join(', ')}]  size ${d.bounds.size.join(' × ')} m`);
  if (d.type?.name) lines.push(`  type: ${d.type.name}`);
  if (d.materials) lines.push(`  materials: ${d.materials.join(', ')}`);
  for (const ps of [...d.propertySets, ...(d.type?.propertySets ?? []).map((s) => ({ ...s, name: `${s.name} (type)` }))]) {
    lines.push(`  ${ps.name}`);
    for (const [k, v] of Object.entries(ps.properties)) lines.push(`    ${k}: ${v}`);
  }
  return write(lines.join('\n'), opt.out);
}

async function cmdQto(inputs: string[]) {
  const rows = quantityRows(await load(inputs), filterFromOptions());
  if (opt.json) return write(json({ totals: quantityTotals(rows), rows }), opt.out);
  if (!opt.out) log(`${rows.length} rows`);
  return write(quantitiesCsv(rows, lang), opt.out);
}

async function cmdClash(inputs: string[]) {
  const models = await load(inputs);
  const rules = opt.rules ? fs.readFileSync(opt.rules, 'utf8') : undefined;
  log(`Checking ${models.reduce((n, m) => n + m.elements.size, 0)} elements in ${models.length} model(s)...`);
  const t0 = Date.now();
  const r = await runClash(models, {
    toleranceMm: num(opt.tolerance, 'tolerance', 0),
    clearanceMm: num(opt.clearance, 'clearance', 0),
    rules,
    withinModel: opt.within,
  });
  log(`${r.clashes.length} clash(es) in ${((Date.now() - t0) / 1000).toFixed(1)} s${r.truncated ? ` (stopped at ${r.limit})` : ''}`);
  if (r.partialPairs) log(`${r.partialPairs} pair(s) of elements are too detailed to be checked fully`);
  if (opt.bcf) {
    const v = opt['bcf-version'] === '3.0' ? '3.0' : '2.1';
    await write(clashBcf(models, r.clashes, v, opt.author, lang), opt.bcf);
  }
  const asJson = opt.json || opt.out?.toLowerCase().endsWith('.json');
  if (asJson) return write(json({ count: r.clashes.length, truncated: r.truncated, partialPairs: r.partialPairs, clashes: r.clashes.map((c) => clashJson(models, c)) }), opt.out);
  if (opt.out) return write(clashCsv(r.clashes, lang), opt.out);
  const limit = num(opt.limit, 'limit', 50);
  return write(
    `${table(
      r.clashes.slice(0, limit).map((c) => [c.index, c.severity, Math.round(c.penetrationMm * 10) / 10, `${c.modelAName}#${c.elementAExpressID}`, c.elementAName, `${c.modelBName}#${c.elementBExpressID}`, c.elementBName, c.storeyName]),
      ['#', 'Type', 'mm', 'A', 'A name', 'B', 'B name', 'Level'],
    )}\n${Math.min(limit, r.clashes.length)} of ${r.clashes.length} shown (-o clashes.csv / --json for all)`,
  );
}

async function cmdBcf(inputs: string[]) {
  const [bcfFile, ...modelInputs] = inputs;
  if (!bcfFile) throw new UsageError('bcf needs a .bcfzip file');
  const topics = parseBcfZip(new Uint8Array(fs.readFileSync(bcfFile)));
  const models = modelInputs.length ? await load(modelInputs) : [];
  const s = bcfSummary(topics, models);
  if (opt.json) return write(json(s), opt.out);
  return write(
    `${table(
      s.map((t) => [t.title, t.status, t.priority, t.author, t.comments.length, t.components.map((c) => c.ref || c.ifcGuid || c.authoringToolId).join(' ')]),
      ['Title', 'Status', 'Priority', 'Author', 'Comments', 'Elements'],
    )}\n${s.length} topic(s)`,
    opt.out,
  );
}

async function cmdConvert(inputs: string[]) {
  if (!opt.out) throw new UsageError('convert needs -o <file.glb|gltf|obj|stl|ply>');
  const target = path.extname(opt.out).slice(1).toLowerCase() as ConvertTarget;
  if (!CONVERT_TARGETS.includes(target)) throw new UsageError(`Output must end in ${CONVERT_TARGETS.map((t) => '.' + t).join(', ')}`);
  const models = await load(inputs);
  const r = await convertModels(models, target);
  log(`${r.meshes} mesh(es), ${r.lines} line set(s), ${r.points} point set(s)`);
  return write(r.data, opt.out);
}

async function cmdReport(inputs: string[]) {
  if (!opt.out) throw new UsageError('report needs -o <folder>');
  const dir = opt.out;
  fs.mkdirSync(dir, { recursive: true });
  const models = await load(inputs);
  const summary = summarize(models, lang);
  fs.writeFileSync(path.join(dir, 'summary.json'), json(summary));
  const rows = quantityRows(models);
  fs.writeFileSync(path.join(dir, 'quantities.csv'), quantitiesCsv(rows, lang));
  const r = await runClash(models, {
    toleranceMm: num(opt.tolerance, 'tolerance', 0),
    clearanceMm: num(opt.clearance, 'clearance', 0),
    rules: opt.rules ? fs.readFileSync(opt.rules, 'utf8') : undefined,
    withinModel: opt.within,
  });
  fs.writeFileSync(path.join(dir, 'clashes.csv'), clashCsv(r.clashes, lang));
  fs.writeFileSync(path.join(dir, 'clashes.json'), json({ count: r.clashes.length, truncated: r.truncated, partialPairs: r.partialPairs, clashes: r.clashes.map((c) => clashJson(models, c)) }));
  fs.writeFileSync(path.join(dir, 'clashes.bcfzip'), clashBcf(models, r.clashes, opt['bcf-version'] === '3.0' ? '3.0' : '2.1', opt.author, lang));
  const md = [
    `# Kubiro report`,
    '',
    `Generated ${new Date().toISOString()} by Kubiro ${VERSION}.`,
    '',
    '| File | Format | Elements | Levels |',
    '| --- | --- | ---: | ---: |',
    ...summary.map((m) => `| ${m.file} | ${m.format} | ${m.elements} | ${m.levels.length} |`),
    '',
    `Clashes: **${r.clashes.length}**${r.truncated ? ` (stopped at ${r.limit})` : ''}${r.partialPairs ? `, ${r.partialPairs} pair(s) not fully checked` : ''} (clashes.csv, clashes.json, clashes.bcfzip)`,
    '',
    `Quantity rows: ${rows.length} (quantities.csv)`,
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'report.md'), md);
  if (opt.json) await write(json({ dir, models: summary.length, quantityRows: rows.length, clashes: r.clashes.length }));
  else log(`Report written to ${dir}: report.md, summary.json, quantities.csv, clashes.csv/json/bcfzip`);
}

async function main() {
  const [cmd, ...rest] = positionals;
  if (opt.version) return write(VERSION);
  if (!cmd || cmd === 'help' || opt.help) return write(HELP);
  setupNodeRuntime();
  // stdout carries only the command's output (CSV / JSON pipes); loader chatter goes to stderr, or nowhere with --quiet
  const toErr = (...a: unknown[]) => log(a.map(String).join(' '));
  console.log = toErr;
  console.info = toErr;
  console.warn = toErr;
  console.debug = toErr;
  switch (cmd) {
    case 'info': return cmdInfo(rest);
    case 'list': return cmdList(rest);
    case 'count': return cmdCount(rest);
    case 'props': return cmdProps(rest);
    case 'qto': return cmdQto(rest);
    case 'clash': return cmdClash(rest);
    case 'bcf': return cmdBcf(rest);
    case 'convert': return cmdConvert(rest);
    case 'report': return cmdReport(rest);
    case 'formats': return write(opt.json ? json(CLI_EXTENSIONS) : CLI_EXTENSIONS.map((e) => `.${e}`).join(' '));
    case 'mcp': {
      // validate the inputs up front: a typo should fail here, not inside the AI client
      if (rest.length) expandInputs(rest, opt.recursive);
      return runMcpServer({ inputs: rest, recursive: opt.recursive, lang, version: VERSION });
    }
    default:
      {
        const s = suggestCommand(cmd);
        throw new UsageError(`Unknown command: ${cmd}${s ? ` (did you mean "${s}"?)` : ''}`);
      }
  }
}

main().then(
  () => {
    // the mcp server keeps running on stdin; everything else is done (WASM runtimes keep handles open)
    if (positionals[0] !== 'mcp') process.exit(failedFiles > 0 ? 3 : 0);
  },
  (err) => {
    process.stderr.write(`kubiro: ${err instanceof Error ? err.message : String(err)}\n`);
    if (err instanceof UsageError) process.stderr.write(`Run "kubiro help" for usage.\n`);
    process.exit(err instanceof UsageError ? 2 : 1);
  },
);
