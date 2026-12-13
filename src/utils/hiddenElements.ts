import type { LoadedIfcModel } from '../types/bim';

/**
 * Stable references for individually hidden elements, so they survive reloads, links and BCF:
 * IFC elements by GlobalId (`g:<guid>`), everything else by file + element id (`f:<file>|<id>`)
 * or, in links that carry no file names, by the model's position (`i:<index>|<id>`).
 */
export type KeyStyle = 'file' | 'index';

export function hiddenKeys(models: LoadedIfcModel[], ids: Set<string>, style: KeyStyle): string[] {
  const out: string[] = [];
  if (ids.size === 0) return out;
  const byId = new Map(models.map((m, i) => [m.id, { m, i }]));
  for (const id of ids) {
    const cut = id.lastIndexOf(':');
    const hit = byId.get(id.slice(0, cut));
    if (!hit) continue;
    const expressID = Number(id.slice(cut + 1));
    const el = hit.m.elements.get(expressID);
    if (!el) continue;
    if (/^IFC/i.test(hit.m.schema) && el.globalId) out.push(`g:${el.globalId}`);
    else out.push(style === 'file' ? `f:${hit.m.fileName}|${expressID}` : `i:${hit.i}|${expressID}`);
  }
  return out;
}

/** Element ids (`modelId:expressID`) of the loaded models that match the keys; unknown keys are ignored. */
export function resolveHiddenKeys(models: LoadedIfcModel[], keys: string[]): Set<string> {
  const out = new Set<string>();
  if (keys.length === 0) return out;
  let guidMap: Map<string, string> | null = null;
  for (const k of keys) {
    if (k.startsWith('g:')) {
      if (!guidMap) {
        guidMap = new Map();
        for (const m of models) {
          if (!/^IFC/i.test(m.schema)) continue;
          for (const el of m.elements.values()) if (el.globalId) guidMap.set(el.globalId, el.id);
        }
      }
      const id = guidMap.get(k.slice(2));
      if (id) out.add(id);
    } else {
      const sep = k.lastIndexOf('|');
      const n = Number(k.slice(sep + 1));
      if (sep < 0 || !Number.isFinite(n)) continue;
      const head = k.slice(2, sep);
      const model = k.startsWith('f:') ? models.find((m) => m.fileName === head) : k.startsWith('i:') ? models[Number(head)] : undefined;
      const el = model?.elements.get(n);
      if (el) out.add(el.id);
    }
  }
  return out;
}
