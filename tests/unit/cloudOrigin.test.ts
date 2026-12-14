import { describe, expect, it } from 'vitest';
import { CLOUD_TTL_MS, cloudExpired, markCloudOrigin, takeCloudOrigin } from '../../src/utils/cloudOrigin';

describe('cloud file expiry', () => {
  it('expires cloud-origin files after 7 days and never touches local ones', () => {
    const now = 1_000_000_000_000;
    expect(cloudExpired(now - CLOUD_TTL_MS + 1000, now)).toBe(false);
    expect(cloudExpired(now - CLOUD_TTL_MS - 1000, now)).toBe(true);
    expect(cloudExpired(undefined, now)).toBe(false);
  });
});

describe('cloud origin mark', () => {
  it('is used by one save only, so a later local file with the same name stays local', () => {
    markCloudOrigin('same.ifc', 123);
    expect(takeCloudOrigin('same.ifc')).toEqual({ at: 123 });
    expect(takeCloudOrigin('same.ifc')).toBeUndefined();
  });
  it('hands over the cache key once', () => {
    markCloudOrigin('ref.ifc', 7, 'drive:abc');
    expect(takeCloudOrigin('ref.ifc')).toEqual({ at: 7, cacheKey: 'drive:abc' });
    expect(takeCloudOrigin('ref.ifc')).toBeUndefined();
  });
  it('is ignored when the save comes much later than the download', () => {
    markCloudOrigin('late.ifc', 456);
    expect(takeCloudOrigin('late.ifc', Date.now() + 11 * 60_000)).toBeUndefined();
  });
});
