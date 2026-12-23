import { describe, expect, it } from 'vitest';
import { buildBcfZip, parseBcfZip, cameraBasis, toBcf, fromBcf, type BcfTopic } from '../../src/engine/bcf';
import { parseXml } from '../../src/engine/xmlLite';
import { strFromU8, unzipSync, zipSync } from 'fflate';

const topic = (): BcfTopic => ({
  guid: '11111111-1111-4111-8111-111111111111',
  title: 'Clash <duct> & "beam"',
  description: 'Line 1\nLine 2 ő',
  status: 'Open',
  priority: 'High',
  author: 'Peter',
  createdAt: '2026-12-13T08:00:00.000Z',
  modifiedAt: '2026-12-13T08:00:00.000Z',
  comments: [{ guid: '22222222-2222-4222-8222-222222222222', author: 'Anna', date: '2026-12-13T09:00:00.000Z', text: 'Fix it', viewpointGuid: '33333333-3333-4333-8333-333333333333' }],
  viewpoints: [
    {
      guid: '33333333-3333-4333-8333-333333333333',
      camera: { position: [10, 5, 20], target: [0, 0, 0] },
      fov: 50,
      clips: [{ axis: 'y', position: 3.5, flip: false }, { axis: 'x', position: -2, flip: true }],
      components: [{ ifcGuid: '0pQ3bAXvD0e9xY1abcDEFg' }, { authoringToolId: 'plan.dxf|42', originatingSystem: 'Kubiro' }],
      snapshot: 'data:image/png;base64,iVBORw0KGgo=',
    },
  ],
});

describe('xmlLite', () => {
  it('reads attributes, text, entities and ignores namespaces', () => {
    const n = parseXml('<?xml version="1.0"?><a:Root x="1" y=\'two\'><b>t &amp; &lt;u&gt;</b><c/></a:Root>');
    expect(n.name).toBe('Root');
    expect(n.attrs).toEqual({ x: '1', y: 'two' });
    expect(n.children[0].text).toBe('t & <u>');
    expect(n.children[1].name).toBe('c');
  });
});

describe('BCF', () => {
  it('converts axes both ways', () => {
    expect(fromBcf(toBcf([1, 2, 3]))).toEqual([1, 2, 3]);
    expect(toBcf([1, 2, 3])).toEqual([1, -3, 2]);
  });
  it('looks straight down with north up', () => {
    const { dir, up } = cameraBasis([0, 10, 0], [0, 0, 0]);
    expect(dir[2]).toBeCloseTo(-1);
    expect(up[1]).toBeCloseTo(1);
  });
  for (const version of ['2.1', '3.0'] as const) {
    it(`round trips a topic through BCF ${version}`, () => {
      const out = parseBcfZip(buildBcfZip([topic()], version), 25);
      expect(out).toHaveLength(1);
      const t = out[0];
      const src = topic();
      expect(t.title).toBe(src.title);
      expect(t.description).toBe(src.description);
      expect(t.status).toBe('Open');
      expect(t.priority).toBe('High');
      expect(t.author).toBe('Peter');
      expect(t.comments).toHaveLength(1);
      expect(t.comments[0].text).toBe('Fix it');
      expect(t.comments[0].viewpointGuid).toBe(src.viewpoints[0].guid);
      const v = t.viewpoints[0];
      expect(v.camera.position[0]).toBeCloseTo(10);
      expect(v.camera.position[1]).toBeCloseTo(5);
      expect(v.camera.position[2]).toBeCloseTo(20);
      // target lies on the original viewing ray
      const d = Math.hypot(...v.camera.position.map((p, i) => p - v.camera.target[i]));
      expect(d).toBeCloseTo(25);
      expect(v.clips).toEqual([{ axis: 'y', position: 3.5, flip: false }, { axis: 'x', position: -2, flip: true }]);
      expect(v.components).toEqual([
        { ifcGuid: '0pQ3bAXvD0e9xY1abcDEFg', authoringToolId: undefined, originatingSystem: 'Kubiro' },
        { ifcGuid: undefined, authoringToolId: 'plan.dxf|42', originatingSystem: 'Kubiro' },
      ]);
      expect(v.snapshot?.startsWith('data:image/png;base64,')).toBe(true);
    });
  }
  it('writes the BCF 3.0 required parts (TopicType/TopicStatus, AspectRatio, extensions.xml)', () => {
    const t = topic();
    t.viewpoints[0].aspect = 1.5;
    const files = unzipSync(buildBcfZip([t], '3.0'));
    const markup = strFromU8(files[`${t.guid}/markup.bcf`]);
    expect(markup).toContain('TopicType="Issue"');
    expect(markup).toContain('TopicStatus="Open"');
    expect(strFromU8(files[`${t.guid}/${t.viewpoints[0].guid}.bcfv`])).toContain('<AspectRatio>1.5</AspectRatio>');
    expect(strFromU8(files['extensions.xml'])).toContain('<TopicStatus>Open</TopicStatus>');
    expect(parseBcfZip(buildBcfZip([t], '3.0'))[0].viewpoints[0].aspect).toBe(1.5);
  });
  it('round trips hidden components as visibility exceptions', () => {
    const t = topic();
    t.viewpoints[0].hidden = [{ ifcGuid: '3ABC', originatingSystem: 'Kubiro' }, { authoringToolId: 'a.step|7', originatingSystem: 'Kubiro' }];
    const files = unzipSync(buildBcfZip([t], '2.1'));
    const xml = strFromU8(files[`${t.guid}/${t.viewpoints[0].guid}.bcfv`]);
    expect(xml).toContain('<Visibility DefaultVisibility="true"><Exceptions>');
    const back = parseBcfZip(buildBcfZip([t], '2.1'))[0].viewpoints[0];
    expect(back.hidden?.map((c) => c.ifcGuid ?? c.authoringToolId)).toEqual(['3ABC', 'a.step|7']);
    expect(parseBcfZip(buildBcfZip([topic()], '2.1'))[0].viewpoints[0].hidden).toBeUndefined();
  });
});

describe('BCF import limits', () => {
  it('refuses a file that unpacks to far more than an issue list needs, before unpacking it', () => {
    const zip = zipSync({ 'bcf.version': new Uint8Array(1), 'a/markup.bcf': new Uint8Array(9), 'b/markup.bcf': new Uint8Array(9) }, { level: 0 });
    // The zip only says that each file is 200 MB (size field of the central directory): really packing that much takes seconds.
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    let entries = 0;
    for (let at = 0; at + 28 <= zip.length; at++) {
      if (view.getUint32(at, true) !== 0x02014b50) continue;
      view.setUint32(at + 24, 200 * 1024 * 1024, true);
      entries++;
    }
    expect(entries).toBe(3);
    expect(() => parseBcfZip(zip)).toThrow(/too large/i);
  });
});

describe('files that are odd but readable', () => {
  it('a numeric character reference outside Unicode becomes a replacement character, not an error', () => {
    const n = parseXml('<a x="&#99999999;">&#x110000;&#1;&#65;</a>');
    expect(n.attrs.x).toBe('\uFFFD');
    expect(n.text).toBe('\uFFFD\uFFFDA');
  });

  it('GUIDs read from a file cannot break the XML or the zip paths of what is exported again', () => {
    const t = topic();
    t.guid = 'g"><x/../y';
    t.comments[0].guid = '<c>';
    t.viewpoints[0].guid = '..';
    t.comments[0].viewpointGuid = '..';
    const zip = buildBcfZip([t]);
    // what Kubiro itself wrote before the fix could contain such values: write them out as a foreign tool might have
    const back = parseBcfZip(zip);
    for (const b of back) {
      expect(b.guid).toMatch(/^[A-Za-z0-9_${}.-]+$/);
      for (const c of b.comments) expect(c.guid).toMatch(/^[A-Za-z0-9_${}.-]+$/);
      for (const v of b.viewpoints) expect(v.guid).toMatch(/^[A-Za-z0-9_${}.-]+$/);
    }
    const again = unzipSync(buildBcfZip(back));
    expect(Object.keys(again).every((k) => !k.includes('..') && !k.includes('"') && !k.includes('<'))).toBe(true);
  });

  it('keeps ordinary UUIDs as they are', () => {
    const back = parseBcfZip(buildBcfZip([topic()]));
    expect(back[0].guid).toBe('11111111-1111-4111-8111-111111111111');
    expect(back[0].viewpoints[0].guid).toBe('33333333-3333-4333-8333-333333333333');
    expect(back[0].comments[0].viewpointGuid).toBe('33333333-3333-4333-8333-333333333333');
  });
});
