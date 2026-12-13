import { describe, expect, it } from 'vitest';
import { parseSupportUrl } from '../../src/config';

describe('parseSupportUrl', () => {
  it('is off when unset or empty', () => {
    expect(parseSupportUrl(undefined)).toBeNull();
    expect(parseSupportUrl('')).toBeNull();
    expect(parseSupportUrl('   ')).toBeNull();
  });
  it('accepts https links only', () => {
    expect(parseSupportUrl('https://ko-fi.com/example')).toBe('https://ko-fi.com/example');
    expect(parseSupportUrl('http://example.com')).toBeNull();
    expect(parseSupportUrl('javascript:alert(1)')).toBeNull();
    expect(parseSupportUrl('not a url')).toBeNull();
  });
});
