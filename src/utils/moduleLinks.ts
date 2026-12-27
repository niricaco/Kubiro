// Links to the planned modules shown in the Modules dialog. Nothing private is built in: a link exists only when
// the build sets it or the user adds one on this computer.
//
// VITE_MODULE_LINKS  JSON object, e.g. {"stock":"https://example.com/stock"}. Keys: cloud, sprinkler, thermal, stock.
//                    Only https:// addresses are used. Unset = every module shows "Coming soon".

export const MODULE_KEYS = ['cloud', 'sprinkler', 'thermal', 'stock'] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];
export type ModuleLinks = Partial<Record<ModuleKey, string>>;

const USER_KEY = 'kubiro_module_links';

/** An https:// address, or null. */
export function parseSafeLink(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

const isModuleKey = (k: string): k is ModuleKey => (MODULE_KEYS as readonly string[]).includes(k);

/** The build-time links: unknown keys and non-https values are dropped. */
export function parseModuleLinks(raw: unknown): ModuleLinks {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return {};
    try {
      obj = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out: ModuleLinks = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (!isModuleKey(k)) continue;
    const link = parseSafeLink(v);
    if (link) out[k] = link;
  }
  return out;
}

export const buildModuleLinks: ModuleLinks = parseModuleLinks(import.meta.env.VITE_MODULE_LINKS);

/** The user's own links on this computer (localStorage). Only https:// addresses are kept. */
export function readUserModuleLinks(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): ModuleLinks {
  try {
    const raw = storage?.getItem(USER_KEY);
    return raw ? parseModuleLinks(raw) : {};
  } catch {
    return {};
  }
}

/** Saves the user's link for a module; an empty value removes it. Returns the stored set. */
export function saveUserModuleLink(
  key: ModuleKey,
  value: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage,
): ModuleLinks {
  const all = readUserModuleLinks(storage);
  const trimmed = value.trim();
  if (!trimmed) delete all[key];
  else {
    const link = parseSafeLink(trimmed);
    if (!link) return all;
    all[key] = link;
  }
  try {
    storage?.setItem(USER_KEY, JSON.stringify(all));
  } catch {
    // storage full or blocked: the link just is not kept
  }
  return all;
}

/** The link to show for each module: the user's own link wins over the build's. */
export function effectiveModuleLinks(build: ModuleLinks, user: ModuleLinks): ModuleLinks {
  return { ...build, ...user };
}
