import type { LoadedIfcModel } from '../types/bim';

/** Elements per type or layer over all models, the most frequent first. */
export function countPerType(models: LoadedIfcModel[]): { ifcType: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const m of models) for (const el of m.elements.values()) counts.set(el.ifcType, (counts.get(el.ifcType) ?? 0) + 1);
  return [...counts].map(([ifcType, count]) => ({ ifcType, count })).sort((a, b) => b.count - a.count);
}

/** Elements per level over all models, from the lowest level up; levels without elements are not listed. */
export function countPerStorey(models: LoadedIfcModel[]): { name: string; elevation: number; count: number }[] {
  const map = new Map<string, { name: string; elevation: number; count: number }>();
  for (const m of models) {
    for (const el of m.elements.values()) {
      const known = map.get(el.storeyName);
      if (known) known.count++;
      else map.set(el.storeyName, { name: el.storeyName, elevation: m.storeys.find((s) => s.name === el.storeyName)?.elevation ?? 999, count: 1 });
    }
  }
  return [...map.values()].sort((a, b) => a.elevation - b.elevation);
}
