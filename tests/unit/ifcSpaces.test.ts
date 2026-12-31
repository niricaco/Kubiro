import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { loadModels } from '../../src/cli/loadModel';
import { inlineIfcTransport, parseIfcFile, readIfcShapes } from '../../src/engine/ifcParser';
import { readIfcSpaces } from '../../src/engine/ifcSpaces';
import { findObject, listElements, listSpaces } from '../../src/extensions/host';
import { signedVolume } from '../../src/utils/solidCheck';
import type { LoadedIfcModel } from '../../src/types/bim';

const base = readFileSync('tests/fixtures/storeys.ifc', 'utf8');
const guid = (n: number) => `0000000000000000000${String(n).padStart(3, '0')}`;
const storeyId = Number(/#(\d+)=IFCBUILDINGSTOREY/.exec(base)![1]);
/** A room of 4 x 5 x 3 m with its corner at 10, 20, 0; one without a shape in a part of the first; one that is open at the top. */
const ROOMS = `#200=IFCCARTESIANPOINT((10.,20.,0.));
#201=IFCAXIS2PLACEMENT3D(#200,$,$);
#202=IFCLOCALPLACEMENT($,#201);
#203=IFCCARTESIANPOINTLIST3D(((0.,0.,0.),(4.,0.,0.),(4.,5.,0.),(0.,5.,0.),(0.,0.,3.),(4.,0.,3.),(4.,5.,3.),(0.,5.,3.)));
#204=IFCTRIANGULATEDFACESET(#203,$,.T.,((1,3,2),(1,4,3),(5,6,7),(5,7,8),(1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,4,8),(3,8,7),(4,1,5),(4,5,8)),$);
#205=IFCSHAPEREPRESENTATION(#10,'Body','Tessellation',(#204));
#206=IFCPRODUCTDEFINITIONSHAPE($,$,(#205));
#207=IFCSPACE('${guid(207)}',#5,'101',$,$,#202,#206,'Meeting room',.ELEMENT.,.INTERNAL.,$);
#208=IFCSPACE('${guid(208)}',#5,'102',$,$,$,$,$,.PARTIAL.,.INTERNAL.,$);
#209=IFCRELAGGREGATES('${guid(209)}',#5,$,$,#${storeyId},(#207));
#210=IFCRELAGGREGATES('${guid(210)}',#5,$,$,#207,(#208));
#211=IFCTRIANGULATEDFACESET(#203,$,.F.,((1,3,2),(1,4,3),(1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,4,8),(3,8,7),(4,1,5),(4,5,8)),$);
#212=IFCSHAPEREPRESENTATION(#10,'Body','Tessellation',(#211));
#213=IFCPRODUCTDEFINITIONSHAPE($,$,(#212));
#214=IFCSPACE('${guid(214)}',#5,'103',$,$,#202,#213,$,.ELEMENT.,.INTERNAL.,$);
`;
const load = async (lines: string): Promise<LoadedIfcModel> => {
  const at = base.lastIndexOf('ENDSEC;');
  const { model, modelOffset: o } = await parseIfcFile(new TextEncoder().encode(base.slice(0, at) + lines + base.slice(at)), 'rooms.ifc', 1, null, false);
  model.originOffset = [o.x, o.y, o.z]; // as the app does
  return model;
};

describe('spaces of an IFC file', () => {
  it('come with name, number, storey and a closed boundary where the viewer shows the building', async () => {
    const m = await load(ROOMS);
    const [answer] = await listSpaces([m]);
    expect(answer).toMatchObject({ modelId: m.id, status: 'read', truncated: false });
    const [a, b, c] = answer.spaces;
    const storey = /IFCBUILDINGSTOREY\('[^']*',#\d+,'([^']*)'/.exec(base)![1];
    expect(a).toMatchObject({ id: `${m.id}:207`, name: 'Meeting room', number: '101', storey, closed: true });
    expect(a).not.toHaveProperty('missing');
    const { positions, index } = a.geometry!;
    const corners = Float64Array.from([...index].flatMap((i) => [...positions.subarray(i * 3, i * 3 + 3)]));
    expect(signedVolume(corners)).toBeCloseTo(60, 3); // positive: it faces outwards
    // file x, y, z (metres, Z up) is viewer x, z, -y, moved like everything else
    const [ox, oy, oz] = m.originOffset!;
    const range = (k: number) => [Math.min(...corners.filter((_, i) => i % 3 === k)), Math.max(...corners.filter((_, i) => i % 3 === k))];
    expect(range(0)[0]).toBeCloseTo(10 + ox, 3);
    expect(range(1)[1]).toBeCloseTo(3 + oy, 3);
    expect(range(2)).toEqual([expect.closeTo(-25 + oz, 3), expect.closeTo(-20 + oz, 3)]);

    expect(b).toMatchObject({ name: '102', number: '102', storey, geometry: null, closed: false, missing: 'none' }); // the storey of the room it is in
    expect(c).toMatchObject({ storey: '', closed: false });
    expect(c.geometry!.index).toHaveLength(30);
  });

  it('calls at the same time open the file once, and never two files at once; each caller has its own arrays', async () => {
    const [m, other] = [await load(ROOMS), await load(ROOMS)];
    let open = 0;
    let most = 0;
    const opened: unknown[] = [];
    const start = inlineIfcTransport.start;
    const spy = vi.spyOn(inlineIfcTransport, 'start').mockImplementation((request, onMessage) => {
      opened.push(request.buffer);
      most = Math.max(most, ++open);
      return start(request, (message) => {
        if (message.type === 'done' || message.type === 'error') open--;
        onMessage(message);
      });
    });
    const [[a], [b], [c]] = await Promise.all([listSpaces([m]), listSpaces([{ ...m }]), listSpaces([other]), listSpaces([m], { shapes: false })]);
    expect(opened).toEqual([m.rawBuffer, other.rawBuffer]);
    expect(most).toBe(1);
    expect(b).toEqual(a);
    expect(b.spaces[0].geometry!.positions.buffer).not.toBe(a.spaces[0].geometry!.positions.buffer);
    expect(c.spaces).toHaveLength(3);
    // a later call reads again; one that fails does not block the next
    await listSpaces([m]);
    expect(opened).toHaveLength(3);
    spy.mockImplementationOnce((_request, onMessage) => {
      onMessage({ type: 'error', reason: 'other', message: 'broken' });
      return { answer() {}, stop() {} };
    });
    await expect(listSpaces([m])).rejects.toThrow('broken');
    expect((await listSpaces([m]))[0].spaces).toHaveLength(3);
    spy.mockRestore();
  });

  it('a caller that hands its arrays to a worker at once does not empty those of another', async () => {
    const m = await load(ROOMS);
    const { port1, port2 } = new MessageChannel();
    const first = readIfcSpaces(m).then((r) => {
      const buffer = r.spaces[0].shape!.positions.buffer as ArrayBuffer;
      port1.postMessage(buffer, [buffer]);
      return buffer.byteLength;
    });
    const second = readIfcSpaces(m).then((r) => r.spaces[0].shape!.positions.length);
    expect(await first).toBe(0); // gone to the worker
    expect(await second).toBeGreaterThanOrEqual(24);
    port1.close();
    port2.close();
  });

  it('faces that look partly in and partly out: closed, and all outwards then', async () => {
    const mixed = ROOMS.replace('(1,3,2),(1,4,3),(5,6,7)', '(1,2,3),(1,4,3),(5,7,6)');
    expect(mixed).not.toBe(ROOMS);
    const [{ spaces: [a, , open] }] = await listSpaces([await load(mixed)]);
    expect(a.closed).toBe(true);
    const { positions, index } = a.geometry!;
    expect(signedVolume(Float64Array.from([...index].flatMap((i) => [...positions.subarray(i * 3, i * 3 + 3)])))).toBeCloseTo(60, 3);
    expect(open.closed).toBe(false);
  });

  it('are no elements of the viewer, and models.object has the rest of them', async () => {
    const [plain, m] = [await load(''), await load(ROOMS)];
    expect(m.elementCount).toBe(plain.elementCount);
    expect(m.triangleCount).toBe(plain.triangleCount);
    expect(listElements([m]).map((e) => e.name)).toEqual(listElements([plain]).map((e) => e.name));
    expect(findObject([m], `${m.id}:207`)).toMatchObject({ type: 'IFCSPACE', hasShape: false, predefinedType: 'INTERNAL' });
  });

  it('a list without shapes, and a file that is not kept', async () => {
    const m = await load(ROOMS);
    const [quick] = await listSpaces([m], { shapes: false });
    expect(quick.spaces.map((s) => [s.number, s.geometry, 'missing' in s])).toEqual([['101', null, false], ['102', null, false], ['103', null, false]]);
    const [gone] = await listSpaces([{ ...m, rawBuffer: undefined }]);
    expect(gone.status).toBe('read');
    expect(gone.spaces.map((s) => s.missing)).toEqual(['fileNotKept', 'fileNotKept', 'fileNotKept']);
  });

  it('tells no spaces from a format without any; hidden models are left out unless asked for', async () => {
    const none = await load('');
    expect(await listSpaces([none])).toEqual([{ modelId: none.id, status: 'none', spaces: [], truncated: false }]);
    const [mesh] = await loadModels(['tests/fixtures/two-boxes.obj']);
    expect((await listSpaces([mesh]))[0].status).toBe('unsupported');
    const hidden = { ...none, visible: false };
    expect(await listSpaces([hidden])).toEqual([]);
    expect(await listSpaces([hidden], { modelId: hidden.id })).toHaveLength(1);
  });

  it('shapes beyond the limits are named, not read', async () => {
    const m = await load(ROOMS);
    const read = async (perElement: number, together: number) => {
      const got: number[] = [];
      const tooBig = await readIfcShapes(m.rawBuffer!, { ids: [207, 208, 214], perElement, together }, (chunk) => got.push(chunk.ids[0]));
      return [got, [...tooBig]];
    };
    expect(await read(100, 100)).toEqual([[207, 214], []]);
    expect(await read(11, 100)).toEqual([[214], [207]]);
    expect(await read(100, 15)).toEqual([[207], [214]]);
  });
});
