import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { fcstdToObject, readFcstdLooks, readFcstdObjects } from '../../src/engine/fcstdParser';

// Vite answers with an address in the app; here the engine is read from the package
vi.mock('occt-import-js/dist/occt-import-js.wasm?url', () => ({ default: 'node_modules/occt-import-js/dist/occt-import-js.wasm' }));

const fixture = new Uint8Array(readFileSync('tests/fixtures/two-parts.FCStd'));

describe('FreeCAD documents', () => {
  it('lists the objects with label, kind, visibility, shape file and group', () => {
    const doc = strFromU8(unzipSync(fixture)['Document.xml']);
    const objs = readFcstdObjects(doc);
    expect(objs.map((o) => [o.name, o.label, o.type, o.visible, o.shapeFile])).toEqual([
      ['Box', 'Base plate', 'Part::Box', true, 'Box.Shape.brp'],
      ['Box001', 'Post & beam', 'Part::Box', true, 'Box001.Shape.brp'],
      ['Box002', 'Hidden helper', 'Part::Box', false, 'Box002.Shape.brp'],
      ['Sketch', 'Sketch', 'Sketcher::SketchObject', false, 'Sketch.Shape.brp'],
      ['Group', 'Frame', 'App::DocumentObjectGroup', true, null],
    ]);
    expect(objs.find((o) => o.name === 'Box001')!.parents).toEqual(['Frame']);
  });

  it('keeps Visibility of older files, which store it with the view provider', () => {
    const xml = `<Document><Objects Count="1"><Object type="Part::Feature" name="A" id="1"/></Objects><ObjectData Count="1"><Object name="A"><Properties><Property name="Label" type="App::PropertyString"><String value="A"/></Property><Property name="Shape" type="Part::PropertyPartShape"><Part file="A.brp"/></Property></Properties></Object></ObjectData></Document>`;
    const gui = `<Document><ViewProviderData><ViewProvider name="A"><Properties><Property name="Visibility" type="App::PropertyBool"><Bool value="false"/></Property></Properties></ViewProvider></ViewProviderData></Document>`;
    expect(readFcstdObjects(xml, gui)[0].visible).toBe(false);
    expect(readFcstdObjects(xml)[0].visible).toBe(true);
  });

  it('says so when the file is not a FreeCAD document or holds no shape', async () => {
    await expect(fcstdToObject(new Uint8Array([1, 2, 3]))).rejects.toThrow();
    const { zipSync, strToU8 } = await import('fflate');
    const empty = zipSync({ 'Document.xml': strToU8('<Document><ObjectData Count="0"></ObjectData></Document>') });
    await expect(fcstdToObject(empty)).rejects.toThrow(/No solid geometry/);
  });

  it('shows the parts in the colours they have in FreeCAD', async () => {
    const coloured = new Uint8Array(readFileSync('tests/fixtures/coloured-parts.FCStd'));
    const group = await fcstdToObject(coloured);
    const looks = group.children.map((c) => {
      const mat = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
      return [c.name, mat.color.getHexString(), +mat.opacity.toFixed(2), mat.transparent];
    });
    expect(looks).toEqual([
      ['Green plate', '00aa00', 1, false], // four narrow red faces, two large green ones
      ['Blue glass', '0080ff', 0.4, true],
      ['Old orange', 'ff8000', 0.75, true],
      ['Old faces', 'ffff00', 1, false],
      ['No colour', '94a3b8', 1, false], // nothing stored: the usual look
    ]);
  }, 30_000);

  it('opens files without colours, or with a damaged colour list, in the usual look', async () => {
    const plain = await fcstdToObject(fixture);
    expect(plain.children.map((c) => ((c as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString())).toEqual(['94a3b8', '94a3b8']);
    const gui = '<ViewProvider name="A"><Property name="DiffuseColor" type="x"><ColorList file="D"/></Property></ViewProvider>';
    for (const bytes of [[], [1, 0], [0, 0, 0, 0], [255, 255, 255, 255, 1, 2, 3, 4]]) {
      expect(readFcstdLooks(gui, { D: new Uint8Array(bytes) }).size).toBe(0);
    }
    expect(readFcstdLooks(gui, {}).size).toBe(0);
  }, 30_000);
});
