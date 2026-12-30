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

  it('reads a file made to be slow in a moment', () => {
    const n = 20_000;
    const bad = ['name="Transparency"', '<Property name="Transparency"', '<Property name="Group" type="x"><LinkList>', '<Property name="Shape"><Part ', '<Property name="ShapeAppearance">  '];
    for (const piece of bad) {
      const started = performance.now();
      readFcstdLooks(`<ViewProvider name="A">${piece.repeat(n)}`, {});
      readFcstdObjects(`<Document><ObjectData><Object name="A">${piece.repeat(n)}`, `<ViewProvider name="A">${piece.repeat(n)}`);
      expect(performance.now() - started, piece).toBeLessThan(200);
    }
    // many objects in one group each, all naming the same long list: it is read once
    const list = new Uint8Array(4 + 4 * 100_000);
    new DataView(list.buffer).setUint32(0, 100_000, true);
    const gui = Array.from({ length: 2000 }, (_, i) => `<ViewProvider name="P${i}"><Property name="DiffuseColor" type="x"><ColorList file="D"/></Property></ViewProvider>`).join('');
    const looks = readFcstdLooks(gui, { D: list });
    expect(looks.size).toBe(2000);
    expect(looks.get('P0')).toBe(looks.get('P1999'));
  });

  it('keeps a label with special characters and the first property of a name', () => {
    const xml = `<Document><ObjectData><Object name="A"><Property name="Label" type="s"><String value="A > B &amp; C"/></Property><Property name="Label" type="s"><String value="later"/></Property></Object></ObjectData></Document>`;
    expect(readFcstdObjects(xml)[0].label).toBe('A > B & C');
  });

  it('opens files without colours, or with a damaged colour list, in the usual look', async () => {
    const plain = await fcstdToObject(fixture);
    expect(plain.children.map((c) => ((c as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString())).toEqual(['94a3b8', '94a3b8']);
    const gui = '<ViewProvider name="A"><Property name="DiffuseColor" type="x"><ColorList file="D"/></Property></ViewProvider>';
    for (const bytes of [[], [1, 0], [0, 0, 0, 0], [255, 255, 255, 255, 1, 2, 3, 4]]) {
      expect(readFcstdLooks(gui, { D: new Uint8Array(bytes) }).size).toBe(0);
    }
    expect(readFcstdLooks(gui, {}).size).toBe(0);
  }, 30_000);
  /** A document in the layout FreeCAD writes: [type, name, label, visible, shape file, members of its Group]. */
  const documentOf = (objects: [string, string, string, boolean, string | null, string[]?][]) =>
    `<Document SchemaVersion="4"><Objects Count="${objects.length}">${objects.map(([t, n], i) => `<Object type="${t}" name="${n}" id="${i + 1}"/>`).join('')}</Objects><ObjectData Count="${objects.length}">${objects
      .map(
        ([, n, l, v, f, g]) =>
          `<Object name="${n}"><Properties><Property name="Label" type="App::PropertyString"><String value="${l}"/></Property><Property name="Visibility" type="App::PropertyBool"><Bool value="${v}"/></Property>${f ? `<Property name="Shape" type="Part::PropertyPartShape"><Part file="${f}"/></Property>` : ''}${g ? `<Property name="Group" type="App::PropertyLinkList"><LinkList count="${g.length}">${g.map((m) => `<Link value="${m}"/>`).join('')}</LinkList></Property>` : ''}</Properties></Object>`,
      )
      .join('')}</ObjectData></Document>`;

  it('names the shown objects it cannot draw instead of leaving them out without a word', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const box = unzipSync(fixture)['Box.Shape.brp'];
    const file = zipSync({
      'Document.xml': strToU8(
        documentOf([
          ['Part::Box', 'Box', 'Plate', true, 'Box.Shape.brp'],
          ['App::Link', 'Link', 'Copy of plate', true, null],
          ['Part::Feature', 'Bad', 'Broken shape', true, 'Bad.Shape.brp'],
          ['Part::Feature', 'Gone', 'Shape not stored', true, 'Gone.Shape.brp'],
          ['App::Link', 'Link001', 'Hidden copy', false, null],
          ['Part::Feature', 'Empty', 'Empty result', true, 'Empty.Shape.brp'],
          ['App::DocumentObjectGroup', 'Group', 'Folder', true, null, ['Box']],
          ['Spreadsheet::Sheet', 'Sheet', 'Sizes', true, null],
        ]),
      ),
      'Box.Shape.brp': box,
      'Bad.Shape.brp': strToU8('this is not a shape'),
      'Empty.Shape.brp': new Uint8Array(0),
    });
    const group = await fcstdToObject(file);
    expect(group.children.map((c) => c.name)).toEqual(['Plate']);
    // hidden objects, folders, tables and empty results are not something FreeCAD shows either
    expect(group.userData.notShown).toEqual(['Copy of plate', 'Shape not stored', 'Broken shape']);
    // a file where everything is drawn says nothing
    expect((await fcstdToObject(fixture)).userData.notShown).toBeUndefined();
  }, 30_000);

  it('keeps the whole chain of nested groups, and a circle of groups has an end', async () => {
    const objs = readFcstdObjects(
      documentOf([
        ['Part::Box', 'Box', 'Plate', true, 'Box.Shape.brp'],
        ['App::DocumentObjectGroup', 'Inner', 'Frame', true, null, ['Box']],
        ['App::DocumentObjectGroup', 'Outer', 'Hall', true, null, ['Inner']],
        ['Part::Box', 'Loose', 'Loose', true, 'L.brp'],
        ['App::DocumentObjectGroup', 'A', 'A', true, null, ['B']],
        ['App::DocumentObjectGroup', 'B', 'B', true, null, ['A', 'B']],
      ]),
    );
    const path = (n: string) => objs.find((o) => o.name === n)!.groupPath;
    expect(path('Box')).toEqual(['Hall', 'Frame']);
    expect(path('Loose')).toEqual([]);
    expect(path('A')).toEqual(['B']);
    const { zipSync, strToU8 } = await import('fflate');
    const nested = zipSync({
      'Document.xml': strToU8(
        documentOf([
          ['Part::Box', 'Box', 'Plate', true, 'Box.Shape.brp'],
          ['App::DocumentObjectGroup', 'Inner', 'Frame', true, null, ['Box']],
          ['App::DocumentObjectGroup', 'Outer', 'Hall', true, null, ['Inner']],
        ]),
      ),
      'Box.Shape.brp': unzipSync(fixture)['Box.Shape.brp'],
    });
    expect((await fcstdToObject(nested)).children[0].userData.assemblyPath).toEqual(['Hall', 'Frame', 'Box']);
  }, 30_000);
  it('draws no more objects than the limit and names the rest; a zip with too many entries is refused', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const box = unzipSync(fixture)['Box.Shape.brp'];
    const three = zipSync({
      'Document.xml': strToU8(documentOf([1, 2, 3].map((i) => ['Part::Box', `B${i}`, `Box ${i}`, true, 'Box.Shape.brp']))),
      'Box.Shape.brp': box,
    });
    const group = await fcstdToObject(three, 2);
    expect(group.children.map((c) => c.name)).toEqual(['Box 1', 'Box 2']);
    expect(group.userData.notShown).toEqual(['Box 3']);
    const many: Record<string, Uint8Array> = { 'Document.xml': strToU8(documentOf([['Part::Box', 'B', 'Box', true, 'Box.Shape.brp']])), 'Box.Shape.brp': box };
    for (let i = 0; i < 100_000; i++) many[`e${i}`] = new Uint8Array(0);
    await expect(fcstdToObject(zipSync(many, { level: 0 }))).rejects.toThrow(/too large/);
  }, 60_000);
});
