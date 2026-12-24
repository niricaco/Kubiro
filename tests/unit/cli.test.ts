import { beforeAll, describe, expect, it } from 'vitest';
import { loadModels, expandInputs } from '../../src/cli/loadModel';
import {
  bcfSummary, clashBcf, countElements, elementDetails, findElement, listElements, quantityRows, runClash, summarize,
} from '../../src/cli/queries';
import { createKubiroTools, handleMcpMessage } from '../../src/cli/mcp';
import { elementGeometry } from '../../src/extensions/host';
import { parseBcfZip } from '../../src/engine/bcf';
import type { LoadedIfcModel } from '../../src/types/bim';

const fx = (f: string) => `tests/fixtures/${f}`;
let models: LoadedIfcModel[];

beforeAll(async () => {
  models = await loadModels([fx('storeys.ifc'), fx('two-boxes.obj'), fx('box.stl')]);
});

describe('CLI model queries', () => {
  it('expands folders to supported files only', () => {
    const files = expandInputs(['tests/fixtures']);
    expect(files.some((f) => f.endsWith('storeys.ifc'))).toBe(true);
    expect(files.some((f) => f.endsWith('.pdf'))).toBe(false);
  });

  it('summarizes every format the same way', () => {
    const s = summarize(models);
    expect(s.map((m) => m.file)).toEqual(['storeys.ifc', 'two-boxes.obj', 'box.stl']);
    expect(s[0].levels.map((l) => l.name)).toEqual(['Level 1', 'Level 2']);
    expect(s[0].bounds?.size[2]).toBeCloseTo(6, 3); // Z-up model coordinates
    expect(s.every((m) => m.elements > 0 && m.categories.length > 0)).toBe(true);
  });

  it('counts and lists with filters', () => {
    expect(countElements(models, 'level', { category: 'wall' }).groups).toEqual([
      { key: 'Level 1', count: 1 },
      { key: 'Level 2', count: 1 },
    ]);
    expect(countElements(models, 'file').total).toBe(5);
    const l = listElements(models, { level: 'level 2' });
    expect(l.total).toBe(1);
    expect(l.elements[0]).toMatchObject({ ref: 'storeys.ifc#' + l.elements[0].id, name: 'Wall B' });
    expect(listElements(models, {}, 2).elements).toHaveLength(2);
    // --bounds: each row gets its box (model coordinates, Z up), so scripts can read where things are
    const b = listElements(models, {}, 1, true).elements[0]!;
    expect(b.bounds).toBeTruthy();
    expect(b.bounds!.max[2]).toBeGreaterThanOrEqual(b.bounds!.min[2]);
    expect(listElements(models, {}, 1).elements[0]).not.toHaveProperty('bounds');
  });

  it('finds elements by GlobalId and by file#id', () => {
    const byGuid = findElement(models, '3YvctVUKr0kugbFTf53O9L');
    expect(byGuid?.el.name).toBe('Wall A');
    const ref = elementDetails(byGuid!.model, byGuid!.el).ref;
    expect(findElement(models, ref)?.el.name).toBe('Wall A');
    expect(findElement(models, 'two-boxes.obj#2')?.el.name).toBe('BoxB');
    expect(findElement(models, 'nope#1')).toBeNull();
  });

  it('filters quantity rows', () => {
    expect(quantityRows(models)).toHaveLength(5);
    const walls = quantityRows(models, { category: 'wall' });
    expect(walls).toHaveLength(2);
    expect(walls[0].volumeM3).toBeCloseTo(3.6, 3);
  });

  it('clash detection: models against each other, and BCF round trip', async () => {
    const r = await runClash(models);
    expect(r.clashes.length).toBeGreaterThan(0);
    expect(r.clashes.every((c) => c.modelAId !== c.modelBId)).toBe(true);
    const topics = parseBcfZip(clashBcf(models, r.clashes));
    expect(topics).toHaveLength(r.clashes.length);
    const s = bcfSummary(topics, models);
    expect(s.every((t) => t.components.length === 2 && t.components.every((c) => c.ref))).toBe(true);
  });

  it('clash BCF topics keep their ids from one export to the next (other BCF tools update, not duplicate)', async () => {
    const r = await runClash(models);
    const a = parseBcfZip(clashBcf(models, r.clashes));
    const b = parseBcfZip(clashBcf(models, r.clashes));
    expect(a.map((t) => t.guid).sort()).toEqual(b.map((t) => t.guid).sort());
    expect(new Set(a.map((t) => t.guid)).size, 'every clash its own id').toBe(a.length);
    expect(a.every((t) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/.test(t.guid))).toBe(true);
  });
});

describe('element geometry for modules (the same for every format)', () => {
  const volume = (g: { positions: Float32Array; index?: Uint32Array }) => {
    const n = g.index ? g.index.length : g.positions.length / 3;
    const p = (i: number) => {
      const k = (g.index ? g.index[i] : i) * 3;
      return [g.positions[k], g.positions[k + 1], g.positions[k + 2]];
    };
    let v = 0;
    for (let t = 0; t < n; t += 3) {
      const [a, b, c] = [p(t), p(t + 1), p(t + 2)];
      v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    return Math.abs(v);
  };
  it('gives every element its triangles in viewer space, inside its own box, for IFC, OBJ and STL', () => {
    for (const m of models) {
      for (const el of m.elements.values()) {
        const g = elementGeometry(el)!;
        expect(g, `${m.fileName} ${el.name}`).not.toBeNull();
        expect(g.positions.length % 9 === 0 || !!g.index).toBe(true);
        const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
        for (let i = 0; i < g.positions.length; i += 3) {
          for (let k = 0; k < 3; k++) {
            box.min[k] = Math.min(box.min[k], g.positions[i + k]);
            box.max[k] = Math.max(box.max[k], g.positions[i + k]);
          }
        }
        const wb = el.worldBox;
        const eps = 1e-3;
        expect(box.min[0]).toBeGreaterThanOrEqual(wb.min.x - eps);
        expect(box.max[0]).toBeLessThanOrEqual(wb.max.x + eps);
        expect(box.min[1]).toBeGreaterThanOrEqual(wb.min.y - eps);
        expect(box.max[1]).toBeLessThanOrEqual(wb.max.y + eps);
        expect(box.min[2]).toBeGreaterThanOrEqual(wb.min.z - eps);
        expect(box.max[2]).toBeLessThanOrEqual(wb.max.z + eps);
      }
    }
  });
  it('gives the volume of a closed solid, a copy that cannot change the model, and null above the triangle limit', () => {
    const stl = models[2];
    const el = [...stl.elements.values()][0];
    const g = elementGeometry(el)!;
    const size = el.worldBox.max.clone().sub(el.worldBox.min);
    expect(volume(g)).toBeCloseTo(size.x * size.y * size.z, 3); // box.stl is a plain box
    const keep = Float32Array.from(g.positions);
    g.positions.fill(0);
    expect(Array.from(elementGeometry(el)!.positions)).toEqual(Array.from(keep));
    expect(elementGeometry(el, 5)).toBeNull(); // 12 triangles
    expect(elementGeometry(el, 12)).not.toBeNull();
    expect(elementGeometry({ ...el, meshes: [] })).toBeNull();
  });
});

describe('MCP server', () => {
  const state = { models: [] as LoadedIfcModel[], files: [] as string[] };
  const tools = createKubiroTools(state, 'en');
  const call = (id: number, name: string, args: Record<string, unknown> = {}) =>
    handleMcpMessage({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, tools, { version: 'test' });

  it('negotiates the protocol version', async () => {
    const r = (await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, tools, { version: 't' })) as {
      result: { protocolVersion: string; capabilities: { tools: unknown } };
    };
    expect(r.result.protocolVersion).toBe('2025-06-18');
    expect(r.result.capabilities.tools).toBeDefined();
    const old = (await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, tools, { version: 't' })) as {
      result: { protocolVersion: string };
    };
    expect(old.result.protocolVersion).toMatch(/^\d{4}-/);
    expect(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, tools, { version: 't' })).toBeNull();
  });

  it('lists tools with JSON schemas and no handler functions', async () => {
    const r = (await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, tools, { version: 't' })) as {
      result: { tools: { name: string; inputSchema: { type: string }; run?: unknown }[] };
    };
    expect(r.result.tools.map((t) => t.name)).toContain('find_clashes');
    expect(r.result.tools.every((t) => t.inputSchema.type === 'object' && t.run === undefined)).toBe(true);
  });

  it('asks for open_models first, then answers questions', async () => {
    const before = (await call(3, 'count_elements')) as { result: { isError: boolean } };
    expect(before.result.isError).toBe(true);
    const open = (await call(4, 'open_models', { paths: [fx('storeys.ifc')] })) as { result: { isError: boolean } };
    expect(open.result.isError).toBe(false);
    const count = (await call(5, 'count_elements', { by: 'level' })) as { result: { structuredContent: { total: number } } };
    expect(count.result.structuredContent.total).toBe(2);
    const el = (await call(6, 'get_element', { ref: '3ZvctVUKr0kugbFTf53O9L' })) as { result: { structuredContent: { name: string } } };
    expect(el.result.structuredContent.name).toBe('Wall B');
    const unknown = (await handleMcpMessage({ jsonrpc: '2.0', id: 7, method: 'nope' }, tools, { version: 't' })) as { error: { code: number } };
    expect(unknown.error.code).toBe(-32601);
  });

  it('never replaces a file that exists unless told to (the tools are marked as not destructive)', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const dir = fs.mkdtempSync(`${os.tmpdir()}/kubiro-mcp-`);
    try {
      await call(30, 'open_models', { paths: [fx('storeys.ifc')] });
      const out = `${dir}/out.stl`;
      const first = (await call(31, 'convert_models', { out_path: out })) as { result: { isError: boolean } };
      expect(first.result.isError, JSON.stringify(first)).toBe(false);
      const marker = fs.readFileSync(out);
      fs.writeFileSync(out, 'my own file');
      const second = (await call(32, 'convert_models', { out_path: out })) as { result: { isError: boolean; content: { text: string }[] } };
      expect(second.result.isError).toBe(true);
      expect(second.result.content[0].text).toMatch(/already exists/);
      expect(fs.readFileSync(out, 'utf8')).toBe('my own file');
      const third = (await call(33, 'convert_models', { out_path: out, overwrite: true })) as { result: { isError: boolean } };
      expect(third.result.isError).toBe(false);
      expect(fs.readFileSync(out).byteLength).toBe(marker.byteLength);
      const csv = `${dir}/c.csv`;
      fs.writeFileSync(csv, 'keep');
      const clash = (await call(34, 'find_clashes', { csv_path: csv })) as { result: { isError: boolean } };
      expect(clash.result.isError).toBe(true);
      expect(fs.readFileSync(csv, 'utf8')).toBe('keep');
      // overwrite: true is honoured for the clash CSV too
      const replaced = (await call(35, 'find_clashes', { csv_path: csv, overwrite: true })) as { result: { isError: boolean } };
      expect(replaced.result.isError, JSON.stringify(replaced)).toBe(false);
      expect(fs.readFileSync(csv, 'utf8')).not.toBe('keep');
      // a refused BCF leaves no new CSV behind
      const bcf = `${dir}/c.bcfzip`;
      fs.writeFileSync(bcf, 'mine');
      const fresh = `${dir}/new.csv`;
      const refused = (await call(36, 'find_clashes', { csv_path: fresh, bcf_path: bcf })) as { result: { isError: boolean } };
      expect(refused.result.isError).toBe(true);
      expect(fs.existsSync(fresh)).toBe(false);
      expect(fs.readFileSync(bcf, 'utf8')).toBe('mine');
      // the quantities tool offers the same switch
      const list = (await handleMcpMessage({ jsonrpc: '2.0', id: 37, method: 'tools/list' }, tools, { version: 't' })) as {
        result: { tools: { name: string; inputSchema: { properties: Record<string, unknown> } }[] };
      };
      for (const name of ['quantities', 'find_clashes', 'convert_models'])
        expect(list.result.tools.find((x) => x.name === name)!.inputSchema.properties, name).toHaveProperty('overwrite');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('answers every tool call with a well-formed result, even with empty or wrong arguments (K-15)', async () => {
    await call(20, 'open_models', { paths: [fx('storeys.ifc')] });
    const list = (await handleMcpMessage({ jsonrpc: '2.0', id: 21, method: 'tools/list' }, tools, { version: 't' })) as {
      result: { tools: { name: string; description: string; inputSchema: { properties?: Record<string, unknown>; required?: string[] } }[] };
    };
    for (const tool of list.result.tools) {
      expect(tool.description.length, `${tool.name} needs a description`).toBeGreaterThan(20);
      for (const r of tool.inputSchema.required ?? []) expect(Object.keys(tool.inputSchema.properties ?? {}), `${tool.name}: required ${r} is declared`).toContain(r);
      for (const args of [{}, { paths: 'not-an-array', ref: 5, limit: 'x', out_path: 7, path: null }]) {
        const res = (await call(22, tool.name, args as Record<string, unknown>)) as { result?: { isError: boolean; content: { type: string; text: string }[] }; error?: unknown };
        // a tool never crashes the server: it answers with a result (isError says whether it worked)
        expect(res.result, `${tool.name} with ${JSON.stringify(args)}`).toBeDefined();
        expect(typeof res.result!.isError).toBe('boolean');
        expect(res.result!.content[0].type).toBe('text');
        expect(res.result!.content[0].text.length).toBeGreaterThan(0);
      }
    }
  });

  it('rejects malformed requests with JSON-RPC errors and keeps ping working', async () => {
    const noMethod = (await handleMcpMessage({ jsonrpc: '2.0', id: 30 }, tools, { version: 't' })) as { error: { code: number } };
    expect(noMethod.error.code).toBe(-32600);
    const unknownTool = (await handleMcpMessage({ jsonrpc: '2.0', id: 31, method: 'tools/call', params: { name: 'nope' } }, tools, { version: 't' })) as { error: { code: number } };
    expect(unknownTool.error.code).toBe(-32602);
    const nullArgs = (await handleMcpMessage({ jsonrpc: '2.0', id: 32, method: 'tools/call', params: { name: 'list_models', arguments: null } }, tools, { version: 't' })) as { result: { isError: boolean } };
    expect(nullArgs.result.isError).toBe(false);
    expect(await handleMcpMessage({ jsonrpc: '2.0', id: 33, method: 'ping' }, tools, { version: 't' })).toEqual({ jsonrpc: '2.0', id: 33, result: {} });
  });
});
