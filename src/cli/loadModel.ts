// Node-side model loading for the command line tools and the MCP server.
// Every format goes through the same loaders as the browser app and ends up in the shared model (LoadedIfcModel),
// so all commands work the same for every format (ARCHITECTURE.md).
import { withoutHiddenInFile } from '../utils/hiddenInFile';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import type { LoadedIfcModel } from '../types/bim';
import { parseIfcFile } from '../engine/ifcParser';
import { parseMeshFile } from '../engine/meshParser';
import { parseCadFile } from '../engine/cadParser';
import { convertCad, type CadWorkerResponse } from '../engine/cadWorker';
import { parsePointCloudFile, plyHasFaces } from '../engine/pointCloudParser';
import { cadSolidsToObject } from '../engine/occtConverter';
import { fcstdToObject } from '../engine/fcstdParser';
import { skpToGlb } from '../engine/skpConverter';
import { convertRvt } from '../engine/rvtWorker';
import type { Language } from '../i18n/LanguageContext';
import { assetPath } from './runtime';

/** File extensions the command line tools can open (PDF drawings need a browser canvas and stay in the app). */
export const CLI_EXTENSIONS = [
  'ifc', 'rvt',
  'gltf', 'glb', 'obj', 'stl', 'fbx', '3mf', 'dae', 'ply', '3ds', 'wrl', 'vrml', 'svg',
  'skp', 'stp', 'step', 'igs', 'iges', 'brep', 'brp', 'fcstd',
  'dwg', 'dxf',
  'las', 'laz', 'xyz', 'pts', 'pcd', 'e57',
];

const extOf = (file: string) => path.extname(file).slice(1).toLowerCase();

export function isSupportedFile(file: string): boolean {
  return CLI_EXTENSIONS.includes(extOf(file));
}

/** Expands folders into the supported files inside them (sorted; `recursive` walks sub-folders too). */
export function expandInputs(inputs: string[], recursive = false): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (recursive) walk(p);
      } else if (isSupportedFile(p)) {
        out.push(p);
      }
    }
  };
  for (const input of inputs) {
    const st = fs.statSync(input, { throwIfNoEntry: false });
    if (!st) throw new Error(`File not found: ${input}`);
    if (st.isDirectory()) walk(input);
    else if (isSupportedFile(input)) out.push(input);
    else throw new Error(`Unsupported file type: ${input} (supported: ${CLI_EXTENSIONS.join(', ')})`);
  }
  return out;
}

async function cadPrebuilt(buffer: Uint8Array, isDxf: boolean): Promise<Extract<CadWorkerResponse, { type: 'done' }>> {
  const copy = buffer.slice().buffer;
  let done: Extract<CadWorkerResponse, { type: 'done' }> | null = null;
  let error: string | null = null;
  await convertCad({ buffer: copy, isDxf }, (msg) => {
    if (msg.type === 'done') done = msg;
    else if (msg.type === 'error') error = msg.message;
  });
  if (error) throw new Error(error);
  if (!done) throw new Error('The drawing could not be read');
  return done;
}

export interface LoadContext {
  /** Shared origin of the loaded set: the first model's offset, applied to the next ones so they line up as in the app. */
  sharedOffset: THREE.Vector3 | null;
  index: number;
  lang: Language;
}

export function newLoadContext(lang: Language = 'en'): LoadContext {
  return { sharedOffset: null, index: 0, lang };
}

/** Loads one file into the shared model. Notices (unit guesses, thinned point clouds ...) go to `onNotice`. */
export async function loadModelFile(
  file: string,
  ctx: LoadContext,
  onNotice?: (text: string) => void,
): Promise<LoadedIfcModel> {
  const buf = new Uint8Array(fs.readFileSync(file));
  const fileName = path.basename(file);
  const ext = extOf(file);
  const i = ctx.index++;
  const lang = ctx.lang;
  let res: { model: LoadedIfcModel; modelOffset: THREE.Vector3; notice?: string };

  if (ext === 'ifc') {
    res = await parseIfcFile(buf, fileName, i, ctx.sharedOffset, true, undefined, lang);
  } else if (ext === 'rvt') {
    const wasm = fs.readFileSync(assetPath('rvt_wasm_bg.wasm'));
    const r = await convertRvt(buf.slice().buffer, wasm);
    if (r.type === 'nogeometry') throw new Error(`RVT beta could read the file but decoded no geometry (Revit ${r.info.release ?? '?'})`);
    if (r.type === 'error') throw new Error(r.notRevit ? 'not a Revit project file' : `RVT beta could not read the file (${r.message})`);
    res = await parseIfcFile(r.ifc, fileName, i, ctx.sharedOffset, true, undefined, lang);
    res.model.schema = `${res.model.schema} · RVT beta`;
    res.model.fileSize = buf.byteLength;
  } else if (/^(las|laz|xyz|pts|pcd|e57)$/.test(ext) || (ext === 'ply' && !plyHasFaces(buf))) {
    res = await parsePointCloudFile(buf, fileName, i, ctx.sharedOffset, true, lang);
  } else if (ext === 'dwg' || ext === 'dxf') {
    const prebuilt = await cadPrebuilt(buf, ext === 'dxf');
    res = await parseCadFile(buf, fileName, i, ctx.sharedOffset, true, lang, undefined, { prebuilt });
  } else if (/^(stp|step|igs|iges|brep|brp|fcstd)$/.test(ext)) {
    const solids = ext === 'fcstd' ? await fcstdToObject(buf) : await cadSolidsToObject(buf, ext);
    res = await parseMeshFile(new Uint8Array(0), fileName, i, ctx.sharedOffset, true, lang, { object: solids });
    res.model.fileSize = buf.byteLength;
  } else if (ext === 'skp') {
    const glb = await skpToGlb(buf);
    res = await parseMeshFile(glb, fileName, i, ctx.sharedOffset, true, lang, { loaderExt: 'glb' });
    res.model.fileSize = buf.byteLength;
  } else if (CLI_EXTENSIONS.includes(ext)) {
    res = await parseMeshFile(buf, fileName, i, ctx.sharedOffset, true, lang);
  } else {
    throw new Error(`Unsupported file type: ${fileName}`);
  }

  if (res.notice) onNotice?.(res.notice);
  if (!ctx.sharedOffset) ctx.sharedOffset = res.modelOffset.clone();
  res.model.originOffset = [res.modelOffset.x, res.modelOffset.y, res.modelOffset.z];
  // the browser keeps the source bytes for its own storage; nothing here needs them
  res.model.rawBuffer = undefined;
  return res.model;
}

/**
 * Loads files (and folders) into one set that shares the coordinate origin, like opening them together in the app.
 * A file that cannot be read is reported through `onError` and skipped (a batch over a folder goes on); it only fails
 * when nothing could be loaded.
 */
export async function loadModels(
  inputs: string[],
  opts: {
    recursive?: boolean;
    lang?: Language;
    onNotice?: (text: string) => void;
    onFile?: (file: string) => void;
    onError?: (file: string, message: string) => void;
  } = {},
): Promise<LoadedIfcModel[]> {
  const files = expandInputs(inputs, opts.recursive);
  if (files.length === 0) throw new Error('No supported model files found');
  const ctx = newLoadContext(opts.lang);
  const models: LoadedIfcModel[] = [];
  const errors: string[] = [];
  for (const f of files) {
    opts.onFile?.(f);
    try {
      models.push(await loadModelFile(f, ctx, opts.onNotice));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`${path.basename(f)}: ${msg}`);
      opts.onError?.(f, msg);
    }
  }
  if (models.length === 0) throw new Error(errors.length === 1 ? errors[0] : `No model could be loaded:\n  ${errors.join('\n  ')}`);
  // as in the app: what the file keeps hidden does not count
  return withoutHiddenInFile(models);
}
