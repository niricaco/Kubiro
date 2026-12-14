/** Files opened from a cloud link expire after this long (local files are kept ~30 days). */
export const CLOUD_TTL_MS = 7 * 24 * 3600_000;

/** A mark only covers the save that follows the download; after this it is dropped. */
const MARK_TTL_MS = 10 * 60_000;

const origins = new Map<string, { at: number; markedAt: number }>();
const cacheKeys = new Map<string, string>();

/** Remembers that a file name came from a cloud link at the given time (the download time, or the cache entry's). */
export function markCloudOrigin(fileName: string, at: number, cacheKey?: string): void {
  origins.set(fileName, { at, markedAt: Date.now() });
  if (cacheKey) cacheKeys.set(fileName, cacheKey);
  else cacheKeys.delete(fileName);
}

/**
 * Returns the cloud time (and cache key) for a file name and forgets them, so a local file opened
 * later under the same name is not taken for the cloud file (expired after 7 days, or stored as a
 * reference to someone else's bytes).
 */
export function takeCloudOrigin(fileName: string, now = Date.now()): { at: number; cacheKey?: string } | undefined {
  const m = origins.get(fileName);
  const cacheKey = cacheKeys.get(fileName);
  origins.delete(fileName);
  cacheKeys.delete(fileName);
  if (!m || now - m.markedAt > MARK_TTL_MS) return undefined;
  return { at: m.at, ...(cacheKey ? { cacheKey } : {}) };
}

/** Key of the cache entry that holds this file's bytes, when it has one (then the tab does not store a second copy). */
export function cloudCacheKeyOf(fileName: string): string | undefined {
  return cacheKeys.get(fileName);
}

export function cloudExpired(at: number | undefined, now = Date.now()): boolean {
  return typeof at === 'number' && now - at > CLOUD_TTL_MS;
}

/** The file is no longer a cloud file (it was saved to disk): forget its origin and cache reference. */
export function clearCloudOrigin(fileName: string): void {
  origins.delete(fileName);
  cacheKeys.delete(fileName);
}
