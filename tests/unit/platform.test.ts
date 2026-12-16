import { describe, expect, it } from 'vitest';
import { fileAccept, isIosLike } from '../../src/utils/platform';

const nav = (userAgent: string, platform = '', maxTouchPoints = 0) => ({ userAgent, platform, maxTouchPoints });

describe('iOS file picker', () => {
  it('knows an iPhone, an iPad and an iPad that says it is a Mac', () => {
    expect(isIosLike(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'))).toBe(true);
    expect(isIosLike(nav('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'))).toBe(true);
    expect(isIosLike(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5))).toBe(true);
  });
  it('does not mistake a Mac or Windows for iOS', () => {
    expect(isIosLike(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0))).toBe(false);
    expect(isIosLike(nav('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 10))).toBe(false);
  });
  it('drops the accept filter on iOS only', () => {
    expect(fileAccept('.ifc,.dwg', nav('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'))).toBeUndefined();
    expect(fileAccept('.ifc,.dwg', nav('Mozilla/5.0 (Windows NT 10.0)', 'Win32'))).toBe('.ifc,.dwg');
  });
});
