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
    expect(plain.children.map((c) => ((c as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString())).toEqual(['94a3b8', '94a3b8', '94a3b8']); // the third one starts hidden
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
    expect(group.userData.notShown).toEqual(['Shape not stored', 'Broken shape', 'Copy of plate']);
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
      'Document.xml': strToU8(documentOf([1, 2, 3].map((i) => ['Part::Box', `B${i}`, `Box ${i}`, true, `B${i}.brp`]))),
      'B1.brp': box,
      'B2.brp': box,
      'B3.brp': box,
    });
    const group = await fcstdToObject(three, 2);
    expect(group.children.map((c) => c.name)).toEqual(['Box 1', 'Box 2']);
    expect(group.userData.notShown).toEqual(['Box 3']);
    const many: Record<string, Uint8Array> = { 'Document.xml': strToU8(documentOf([['Part::Box', 'B', 'Box', true, 'Box.Shape.brp']])), 'Box.Shape.brp': box };
    for (let i = 0; i < 100_000; i++) many[`e${i}`] = new Uint8Array(0);
    await expect(fcstdToObject(zipSync(many, { level: 0 }))).rejects.toThrow(/too large/);
  }, 60_000);
  it('reads a shape file once however many objects name it, and lets timers run while many parts load', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const box = unzipSync(fixture)['Box.Shape.brp'];
    const same = zipSync({
      'Document.xml': strToU8(documentOf([1, 2, 3].map((i) => ['Part::Box', `B${i}`, `Box ${i}`, true, 'Box.Shape.brp']))),
      'Box.Shape.brp': box,
    });
    const group = await fcstdToObject(same);
    expect(group.children.map((c) => c.name)).toEqual(['Box 1', 'Box 2', 'Box 3']);
    expect(group.userData.notShown).toBeUndefined();
    const [first, second] = group.children as THREE.Mesh[];
    expect(second.geometry).toBe(first.geometry);
    expect(second.material).not.toBe(first.material);

    const n = 600;
    const parts: Record<string, Uint8Array> = {
      'Document.xml': strToU8(documentOf(Array.from({ length: n }, (_, i) => ['Part::Box', `B${i}`, `Box ${i}`, true, `B${i}.brp`]))),
    };
    for (let i = 0; i < n; i++) parts[`B${i}.brp`] = box;
    let ticks = 0;
    const timer = setInterval(() => ticks++, 10);
    const many = await fcstdToObject(zipSync(parts));
    clearInterval(timer);
    expect(many.children.length).toBe(n);
    expect(ticks).toBeGreaterThan(0);
  }, 120_000);

  it('counts an entry stored without compression in the length it is copied in', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const { zipUnpackedBound } = await import('../../src/utils/zipLimit');
    const zip = zipSync({ 'Document.xml': strToU8('<Document/>'), a: new Uint8Array(1_000_000) }, { level: 0 });
    expect(zipUnpackedBound(zip)).toBe(1_000_011);
    // the directory may record a smaller unpacked size than the stored length, and name the same bytes many times
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const end = zip.length - 22;
    const dirAt = view.getUint32(end + 16, true);
    const records: Uint8Array[] = [];
    for (let p = dirAt; p < end; ) {
      const len = 46 + view.getUint16(p + 28, true) + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
      records.push(zip.slice(p, p + len));
      p += len;
    }
    const list = [records[0]];
    for (let i = 0; i < 10; i++) {
      const r = records[1].slice();
      new DataView(r.buffer).setUint32(24, 0, true);
      r[46] = 65 + i;
      list.push(r);
    }
    const dirLen = list.reduce((s, r) => s + r.length, 0);
    const out = new Uint8Array(dirAt + dirLen + 22);
    out.set(zip.subarray(0, dirAt));
    let at = dirAt;
    for (const r of list) {
      out.set(r, at);
      at += r.length;
    }
    const tail = zip.slice(end);
    const tailView = new DataView(tail.buffer);
    tailView.setUint16(8, list.length, true);
    tailView.setUint16(10, list.length, true);
    tailView.setUint32(12, dirLen, true);
    out.set(tail, at);
    expect(zipUnpackedBound(out)).toBe(10_000_011);
    // what is really unpacked stays within the bound
    const unpacked = Object.values(unzipSync(out)).reduce((s, f) => s + f.byteLength, 0);
    expect(unpacked).toBeLessThanOrEqual(zipUnpackedBound(out));
    expect(unpacked).toBeGreaterThan(1_000_011);
  });
  it('draws linked copies where FreeCAD draws them', async () => {
    // tests/fixtures/links.FCStd is written by FreeCAD (scripts/make-fcstd-links.py); the boxes are what FreeCAD gives
    // for each object, in its own millimetres and axes: [x0, y0, z0, x1, y1, z1]
    const expected: Record<string, number[]> = {
      Plate: [100, 0, 0, 140, 20, 5],
      'Plain copy': [-20, 50, 0, 0, 90, 5], // turned by 90 degrees; the place of the plate itself does not count
      'Copy with transform': [100, 0, 30, 140, 20, 35], // set to follow the plate
      Row: [0, -160, 0, 40, -80, 5], // three copies in a row
      'Copy of copy': [0, 0, 60, 40, 20, 65],
      'Scaled copy': [0, 200, 0, 80, 240, 10], // twice the size
      'Hidden helper': [0, 0, -50, 10, 10, -40], // hidden in FreeCAD: it starts hidden here
    };
    const group = await fcstdToObject(new Uint8Array(readFileSync('tests/fixtures/links.FCStd')));
    expect(group.userData.notShown).toBeUndefined();
    const boxes = new Map<string, THREE.Box3>();
    for (const c of group.children) {
      const label = c.name.replace(/ \d+$/, '');
      const box = boxes.get(label) ?? new THREE.Box3();
      box.union(new THREE.Box3().setFromObject(c));
      boxes.set(label, box);
    }
    expect([...boxes.keys()].sort()).toEqual(Object.keys(expected).sort());
    for (const [label, [x0, y0, z0, x1, y1, z1]] of Object.entries(expected)) {
      const b = boxes.get(label)!;
      // the viewer works in metres with Y up: FreeCAD's (x, y, z) is (x, z, -y) there
      const got = [b.min.x, -b.max.z, b.min.y, b.max.x, -b.min.z, b.max.y].map((v) => +(v * 1000).toFixed(2) + 0);
      expect(got, label).toEqual([x0, y0, z0, x1, y1, z1]);
    }
    expect(group.children.filter((c) => c.name.startsWith('Row ')).length).toBe(3);
    // the elements of the row are not drawn a second time
    expect(group.children.length).toBe(9);
    expect(group.children.filter((c) => c.userData.hiddenInFile).map((c) => c.name)).toEqual(['Hidden helper']);
  }, 30_000);

  it('does not follow copies in a circle, copies of another file or more copies than the limit', async () => {
    const { fcstdPlacer } = await import('../../src/engine/fcstdParser');
    const base = { label: '', ifcType: '', visible: true, parents: [], groupPath: [], parentNames: [], propertySets: [], uses: [] };
    const link = (name: string, target: string, elements: string[] = []) => ({ ...base, name, type: 'App::Link', shapeFile: null, link: { target, transform: true, scale: [1, 1, 1] as [number, number, number], elements, count: elements.length } });
    const box = { ...base, name: 'Box', type: 'Part::Box', shapeFile: 'b.brp' };
    // a row whose every element is the row itself: the work has an end
    const all = [box, link('A', 'B'), link('B', 'A'), link('Out', ''), link('Ok', 'Box'), link('Self', '', ['Self', 'Self', 'Self', 'Self'])];
    const started = performance.now();
    const placer = fcstdPlacer(all, (o) => !!o.shapeFile, 1000);
    const copies = (name: string) => placer.copiesOf(all.find((o) => o.name === name)!);
    expect(copies('A')).toBeNull();
    expect(copies('Out')).toBeNull();
    expect(copies('Self')).toBeNull();
    expect(performance.now() - started).toBeLessThan(2000);
    expect(fcstdPlacer(all, (o) => !!o.shapeFile, 1000).copiesOf(all[4])!.length).toBe(1);
  });
  it('names the copies that would cost more triangles than the limit and draws the rest', async () => {
    // a box has 12 triangles; the plate itself is free, each further drawing of it counts
    const group = await fcstdToObject(new Uint8Array(readFileSync('tests/fixtures/links.FCStd')), undefined, 50);
    expect(group.userData.notShown).toEqual(['Row']);
    expect(group.children.map((c) => c.name)).toEqual(['Plate', 'Plain copy', 'Copy with transform', 'Copy of copy', 'Scaled copy', 'Hidden helper']);
  }, 30_000);

  it('names a copy placed or scaled out of all proportion, and the model keeps its size', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const prop = (name: string, value: string) => `<Property name="${name}">${value}</Property>`;
    const copy = (name: string, placement: string, scale = '1') =>
      `<Object name="${name}"><Properties>${prop('Label', `<String value="${name}"/>`)}${prop('Visibility', '<Bool value="true"/>')}${prop('LinkedObject', '<XLink file="" stamp="" name="Box"/>')}${prop('Placement', `<PropertyPlacement ${placement} Q0="0" Q1="0" Q2="0" Q3="1"/>`)}${prop('ScaleVector', `<PropertyVector valueX="${scale}" valueY="1" valueZ="1"/>`)}</Properties></Object>`;
    const names = ['Far', 'Huge', 'Near'];
    const doc = `<Document><Objects><Object type="Part::Box" name="Box" id="1"/>${names.map((n, i) => `<Object type="App::Link" name="${n}" id="${i + 2}"/>`).join('')}</Objects><ObjectData><Object name="Box"><Properties>${prop('Label', '<String value="Plate"/>')}${prop('Visibility', '<Bool value="true"/>')}${prop('Shape', '<Part file="Box.Shape.brp"/>')}</Properties></Object>${copy('Far', 'Px="1e308" Py="0" Pz="0"')}${copy('Huge', 'Px="0" Py="0" Pz="0"', '1e30')}${copy('Near', 'Px="0" Py="500" Pz="0"')}</ObjectData></Document>`;
    const group = await fcstdToObject(zipSync({ 'Document.xml': strToU8(doc), 'Box.Shape.brp': unzipSync(fixture)['Box.Shape.brp'] }));
    expect(group.userData.notShown).toEqual(['Far', 'Huge']);
    expect(group.children.map((c) => c.name)).toEqual(['Plate', 'Near']);
    const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
    expect(Number.isFinite(size.length())).toBe(true);
    expect(size.length()).toBeLessThan(10);
  }, 30_000);

  it('cuts a label of any length to one that can be shown', () => {
    const long = 'x'.repeat(5000);
    expect(readFcstdObjects(documentOf([['Part::Box', 'Box', long, true, 'b.brp']]))[0].label.length).toBe(200);
  });
  it('gives the elements the properties, the material and the IFC type FreeCAD has for them', async () => {
    // tests/fixtures/properties.FCStd is written by FreeCAD (scripts/make-fcstd-properties.py)
    const { parseMeshFile } = await import('../../src/engine/meshParser');
    const object = await fcstdToObject(new Uint8Array(readFileSync('tests/fixtures/properties.FCStd')));
    const { model } = await parseMeshFile(new Uint8Array(0), 'properties.FCStd', 0, null, false, 'en', { object });
    const element = (name: string) => [...model.elements.values()].find((e) => e.name === name)!;
    const values = (name: string) =>
      Object.fromEntries(element(name).propertySets.slice(1).map((s) => [s.name, Object.fromEntries(s.properties.map((p) => [p.name, p.value]))]));

    expect(values('Plate')).toEqual({
      FreeCAD: { Height: '5 mm', Length: '40 mm', Width: '20 mm' },
      'FreeCAD – Order': {
        Article: 'LP-40 <M8> & more',
        Coat: '2500000 mm²',
        Finish: 'Zinc',
        Mass: '3 kg',
        Notes: 'one; two',
        Painted: 'true',
        Pieces: '4',
        Slope: '30°',
        Weight: '12.5',
      },
    });
    expect(element('Plate').materials).toBeUndefined();

    const wall = values('Outer wall');
    expect(wall['Pset_WallCommon']).toEqual({ FireRating: 'REI 60' });
    expect(wall['FreeCAD – Component']!.HorizontalArea).toBe('200000 mm²'); // written as 199999.9999999999417923
    expect(element('Outer wall').ifcType).toBe('Wall');
    expect(element('Outer wall').materials).toEqual(['Brick']);
    expect(model.materialStatus).toBe('read');
  }, 30_000);

  it('a linked copy has the properties of what it copies', async () => {
    const group = await fcstdToObject(new Uint8Array(readFileSync('tests/fixtures/links.FCStd')));
    const of = (name: string) => group.children.find((c) => c.name === name)!.userData.propertySets;
    expect(of('Plain copy')[0].properties).toContainEqual({ name: 'Length', value: '40 mm' });
    expect(of('Copy of copy')).toBe(of('Plate'));
  }, 30_000);

  it('keeps the properties of one object to a size that can be shown', () => {
    const many = Array.from({ length: 5000 }, (_, i) => `<Property name="P${i}" type="App::PropertyString" group="G"><String value="${'v'.repeat(2000)}"/></Property>`).join('');
    const xml = `<Document><Objects><Object type="Part::Box" name="B" id="1"/></Objects><ObjectData><Object name="B"><Properties>${many}</Properties></Object></ObjectData></Document>`;
    const [set] = readFcstdObjects(xml)[0].propertySets;
    expect(set.properties.length).toBe(200);
    expect(set.properties[0].value.length).toBe(501);
  });

  it('keeps every name of an object to a length that can be shown', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const long = 'n'.repeat(5000);
    const file = (type: string, more: string) =>
      zipSync({
        'Document.xml': strToU8(`<Document><Objects><Object type="${type}" name="Box" id="1"/></Objects><ObjectData><Object name="Box"><Properties><Property name="Shape" type="Part::PropertyPartShape"><Part file="b.brp"/></Property>${more}</Properties></Object></ObjectData></Document>`),
        'b.brp': unzipSync(fixture)['Box.Shape.brp'],
      });
    const typed = await fcstdToObject(file('Part::Box', `<Property name="IfcType" type="App::PropertyString"><String value="${long}"/></Property><Property name="Material" type="App::PropertyLink"><Link value="${long}"/></Property>`));
    expect(typed.children[0].userData.assemblyPath.map((n: string) => n.length)).toEqual([200]);
    expect(typed.children[0].userData.materials.map((n: string) => n.length)).toEqual([200]);
    const kind = await fcstdToObject(file(`Part::${long}`, ''));
    expect(kind.children[0].userData.assemblyPath.map((n: string) => n.length)).toEqual([200]);
  }, 30_000);

  it('loads a hidden object as hidden, but not the steps another object is made from', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const object = (name: string, visible: boolean, more = '') =>
      `<Object name="${name}"><Properties><Property name="Label" type="App::PropertyString"><String value="${name}"/></Property><Property name="Visibility" type="App::PropertyBool"><Bool value="${visible}"/></Property><Property name="Shape" type="Part::PropertyPartShape"><Part file="${name}.brp"/></Property>${more}</Properties></Object>`;
    const names = ['Cut', 'Operand', 'Tool', 'Spare', 'Broken', 'Gone'];
    const box = unzipSync(fixture)['Box.Shape.brp'];
    const uses = '<Property name="Base" type="App::PropertyLink"><Link value="Operand"/></Property><Property name="Shapes" type="App::PropertyLinkList"><LinkList count="1"><Link value="Tool"/></LinkList></Property>';
    const xml = `<Document><Objects>${names.map((n, i) => `<Object type="Part::Feature" name="${n}" id="${i + 1}"/>`).join('')}</Objects><ObjectData>${object('Cut', true, uses)}${object('Operand', false)}${object('Tool', false)}${object('Spare', false)}${object('Broken', false)}${object('Gone', false)}</ObjectData></Document>`;
    const files: Record<string, Uint8Array> = { 'Document.xml': strToU8(xml) };
    for (const n of names) if (n !== 'Gone') files[`${n}.brp`] = n === 'Broken' ? strToU8('not a shape') : box;
    const group = await fcstdToObject(zipSync(files));
    expect(group.children.map((c) => [c.name, !!c.userData.hiddenInFile])).toEqual([['Cut', false], ['Spare', true]]);
    expect(group.userData.notShown).toBeUndefined(); // FreeCAD does not show the broken ones either
    // but they are missing in the tree, and the message after loading says so
    expect(group.userData.hiddenLeftOut).toEqual(['Gone', 'Broken']);
    const { parseMeshFile } = await import('../../src/engine/meshParser');
    const { notice } = await parseMeshFile(new Uint8Array(0), 'm.FCStd', 0, null, false, 'en', { object: group });
    expect(notice).toContain('Gone, Broken');
    // hidden objects over the limit are named, too; the shown ones come first
    const few = await fcstdToObject(zipSync(files), 1);
    expect(few.children.map((c) => c.name)).toEqual(['Cut']);
    expect(few.userData.hiddenLeftOut).toEqual(['Gone', 'Spare', 'Broken']);
  }, 30_000);
});
