// Node runtime setup for the command line tools: where the WASM files are, and the few browser APIs that
// three.js exporters expect. Imported first by the CLI and the MCP server entry points.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser as LinkeDomParser } from 'linkedom';
import { setIfcWasmPath } from '../engine/ifcParser';

/** Folder of the bundled WASM files: next to the bundle (build/cli), or KUBIRO_ASSET_DIR. */
export function assetDir(): string {
  if (process.env.KUBIRO_ASSET_DIR) return path.resolve(process.env.KUBIRO_ASSET_DIR);
  return path.dirname(fileURLToPath(import.meta.url));
}

export function assetPath(name: string): string {
  return path.join(assetDir(), name);
}

/** Minimal FileReader (GLTFExporter reads its binary chunks through it); Node has Blob but no FileReader. */
class NodeFileReader {
  result: ArrayBuffer | string | null = null;
  onload: ((ev: { target: NodeFileReader }) => void) | null = null;
  onloadend: ((ev: { target: NodeFileReader }) => void) | null = null;
  onerror: ((err: unknown) => void) | null = null;
  private finish(p: Promise<ArrayBuffer | string>) {
    p.then(
      (r) => {
        this.result = r;
        this.onload?.({ target: this });
        this.onloadend?.({ target: this });
      },
      (e) => this.onerror?.(e),
    );
  }
  readAsArrayBuffer(blob: Blob) {
    this.finish(blob.arrayBuffer());
  }
  readAsDataURL(blob: Blob) {
    this.finish(blob.arrayBuffer().then((b) => `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(b).toString('base64')}`));
  }
  readAsText(blob: Blob) {
    this.finish(blob.text());
  }
}

let ready = false;
export function setupNodeRuntime(): void {
  if (ready) return;
  ready = true;
  const g = globalThis as unknown as Record<string, unknown>;
  if (typeof g.FileReader === 'undefined') g.FileReader = NodeFileReader;
  // XML based formats (3MF, COLLADA, SVG) are parsed with the browser's DOMParser; linkedom provides it in Node
  if (typeof g.DOMParser === 'undefined') g.DOMParser = LinkeDomParser;
  setIfcWasmPath(assetDir() + path.sep);
}
