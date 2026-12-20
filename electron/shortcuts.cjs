// Desktop app: follows Windows shortcuts (.lnk, and .url with a file:/// address) found in a dropped folder, so a
// project folder that only links to models elsewhere on the computer opens those models.
const fs = require('fs');
const path = require('path');
const { OPEN_EXTENSIONS } = require('./openFiles.cjs');

// what the app opens from a drop (PDF too: it becomes a document)
const DROP_EXTENSIONS = [...OPEN_EXTENSIONS, 'pdf'];
const MAX_FILES = 300;
const MAX_DEPTH = 8;

function isShortcutPath(p) {
  return /\.(lnk|url)$/i.test(String(p));
}

function supported(p) {
  return DROP_EXTENSIONS.includes(path.extname(p).slice(1).toLowerCase());
}

const defaultFs = {
  stat: (p) => fs.promises.stat(p),
  readdir: (p) => fs.promises.readdir(p, { withFileTypes: true }),
};

async function walk(dir, out, depth, fsx) {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
  let entries;
  try {
    entries = await fsx.readdir(dir);
  } catch {
    return;
  }
  for (const e of entries) {
    if (out.length >= MAX_FILES) return;
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, out, depth + 1, fsx);
    else if (e.isFile() && supported(p) && !out.includes(p)) out.push(p);
  }
}

/**
 * Resolves shortcut files to the model files they point to. readTarget(shortcutPath) gives the recorded target
 * (absolute, or relative to the shortcut's folder) or null. A shortcut to a folder opens the supported files in it.
 * Returns { files: [paths], unresolved: [{ shortcut, target, reason: 'unreadable'|'missing'|'unsupported' }] }.
 */
async function resolveShortcutPaths(paths, readTarget, fsx = defaultFs) {
  const files = [];
  const unresolved = [];
  for (const sc of paths) {
    if (!isShortcutPath(sc)) continue;
    let target = null;
    try {
      target = await readTarget(sc);
    } catch {
      target = null;
    }
    if (!target) {
      if (/\.url$/i.test(sc)) continue; // a web bookmark, not a file shortcut
      unresolved.push({ shortcut: sc, target: null, reason: 'unreadable' });
      continue;
    }
    const abs = path.isAbsolute(target) || /^[a-zA-Z]:[\\/]|^\\\\/.test(target) ? target : path.resolve(path.dirname(sc), target);
    let st;
    try {
      st = await fsx.stat(abs);
    } catch {
      unresolved.push({ shortcut: sc, target: abs, reason: 'missing' });
      continue;
    }
    if (st.isDirectory()) {
      const before = files.length;
      await walk(abs, files, 0, fsx);
      if (files.length === before) unresolved.push({ shortcut: sc, target: abs, reason: 'unsupported' });
    } else if (supported(abs)) {
      if (files.length < MAX_FILES && !files.includes(abs)) files.push(abs);
    } else {
      unresolved.push({ shortcut: sc, target: abs, reason: 'unsupported' });
    }
  }
  return { files, unresolved };
}

async function findShortcuts(dir, out, depth, fsx) {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
  let entries;
  try {
    entries = await fsx.readdir(dir);
  } catch {
    return;
  }
  for (const e of entries) {
    if (out.length >= MAX_FILES) return;
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await findShortcuts(p, out, depth + 1, fsx);
    else if (e.isFile() && isShortcutPath(p)) out.push(p);
  }
}

/**
 * The dropped items' paths (folders and shortcut files): finds the shortcuts in the folders (subfolders too) and
 * resolves them all. The folders are read here and not in the window, because browsers hide shortcut files from
 * web pages.
 */
async function resolveDropPaths(paths, readTarget, fsx = defaultFs) {
  const shortcuts = [];
  for (const p of paths) {
    let st;
    try {
      st = await fsx.stat(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) await findShortcuts(p, shortcuts, 0, fsx);
    else if (isShortcutPath(p) && !shortcuts.includes(p)) shortcuts.push(p);
  }
  return resolveShortcutPaths(shortcuts, readTarget, fsx);
}

module.exports = { isShortcutPath, resolveShortcutPaths, resolveDropPaths, DROP_EXTENSIONS };
