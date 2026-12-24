/**
 * True when a STEP/IFC file looks cut off: its closing END-ISO-10303-21 is missing. Looked for in the last 64 KB,
 * in any letter case, so valid files that end with blank lines, NUL padding or a trailing comment are not flagged.
 */
export function looksCutOff(buf: Uint8Array): boolean {
  const tail = new TextDecoder('latin1').decode(buf.subarray(Math.max(0, buf.length - 65536)));
  return !/END-ISO-10303-21/i.test(tail);
}
