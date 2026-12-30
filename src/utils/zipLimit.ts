// Size check for zip-based files (BCF, 3MF) before they are unpacked, so a small file cannot fill the memory.
import { unzipSync } from 'fflate';

/** An unzipSync: pass the very copy of the unpacker that will unpack the file, so both read its directory alike. */
export type ZipLister = (zip: Uint8Array, opts: { filter: (f: { size: number; originalSize: number; compression?: number }) => boolean }) => unknown;

/**
 * What the directory of `zip` says: the number of entries, and the most bytes unpacking it can produce. The unpacker
 * (fflate) gives a compressed entry a buffer of exactly its recorded size and never writes past it, and copies an entry
 * stored without compression in its stored length; so such an entry is counted with the larger of its two sizes, and the
 * sum is a true upper bound, not only what the file claims. Nothing is unpacked here. Throws when the bytes are not a zip.
 */
export function zipDirectory(zip: Uint8Array, unzip: ZipLister = unzipSync): { bytes: number; entries: number } {
  let bytes = 0;
  let entries = 0;
  unzip(zip, {
    filter: (f) => {
      bytes += f.compression === 8 ? f.originalSize : Math.max(f.size, f.originalSize);
      entries++;
      return false;
    },
  });
  return { bytes, entries };
}

/** The most bytes unpacking `zip` can produce (see zipDirectory). */
export function zipUnpackedBound(zip: Uint8Array, unzip: ZipLister = unzipSync): number {
  return zipDirectory(zip, unzip).bytes;
}

/** True when `zip` unpacks to at most `maxBytes`. A file that is not a readable zip is left to its loader to refuse. */
export function zipUnpacksWithin(zip: Uint8Array, maxBytes: number, unzip: ZipLister = unzipSync): boolean {
  try {
    return zipUnpackedBound(zip, unzip) <= maxBytes;
  } catch {
    return true;
  }
}
