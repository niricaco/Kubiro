import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/buildInfo', () => ({ buildLabel: 'v0.0.0 · test' }));
import { buildReport, defaultReportOptions, issueUrl, MAX_ISSUE_URL, MAX_URL_BODY } from '../../src/utils/bugReport';

vi.stubGlobal('window', { screen: { width: 1, height: 1 }, devicePixelRatio: 1, innerWidth: 1, innerHeight: 1 });
const model = { fileName: 'Secret client plan.ifc', elementCount: 12, triangleCount: 340, fileSize: 2 * 1048576 } as never;
const ctx = { models: [model], clashCount: 5, settings: { language: 'en' } };

describe('bug report', () => {
  it('leaves file names out unless asked', () => {
    const plain = buildReport('froze', defaultReportOptions, ctx);
    expect(plain).not.toContain('Secret');
    expect(plain).toContain('model 1 (.ifc): 12 elements');
    expect(buildReport('', { ...defaultReportOptions, fileNames: true }, ctx)).toContain('Secret client plan.ifc');
  });
  it('contains only the ticked sections', () => {
    const r = buildReport('x', { ...defaultReportOptions, app: false, perf: false, longTasks: false, models: false }, ctx);
    expect(r).not.toContain('### App');
    expect(r).not.toContain('### Models');
    expect(r).toContain('### What happened');
  });
  it('shortens very long reports for the address', () => {
    const { url, truncated } = issueUrl('t', 'a'.repeat(MAX_URL_BODY + 10));
    expect(truncated).toBe(true);
    expect(url.startsWith('https://github.com/niricaco/Kubiro/issues/new?')).toBe(true);
  });
  it('keeps the encoded address under the limit for accented text and never splits an emoji', () => {
    const hu = 'Árvíztűrő tükörfúrógép 😀\n'.repeat(400);
    const { url, truncated } = issueUrl('Hibajelentés', hu);
    expect(truncated).toBe(true);
    expect(url.length).toBeLessThanOrEqual(MAX_ISSUE_URL);
    expect(() => decodeURIComponent(url.split('body=')[1])).not.toThrow();
    const short = issueUrl('t', 'rövid szöveg');
    expect(short.truncated).toBe(false);
    expect(decodeURIComponent(short.url.split('body=')[1])).toBe('rövid szöveg');
  });
});
