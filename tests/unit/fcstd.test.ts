import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { fcstdToObject, readFcstdObjects } from '../../src/engine/fcstdParser';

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
});
