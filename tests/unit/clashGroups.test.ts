import { describe, expect, it } from 'vitest';
import {
  UNGROUPED, emptyGroupConfig, groupIdsOf, groupLabel, groupPairText, groupsPerModel, isPairEnabled, pairKey,
  parseGroupConfig, serializeGroupConfig, setPairEnabled, shouldTestPair, type ClashGroupConfig,
} from '../../src/utils/clashGroups';

const cfg: ClashGroupConfig = {
  groups: [
    { id: 'b1', name: 'Building 1', members: [{ kind: 'model', fileName: 'arch.ifc' }] },
    { id: 'mep', name: 'MEP', members: [{ kind: 'type', ifcType: 'IFCPIPESEGMENT' }, { kind: 'type', ifcType: 'IFCDUCTSEGMENT' }] },
    { id: 'spr', name: 'Sprinkler', members: [{ kind: 'model', fileName: 'sprinkler.ifc' }] },
  ],
  disabledPairs: [],
};

describe('groupIdsOf', () => {
  it('matches by model file and by type, and can match several groups', () => {
    expect(groupIdsOf('arch.ifc', 'IFCWALL', cfg.groups)).toEqual(['b1']);
    expect(groupIdsOf('x.ifc', 'IFCPIPESEGMENT', cfg.groups)).toEqual(['mep']);
    expect(groupIdsOf('sprinkler.ifc', 'IFCPIPESEGMENT', cfg.groups)).toEqual(['mep', 'spr']);
    expect(groupIdsOf('x.ifc', 'IFCWALL', cfg.groups)).toEqual([]);
  });
});

describe('shouldTestPair', () => {
  it('never tests inside one group', () => {
    expect(shouldTestPair(['b1'], ['b1'], cfg)).toBe(false);
  });
  it('tests different groups by default', () => {
    expect(shouldTestPair(['b1'], ['mep'], cfg)).toBe(true);
  });
  it('ungrouped elements test freely with each other and with groups', () => {
    expect(shouldTestPair([], [], cfg)).toBe(true);
    expect(shouldTestPair([], ['b1'], cfg)).toBe(true);
  });
  it('a switched-off pair is skipped in both directions', () => {
    const off = setPairEnabled(cfg, 'mep', 'b1', false);
    expect(shouldTestPair(['b1'], ['mep'], off)).toBe(false);
    expect(shouldTestPair(['mep'], ['b1'], off)).toBe(false);
    expect(shouldTestPair(['b1'], ['spr'], off)).toBe(true);
  });
  it('the ungrouped × ungrouped pair can be switched off, and group × ungrouped too', () => {
    const off = setPairEnabled(setPairEnabled(cfg, UNGROUPED, UNGROUPED, false), 'b1', UNGROUPED, false);
    expect(shouldTestPair([], [], off)).toBe(false);
    expect(shouldTestPair(['b1'], [], off)).toBe(false);
    expect(shouldTestPair(['mep'], [], off)).toBe(true);
  });
  it('elements in several groups: shared group blocks, otherwise any enabled combination tests', () => {
    expect(shouldTestPair(['mep', 'spr'], ['spr'], cfg)).toBe(false);
    const off = setPairEnabled(cfg, 'mep', 'b1', false);
    expect(shouldTestPair(['mep', 'spr'], ['b1'], off)).toBe(true); // spr × b1 still on
  });
  it('with no groups configured everything is ungrouped and tested', () => {
    expect(shouldTestPair([], [], emptyGroupConfig())).toBe(true);
  });
});

describe('pairs and labels', () => {
  it('pairKey is order independent; setPairEnabled toggles', () => {
    expect(pairKey('b', 'a')).toBe(pairKey('a', 'b'));
    const off = setPairEnabled(cfg, 'a', 'b', false);
    expect(isPairEnabled(off, 'b', 'a')).toBe(false);
    expect(isPairEnabled(setPairEnabled(off, 'a', 'b', true), 'a', 'b')).toBe(true);
    expect(isPairEnabled(cfg, 'b1', 'b1')).toBe(false);
  });
  it('a clash row names the groups only when at least one element is in a group', () => {
    const none = groupLabel([], cfg);
    expect(groupPairText('MEP', 'Sprinkler')).toBe('MEP × Sprinkler');
    expect(groupPairText('MEP', none)).toBe('MEP × —');
    expect(groupPairText(none, none)).toBe('');
    expect(groupPairText(undefined, undefined)).toBe('');
  });
  it('groupLabel joins names', () => {
    expect(groupLabel(['mep', 'spr'], cfg)).toBe('MEP, Sprinkler');
    expect(groupLabel([], cfg, 'none')).toBe('none');
  });
});

describe('groupsPerModel (quick 1-to-1 mode)', () => {
  it('makes one group per unique file and tests only across files', () => {
    const q = groupsPerModel(['a.ifc', 'b.ifc', 'a.ifc']);
    expect(q.groups.map((g) => g.name)).toEqual(['a.ifc', 'b.ifc']);
    const ga = groupIdsOf('a.ifc', 'IFCWALL', q.groups);
    const gb = groupIdsOf('b.ifc', 'IFCWALL', q.groups);
    expect(shouldTestPair(ga, ga, q)).toBe(false);
    expect(shouldTestPair(ga, gb, q)).toBe(true);
  });
});

describe('serialize / parse', () => {
  it('round-trips', () => {
    const c = setPairEnabled(cfg, 'b1', 'mep', false);
    expect(parseGroupConfig(serializeGroupConfig(c))).toEqual(c);
  });
  it('a rules file that is JSON but not an object gives empty rules, and a group id with the pair separator is dropped', () => {
    for (const t of ['null', '5', '"x"', '[]']) expect(parseGroupConfig(t)).toEqual({ groups: [], disabledPairs: [] });
    const out = parseGroupConfig(JSON.stringify({ groups: [{ id: 'a|b', name: 'bad', members: [] }, { id: 'c', name: 'ok', members: [] }], disabledPairs: ['a|b|c'] }));
    expect(out.groups.map((g) => g.id)).toEqual(['c']);
    expect(out.disabledPairs).toEqual([]);
  });
  it('drops invalid groups, members and pairs', () => {
    const out = parseGroupConfig(JSON.stringify({
      groups: [
        { id: 'a', name: 'A', members: [{ kind: 'model', fileName: 'x.ifc' }, { kind: 'bogus' }, null] },
        { id: 'a', name: 'duplicate', members: [] },
        { id: '*', name: 'reserved', members: [] },
        { name: 'no id', members: [] },
      ],
      disabledPairs: ['a|*', 'a|zzz', 5, 'a|a'],
    }));
    expect(out.groups).toEqual([{ id: 'a', name: 'A', members: [{ kind: 'model', fileName: 'x.ifc' }] }]);
    expect(out.disabledPairs).toEqual(['a|*', 'a|a']);
  });
  it('tolerates missing fields and throws on bad JSON', () => {
    expect(parseGroupConfig('{}')).toEqual(emptyGroupConfig());
    expect(() => parseGroupConfig('nope')).toThrow();
  });
});
