import { describe, expect, it } from 'vitest';
import { createEmbedBridge, EMBED_COMMANDS, type EmbedMessage } from '../../src/embed/bridge';
import { createMemoryStorage, enterEmbedMode, isEmbedded, isEmbedSearch } from '../../src/embed/mode';
import { embedMayOpen, parentOriginAtLoad } from '../../src/embed/openPolicy';

const PARENT = { id: 'parent' };
const OWN = { ownOrigin: 'https://kubiro.example', basePath: '/' };
const make = (parentParam: string | null = null) => {
  const sent: { m: EmbedMessage; origin: string }[] = [];
  const ran: [string, Record<string, unknown>][] = [];
  const bridge = createEmbedBridge({
    run: async (name, args) => (ran.push([name, args]), { done: name }),
    isParent: (s) => s === PARENT,
    post: (m, origin) => void sent.push({ m, origin }),
    parentParam,
    version: '9.9.9',
    ...OWN,
  });
  return { bridge, sent, ran };
};
const msg = (data: unknown, origin = 'https://site.example', source: unknown = PARENT) => ({ data, origin, source });

describe('embedded mode', () => {
  it('is switched on by ?embed=1 and not by ?embed=0 or without the parameter', () => {
    expect(isEmbedSearch('?embed=1')).toBe(true);
    expect(isEmbedSearch('?open=x&embed')).toBe(true);
    expect(isEmbedSearch('?embed=0')).toBe(false);
    expect(isEmbedSearch('?embed=false')).toBe(false);
    expect(isEmbedSearch('')).toBe(false);
  });

  it('applies only inside a frame: ?embed=1 in a tab of its own is the normal Kubiro', () => {
    const win = (search: string, framed: boolean) => {
      const w = { location: { search } } as unknown as { parent: Window; location: Location };
      w.parent = framed ? ({} as Window) : (w as unknown as Window);
      return w;
    };
    expect(isEmbedded(win('?embed=1', true))).toBe(true);
    expect(isEmbedded(win('?embed=1', false))).toBe(false);
    expect(isEmbedded(win('', true))).toBe(false);
  });

  it('keeps settings in memory only and leaves no IndexedDB', () => {
    const s = createMemoryStorage();
    s.setItem('a', '1');
    expect(s.getItem('a')).toBe('1');
    expect(s.getItem('b')).toBeNull();
    expect(s.length).toBe(1);
    s.removeItem('a');
    expect(s.getItem('a')).toBeNull();
    const win = { localStorage: { getItem: () => 'visitor data' }, sessionStorage: {}, indexedDB: {} } as unknown as Window;
    enterEmbedMode(win);
    expect(win.localStorage.getItem('kubiro_session_id')).toBeNull();
    win.localStorage.setItem('x', 'y');
    expect(win.localStorage.getItem('x')).toBe('y');
    expect((win as unknown as { indexedDB: unknown }).indexedDB).toBeUndefined();
  });
});

describe('which addresses an embedding page may have opened', () => {
  const ctx = { parentOrigin: 'https://site.example', ...OWN };

  it('its own origin, share links and files next to Kubiro', () => {
    expect(embedMayOpen('https://site.example/models/x.glb', ctx)).toBe(true);
    expect(embedMayOpen('https://kubiro.example/samples/a.ifc', ctx)).toBe(true);
    expect(embedMayOpen('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view', ctx)).toBe(true);
    expect(embedMayOpen('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp', ctx)).toBe(true);
    expect(embedMayOpen('https://www.dropbox.com/s/abc/part.ifc', ctx)).toBe(true);
    expect(embedMayOpen('https://1drv.ms/u/s!abc', ctx)).toBe(true);
  });

  it('nothing else: other hosts, other ports, look-alikes, http, sign-in data in the address', () => {
    for (const l of [
      'https://files.company.example/secret.ifc',
      'https://sub.site.example/x.glb',
      'https://site.example:8443/x.glb',
      'https://site.example.evil.example/x.glb',
      'https://www.dropbox.com.evil.example/x.glb',
      'https://user:pw@site.example/x.glb',
      'http://site.example/x.glb',
      'http://www.dropbox.com/s/abc/part.ifc',
      'https://drive.google.com/other',
      'data:text/plain,x',
      'x.glb',
      '',
      null,
    ]) {
      expect(embedMayOpen(l, ctx), String(l)).toBe(false);
    }
  });

  it('while the page is not known, share links only', () => {
    const unknown = { ...ctx, parentOrigin: null };
    expect(embedMayOpen('https://site.example/x.glb', unknown)).toBe(false);
    expect(embedMayOpen('https://www.dropbox.com/s/abc/part.ifc', unknown)).toBe(true);
  });

  it('takes the page from ?parent=, unless the browser says the page is another one', () => {
    const q = `?embed=1&parent=${encodeURIComponent('https://site.example')}`;
    expect(parentOriginAtLoad(q)).toBe('https://site.example');
    expect(parentOriginAtLoad(q, ['https://site.example'])).toBe('https://site.example');
    expect(parentOriginAtLoad(q, ['https://evil.example'])).toBeNull();
    expect(parentOriginAtLoad('?embed=1', ['https://site.example'])).toBeNull();
    expect(parentOriginAtLoad('?parent=https%3A%2F%2Fsite.example%2Fpath')).toBeNull();
  });
});

describe('embed message bridge', () => {
  it('answers hello and requests only to the origin the page itself wrote from, never to "*"', async () => {
    const { bridge, sent } = make();
    await bridge.onMessage(msg({ kubiro: 1, hello: true }));
    expect(sent).toHaveLength(1);
    expect(sent[0].origin).toBe('https://site.example');
    expect(sent[0].m).toMatchObject({ kubiro: 1, event: 'ready', version: '9.9.9' });
    expect(sent.every((x) => x.origin !== '*')).toBe(true);
  });

  it('ignores messages from any window but the page that embeds it, and anything that is not ours', async () => {
    const { bridge, sent, ran } = make();
    await bridge.onMessage(msg({ kubiro: 1, hello: true }, 'https://evil.example', { id: 'other frame' }));
    await bridge.onMessage(msg('hello'));
    await bridge.onMessage(msg(null));
    await bridge.onMessage(msg({ hello: true }));
    await bridge.onMessage(msg({ kubiro: 2, id: 1, command: 'kubiro.models' }));
    expect(sent).toEqual([]);
    expect(ran).toEqual([]);
    expect(bridge.origin()).toBeNull();
  });

  it('runs the commands of the list and refuses every other command, naming it', async () => {
    const { bridge, sent, ran } = make();
    await bridge.onMessage(msg({ kubiro: 1, id: 1, command: 'kubiro.models' }));
    expect(sent[0].m).toEqual({ kubiro: 1, id: 1, ok: true, result: { done: 'kubiro.models' } });
    for (const c of ['kubiro.clashes', 'kubiro.clashSnapshot', 'kubiro.workspaces', 'kubiro.modules', 'someModule.do', '']) {
      await bridge.onMessage(msg({ kubiro: 1, id: c || 'empty', command: c }));
      expect(sent[sent.length - 1].m.ok).toBe(false);
    }
    expect(ran.map((r) => r[0])).toEqual(['kubiro.models']);
    expect(EMBED_COMMANDS).not.toContain('kubiro.clashSnapshot');
  });

  it('opens files of the page itself and share links; one address of a third site refuses the whole request, naming it', async () => {
    const { bridge, sent, ran } = make();
    const open = (id: number, urls: unknown) => bridge.onMessage(msg({ kubiro: 1, id, command: 'kubiro.open', args: { urls } }));
    const good = ['https://site.example/x.glb', 'https://www.dropbox.com/s/abc/part.ifc?dl=0'];
    await open(1, good);
    expect(ran).toEqual([['kubiro.open', { urls: good }]]);
    for (const bad of ['https://files.company.example/secret.ifc', 'http://site.example/x.glb', 'javascript:alert(1)', 'file:///etc/passwd', 5]) {
      await open(2, [good[0], bad]);
      expect(sent[sent.length - 1].m).toMatchObject({ id: 2, ok: false });
      expect(sent[sent.length - 1].m.error).toContain(String(bad));
      expect(sent[sent.length - 1].m.error).toContain('kubiro.openFile');
    }
    for (const none of [[], undefined, 'https://site.example/x.glb', Array(9).fill(good[0])]) {
      await open(3, none);
      expect(sent[sent.length - 1].m).toMatchObject({ id: 3, ok: false });
    }
    expect(ran).toHaveLength(1);
  });

  it('reports a failing command as an error, and a message without an id is not answered', async () => {
    const sent: EmbedMessage[] = [];
    const bridge = createEmbedBridge({ run: async () => { throw new Error('boom'); }, isParent: () => true, post: (m) => void sent.push(m), version: '1', ...OWN });
    await bridge.onMessage(msg({ kubiro: 1, id: 7, command: 'kubiro.models' }));
    expect(sent[0]).toMatchObject({ id: 7, ok: false, error: 'boom' });
    await bridge.onMessage(msg({ kubiro: 1, command: 'kubiro.models' }));
    expect(sent).toHaveLength(1);
  });

  it('sends events only once it knows the page: after its first message, or when ?parent= names it', async () => {
    const early = make();
    early.bridge.emit('select', { selection: null });
    expect(early.sent).toEqual([]);
    await early.bridge.onMessage(msg({ kubiro: 1, hello: true }));
    early.bridge.emit('select', { selection: null });
    expect(early.sent[early.sent.length - 1].m).toMatchObject({ event: 'select' });

    const named = make('https://site.example');
    named.bridge.emit('ready');
    expect(named.sent[0].origin).toBe('https://site.example');
    // with ?parent= named, a message from any other origin is not the page
    await named.bridge.onMessage(msg({ kubiro: 1, id: 1, command: 'kubiro.models' }, 'https://other.example'));
    expect(named.ran).toEqual([]);
    expect(named.sent).toHaveLength(1);
    // a ?parent= that is not an origin is not used
    const bad = make('https://site.example/path');
    bad.bridge.emit('ready');
    expect(bad.sent).toEqual([]);
  });

  it('does not answer a page without an origin (a local file)', async () => {
    const { bridge, sent } = make();
    await bridge.onMessage(msg({ kubiro: 1, hello: true }, 'null'));
    expect(sent).toEqual([]);
  });
});
