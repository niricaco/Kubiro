// Size check for zip-based files (BCF, 3MF) before they are unpacked, so a small file cannot fill the memory.
import { unzipSync } from 'fflate';

/** An unzipSync: pass the very copy of the unpacker that will unpack the file, so both read its directory alike. */
export type ZipLister = (zip: Uint8Array, opts: { filter: (f: { originalSize: number }) => boolean }) => unknown;

/**
 * The most bytes unpacking `zip` can produce: the sum of the sizes its directory records. The unpacker (fflate) gives
 * every entry a buffer of exactly its recorded size and never writes past it, so an entry that holds more than it
 * records is cut there: this sum is a true upper bound, not only what the file claims. Nothing is unpacked here.
 * Throws when the bytes are not a zip.
 */
export function zipUnpackedBound(zip: Uint8Array, unzip: ZipLister = unzipSync): number {
  let total = 0;
  unzip(zip, {
    filter: (f) => {
      total += f.originalSize;
      return false;
    },
  });
  return total;
}

/** True when `zip` unpacks to at most `maxBytes`. A file that is not a readable zip is left to its loader to refuse. */
export function zipUnpacksWithin(zip: Uint8Array, maxBytes: number, unzip: ZipLister = unzipSync): boolean {
  try {
    return zipUnpackedBound(zip, unzip) <= maxBytes;
  } catch {
    return true;
  }
}
