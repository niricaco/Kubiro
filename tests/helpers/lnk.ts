// Builds a Windows .lnk the way the shell writes one ([MS-SHLLINK]), so the parser is tested without a real shortcut.
export function lnk(o: { local?: string; net?: string; suffix?: string; unicode?: boolean; relative?: string; idList?: boolean; name?: string }): Uint8Array {
  const parts: number[] = [];
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
  const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
  const ansi = (s: string) => [...Array.from(s, (c) => c.charCodeAt(0)), 0];
  const wide = (s: string) => [...Array.from(s).flatMap((c) => u16(c.charCodeAt(0))), 0, 0];
  const hasInfo = o.local !== undefined || o.net !== undefined;
  let flags = 0x80; // IsUnicode (strings)
  if (o.idList) flags |= 0x1;
  if (hasInfo) flags |= 0x2;
  if (o.name) flags |= 0x4;
  if (o.relative) flags |= 0x8;
  const header = [...u32(0x4c), 0x01, 0x14, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xc0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46, ...u32(flags)];
  while (header.length < 76) header.push(0);
  parts.push(...header);
  if (o.idList) parts.push(...u16(4), 1, 2, 3, 4);
  if (hasInfo) {
    const headerSize = o.unicode ? 0x24 : 0x1c;
    const body: number[] = [];
    const at = () => headerSize + body.length;
    let localOff = 0;
    let localOffW = 0;
    let netOff = 0;
    let suffixOff = 0;
    let suffixOffW = 0;
    let infoFlags = 0;
    if (o.local !== undefined) {
      infoFlags |= 1;
      body.push(...u32(0x11), ...u32(3), ...u32(0), ...u32(0x10), 0); // VolumeID, 17 bytes
      localOff = at();
      body.push(...ansi(o.unicode ? '' : o.local));
    } else if (o.net !== undefined) {
      infoFlags |= 2;
      netOff = at();
      const name = ansi(o.net);
      body.push(...u32(0x14 + name.length), ...u32(0), ...u32(0x14), ...u32(0), ...u32(0x20000), ...name);
    }
    suffixOff = at();
    body.push(...ansi(o.unicode ? '' : (o.suffix ?? '')));
    if (o.unicode && o.local !== undefined) {
      localOffW = at();
      body.push(...wide(o.local));
      suffixOffW = at();
      body.push(...wide(o.suffix ?? ''));
    }
    const size = headerSize + body.length;
    parts.push(...u32(size), ...u32(headerSize), ...u32(infoFlags), ...u32(o.local !== undefined ? 0x1c + (o.unicode ? 8 : 0) : 0), ...u32(localOff), ...u32(netOff), ...u32(suffixOff));
    if (o.unicode) parts.push(...u32(localOffW), ...u32(suffixOffW));
    parts.push(...body);
  }
  const counted = (s: string) => [...u16(s.length), ...Array.from(s).flatMap((c) => u16(c.charCodeAt(0)))];
  if (o.name) parts.push(...counted(o.name));
  if (o.relative) parts.push(...counted(o.relative));
  parts.push(...u32(0));
  return Uint8Array.from(parts);
}
