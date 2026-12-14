/** Files opened from a cloud link expire after this long (local files are kept ~30 days). */
export const CLOUD_TTL_MS = 7 * 24 * 3600_000;

const origins = new Map<string, number>();

/** Remembers that a file name came from a cloud link at the given time (the download time, or the cache entry's). */
export function markCloudOrigin(fileName: string, at: number): void {
  origins.set(fileName, at);
}

export function cloudOriginAt(fileName: string): number | undefined {
  return origins.get(fileName);
}

export function cloudExpired(at: number | undefined, now = Date.now()): boolean {
  return typeof at === 'number' && now - at > CLOUD_TTL_MS;
}
