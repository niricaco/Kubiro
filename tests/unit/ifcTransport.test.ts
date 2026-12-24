import { describe, expect, it } from 'vitest';
import { getIfcApi, inlineIfcTransport, parseIfcFile, type IfcExtractTransport } from '../../src/engine/ifcParser';
import { extractIfc, type IfcExtractMessage } from '../../src/engine/ifcExtract';
import { buildSampleIfcModels } from '../../src/engine/sampleIfcModels';
import type { LoadedIfcModel } from '../../src/types/bim';

/**
 * A transport that behaves like the web worker: every message is copied the way postMessage copies it, with the
 * listed buffers moved (the sender loses them), and it arrives in a later task.
 */
function workerLikeTransport(log: IfcExtractMessage['type'][] = []): IfcExtractTransport {
  return {
    start(request, onMessage) {
      let answer!: (ids: number[] | null) => void;
      const answered = new Promise<number[] | null>((resolve) => (answer = resolve));
      void (async () => {
        const api = await getIfcApi();
        const own = structuredClone(request);
        await extractIfc(api, own, {
          post(message, transfer) {
            const copy = structuredClone(message, { transfer: transfer ?? [] });
            log.push(copy.type);
            setTimeout(() => onMessage(copy), 0);
          },
          enginePropertiesFor: () => answered,
        });
      })();
      return { answer: (ids) => answer(ids === null ? null : structuredClone(ids)), stop() {} };
    },
  };
}

/** What a user can see of a loaded model, without ids that differ from load to load. */
function picture(model: LoadedIfcModel) {
  return {
    schema: model.schema,
    elementCount: model.elementCount,
    triangleCount: model.triangleCount,
    types: model.types,
    storeys: model.storeys,
    georef: model.georef,
    north: model.north,
    spatial: model.spatial,
    box: [...model.worldBox.min.toArray(), ...model.worldBox.max.toArray()].map((v) => Math.round(v * 1e4) / 1e4),
    batches: model.batches.map((b) => [b.isTransparent, b.instanceToExpressId.size]),
    elements: [...model.elements.values()]
      .sort((a, b) => a.expressID - b.expressID)
      .map((e) => ({
        id: e.expressID,
        type: e.ifcType,
        name: e.name,
        guid: e.globalId,
        storey: e.storeyName,
        round: e.roundSides,
        pieces: e.meshes.length,
        instances: e.renderInstances.map((r) => [r.baseColorHex, r.hasOwnColor]),
        box: [...e.worldBox.min.toArray(), ...e.worldBox.max.toArray()].map((v) => Math.round(v * 1e4) / 1e4),
        props: e.propertySets,
      })),
  };
}

describe('IFC engine behind messages (the web worker path)', () => {
  it('gives the same model through copied messages as in the calling thread', async () => {
    for (const s of buildSampleIfcModels()) {
      const inline = await parseIfcFile(s.buffer, s.fileName, 0, null, false, undefined, 'en', { transport: 'inline' });
      const log: IfcExtractMessage['type'][] = [];
      const bytesBefore = s.buffer.byteLength;
      const viaMessages = await parseIfcFile(s.buffer, s.fileName, 0, null, false, undefined, 'en', { transport: workerLikeTransport(log) });
      expect(picture(viaMessages.model)).toEqual(picture(inline.model));
      expect(viaMessages.modelOffset.toArray()).toEqual(inline.modelOffset.toArray());
      expect(inline.model.elementCount).toBeGreaterThan(0);
      // the page keeps its file
      expect(s.buffer.byteLength).toBe(bytesBefore);
      expect(log[0]).toBe('meta');
      expect(log.filter((m) => m === 'geometry').length).toBeGreaterThan(0);
      expect(log.slice(-2)).toEqual(['geometryDone', 'done']);
    }
  });

  it('when the file text cannot be trusted, names and property sets come from the engine through the messages', async () => {
    const s = buildSampleIfcModels()[0];
    const reference = await parseIfcFile(s.buffer, s.fileName, 0, null, false, undefined, 'en', { transport: 'inline' });
    // a second copy of a line in a comment-free place: the text index finds one line more than the engine keeps
    const text = new TextDecoder().decode(s.buffer);
    const firstLine = /#(\d+)=IFCDIRECTION\([^;]*;/.exec(text)!;
    const doubled = new TextEncoder().encode(text.replace(firstLine[0], `${firstLine[0]}\n${firstLine[0]}`));
    const log: IfcExtractMessage['type'][] = [];
    const { model } = await parseIfcFile(doubled, s.fileName, 0, null, false, undefined, 'en', { transport: workerLikeTransport(log) });
    expect(log).toContain('engineProperties');
    const names = (m: LoadedIfcModel) => [...m.elements.values()].map((e) => [e.expressID, e.ifcType, e.name, e.globalId, e.propertySets.length]).sort();
    expect(names(model)).toEqual(names(reference.model));
  });

  it('a file the engine cannot open fails with the message that names the file, and progress never goes back', async () => {
    const s = buildSampleIfcModels()[0];
    const seen: number[] = [];
    await parseIfcFile(s.buffer, s.fileName, 0, null, false, (p) => seen.push(p.percent), 'en', { transport: workerLikeTransport() });
    expect(seen.length).toBeGreaterThan(5);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));

    const failing: IfcExtractTransport = {
      start(_request, onMessage) {
        setTimeout(() => onMessage({ type: 'error', reason: 'open', message: 'x' }), 0);
        return { answer() {}, stop() {} };
      },
    };
    await expect(parseIfcFile(s.buffer, 'broken.ifc', 0, null, false, undefined, 'en', { transport: failing })).rejects.toThrow(/broken\.ifc/);
  });

  it('an engine that dies half way rejects instead of waiting for ever', async () => {
    const s = buildSampleIfcModels()[0];
    let stopped = false;
    const dying: IfcExtractTransport = {
      start(request, onMessage) {
        const inner = inlineIfcTransport.start(request, (m) => {
          if (stopped) return;
          if (m.type === 'geometryDone') {
            stopped = true;
            onMessage({ type: 'error', reason: 'worker', message: 'out of memory' });
          } else onMessage(m);
        });
        return { answer: inner.answer, stop: () => inner.stop() };
      },
    };
    await expect(parseIfcFile(s.buffer, s.fileName, 0, null, false, undefined, 'en', { transport: dying })).rejects.toThrow(/out of memory/);
  });
});
