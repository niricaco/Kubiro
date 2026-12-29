import { describe, expect, it } from 'vitest';
import { createEmbedBridge, EMBED_COMMANDS, type EmbedMessage } from '../../src/embed/bridge';
import { createMemoryStorage, enterEmbedMode, isEmbedSearch } from '../../src/embed/mode';

const PARENT = { id: 'parent' };
const make = (parentParam: string | null = null) => {
  const sent: { m: EmbedMessage; origin: string }[] = [];
  const ran: [string, Record<string, unknown>][] = [];
  const bridge = createEmbedBridge({
    run: async (name, args) => (ran.push([name, args]), { done: name }),
    isParent: (s) => s === PARENT,
    post: (m, origin) => void sent.push({ m, origin }),
    parentParam,
    version: '9.9.9',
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

  it('opens https addresses only', async () => {
    const { bridge, sent, ran } = make();
    await bridge.onMessage(msg({ kubiro: 1, id: 1, command: 'kubiro.open', args: { urls: ['https://a.example/x.glb', 'http://b.example/y.glb', 'javascript:alert(1)', 'file:///etc/passwd', 5] } }));
    expect(ran).toEqual([['kubiro.open', { urls: ['https://a.example/x.glb'] }]]);
    await bridge.onMessage(msg({ kubiro: 1, id: 2, command: 'kubiro.open', args: { urls: ['http://b.example/y.glb'] } }));
    expect(sent[sent.length - 1].m.ok).toBe(false);
    expect(ran).toHaveLength(1);
  });

  it('reports a failing command as an error, and a message without an id is not answered', async () => {
    const sent: EmbedMessage[] = [];
    const bridge = createEmbedBridge({ run: async () => { throw new Error('boom'); }, isParent: () => true, post: (m) => void sent.push(m), version: '1' });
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
