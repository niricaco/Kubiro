import { describe, expect, it } from 'vitest';
import { parseBuiltinModules } from '../../src/utils/builtinModules';

const O = 'https://site.example';
describe('built-in modules of a site', () => {
  it('resolves addresses against the folder Kubiro is served from and keeps the same site only', () => {
    const raw = JSON.stringify(['modules/a.js', '/other/b.js', 'https://site.example/c.js', 'https://evil.example/d.js', 'javascript:alert(1)', 5, 'https://u:p@site.example/e.js', 'modules/a.js']);
    expect(parseBuiltinModules(raw, O, '/kubiro/')).toEqual(['https://site.example/kubiro/modules/a.js', 'https://site.example/other/b.js', 'https://site.example/c.js']);
  });
  it('is empty for nothing, bad JSON or the wrong kind of value, and takes at most eight', () => {
    expect(parseBuiltinModules(undefined, O, '/')).toEqual([]);
    expect(parseBuiltinModules('', O, '/')).toEqual([]);
    expect(parseBuiltinModules('{not json', O, '/')).toEqual([]);
    expect(parseBuiltinModules('{"a":1}', O, '/')).toEqual([]);
    expect(parseBuiltinModules(JSON.stringify(Array.from({ length: 12 }, (_, i) => `m${i}.js`)), O, '/')).toHaveLength(8);
    expect(parseBuiltinModules('["m.js"]', 'null', './')).toEqual([]);
  });
});
