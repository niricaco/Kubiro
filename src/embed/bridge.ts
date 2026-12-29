// The message interface of an embedded Kubiro (see docs/embedding.md). The page that shows Kubiro in an <iframe> sends
// requests and hears events; nobody else is listened to. Replies and events go to the origin the page's own messages came
// from (or to the one named in `?parent=`), never to "*".
//
//   page -> Kubiro   { kubiro: 1, hello: true }                                  start; Kubiro answers with a "ready" event
//   page -> Kubiro   { kubiro: 1, id, command: 'kubiro.open', args: { urls } }   Kubiro answers { kubiro: 1, id, ok, result | error }
//   Kubiro -> page   { kubiro: 1, event: 'ready' | 'select' | 'models', ... }

import { embedMayOpen, isOrigin } from './openPolicy';

/** The commands a page may run: what shows and looks at a model, nothing that reads the visitor's data or changes settings. */
export const EMBED_COMMANDS = [
  'kubiro.open',
  'kubiro.openFile',
  'kubiro.setVisible',
  'kubiro.models',
  'kubiro.elements',
  'kubiro.element',
  'kubiro.selection',
  'kubiro.camera',
  'kubiro.setCamera',
  'kubiro.focus',
] as const;

export interface EmbedMessage {
  kubiro: 1;
  [k: string]: unknown;
}

export interface BridgeDeps {
  /** Runs a Kubiro command (window.kubiro.run). */
  run: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  /** Is this window the page that embeds Kubiro? */
  isParent: (source: unknown) => boolean;
  /** Sends to the parent, to this origin only. */
  post: (message: EmbedMessage, origin: string) => void;
  /** The origin given with `?parent=`, if any (events can then go out before the page has said anything). */
  parentParam?: string | null;
  version: string;
  /** Where Kubiro is served from: its own files may be opened. */
  ownOrigin: string;
  basePath: string;
}

/** Lets a request through only when every address in it may be opened for this page (see openPolicy.ts). */
const checkedOpen = (args: Record<string, unknown>, deps: BridgeDeps, parentOrigin: string | null): Record<string, unknown> => {
  const urls: unknown[] = Array.isArray(args.urls) ? args.urls : [];
  if (urls.length === 0) throw new Error('urls must hold at least one https address');
  if (urls.length > 8) throw new Error('urls may hold at most 8 addresses');
  const ctx = { parentOrigin, ownOrigin: deps.ownOrigin, basePath: deps.basePath };
  const refused = urls.filter((u) => !embedMayOpen(u, ctx));
  if (refused.length > 0) {
    throw new Error(
      `Not opened: ${refused.map((u) => String(u).slice(0, 200)).join(', ')}. An embedded Kubiro opens https addresses of the page's own origin and public ` +
        'Google Drive, Dropbox or OneDrive share links; fetch any other file in the page and hand it over with kubiro.openFile',
    );
  }
  return { urls };
};

export function createEmbedBridge(deps: BridgeDeps) {
  let parentOrigin: string | null = isOrigin(deps.parentParam) ? deps.parentParam : null;
  const send = (m: Omit<EmbedMessage, 'kubiro'>) => {
    if (parentOrigin) deps.post({ kubiro: 1, ...m }, parentOrigin);
  };

  return {
    /** The window's "message" handler. */
    async onMessage(ev: { data: unknown; origin: string; source: unknown }) {
      if (!deps.isParent(ev.source)) return;
      const d = ev.data as Record<string, unknown> | null;
      if (!d || typeof d !== 'object' || d.kubiro !== 1) return;
      // a page that was named with ?parent= can only be that page; otherwise the first message says who the page is
      if (parentOrigin !== null && ev.origin !== parentOrigin) return;
      if (parentOrigin === null) {
        if (!isOrigin(ev.origin)) return; // a page without an origin (a local file) cannot be answered safely
        parentOrigin = ev.origin;
      }
      if (d.hello === true) {
        send({ event: 'ready', version: deps.version, commands: [...EMBED_COMMANDS] });
        return;
      }
      const id = d.id;
      if (typeof id !== 'string' && typeof id !== 'number') return;
      const command = d.command;
      if (typeof command !== 'string' || !(EMBED_COMMANDS as readonly string[]).includes(command)) {
        send({ id, ok: false, error: `Command not available here: ${String(command)}` });
        return;
      }
      try {
        let args = d.args && typeof d.args === 'object' && !Array.isArray(d.args) ? (d.args as Record<string, unknown>) : {};
        if (command === 'kubiro.open') args = checkedOpen(args, deps, parentOrigin);
        const result = await deps.run(command, args);
        send({ id, ok: true, result });
      } catch (e) {
        send({ id, ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    },
    /** Tells the page something happened (selection, models); nothing is sent before the page's origin is known. */
    emit(event: string, data: Record<string, unknown> = {}) {
      send({ event, ...data });
    },
    origin: () => parentOrigin,
  };
}
