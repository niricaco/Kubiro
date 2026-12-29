// VITE_BUILTIN_MODULES  JSON array of module files (addresses relative to the folder Kubiro is served from, or whole
//                       addresses on the same site) that start with the app, for a site that serves its own Kubiro
//                       with its own modules. They are not stored in the browser and not listed as installed.
//                       Anything on another site is ignored.

/** The module addresses of a build setting: same site only, at most 8. */
export function parseBuiltinModules(raw: unknown, pageOrigin: string, basePath: string): string[] {
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  let base: URL;
  try {
    base = new URL(basePath.startsWith('/') ? basePath : '/', pageOrigin);
  } catch {
    return []; // an app without a site address (the desktop app)
  }
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    try {
      const u = new URL(item, base);
      if (u.origin === pageOrigin && (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password) out.push(u.href);
    } catch {
      // not an address
    }
  }
  return [...new Set(out)].slice(0, 8);
}
