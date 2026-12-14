import { describe, expect, it } from 'vitest';
import { CLOUD_TTL_MS, cloudExpired } from '../../src/utils/cloudOrigin';

describe('cloud file expiry', () => {
  it('expires cloud-origin files after 7 days and never touches local ones', () => {
    const now = 1_000_000_000_000;
    expect(cloudExpired(now - CLOUD_TTL_MS + 1000, now)).toBe(false);
    expect(cloudExpired(now - CLOUD_TTL_MS - 1000, now)).toBe(true);
    expect(cloudExpired(undefined, now)).toBe(false);
  });
});
