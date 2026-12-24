/** A tiny tolerant XML reader (elements, attributes, text) for BCF files; works in the browser and in Node. */
export interface XmlNode {
  name: string; // local name (no namespace prefix)
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

/** A numeric character reference; one outside Unicode (or a control character XML forbids) becomes U+FFFD, never an error. */
const charRef = (code: number): string =>
  Number.isInteger(code) && code >= 0 && code <= 0x10ffff && !(code < 0x20 && code !== 9 && code !== 10 && code !== 13) ? String.fromCodePoint(code) : '\uFFFD';

const decode = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => charRef(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => charRef(parseInt(n, 16)))
    .replace(/&amp;/g, '&');

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
}

const local = (n: string) => n.slice(n.indexOf(':') + 1);

export function parseXml(src: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  // One token per step, tried only where it can start. Names and attribute values never contain "<" (XML forbids it),
  // and an opener whose closing mark does not come later is plain text: both keep the reading time linear in the size.
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/\s*([^\s><]+)\s*>|<([^\s/><!?]+)((?:\s+[^\s=/><]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)/y;
  const text = src.replace(/^\uFEFF/, '');
  const lastOf = new Map<string, number>();
  const closesAfter = (mark: string, from: number) => {
    let last = lastOf.get(mark);
    if (last === undefined) lastOf.set(mark, (last = text.lastIndexOf(mark)));
    return last >= from;
  };
  const openers: [string, string][] = [['<!--', '-->'], ['<![CDATA[', ']]>'], ['<!DOCTYPE', '>'], ['<?', '?>']];
  let pos = 0;
  while (pos < text.length) {
    if (text.charCodeAt(pos) === 60) {
      const o = openers.find(([open]) => text.startsWith(open, pos));
      if (o && !closesAfter(o[1], pos + o[0].length)) {
        pos++;
        continue;
      }
    }
    re.lastIndex = pos;
    const m = re.exec(text);
    if (!m) {
      pos++;
      continue;
    }
    pos = re.lastIndex;
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2] !== undefined) {
      if (stack.length > 1) stack.pop();
    } else if (m[3] !== undefined) {
      const node: XmlNode = { name: local(m[3]), attrs: {}, children: [], text: '' };
      const ar = /([^\s=/><]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g;
      let a: RegExpExecArray | null;
      while ((a = ar.exec(m[4] ?? ''))) node.attrs[local(a[1])] = decode(a[2] ?? a[3] ?? '');
      top.children.push(node);
      if (m[5] !== '/') stack.push(node);
    } else if (m[6] !== undefined) {
      top.text += decode(m[6]);
    }
  }
  return root.children[0] ?? root;
}

export const child = (n: XmlNode | undefined, name: string): XmlNode | undefined => n?.children.find((c) => c.name === name);
export const childrenOf = (n: XmlNode | undefined, name: string): XmlNode[] => n?.children.filter((c) => c.name === name) ?? [];
export const textOf = (n: XmlNode | undefined, name: string): string => child(n, name)?.text.trim() ?? '';
