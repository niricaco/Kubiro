import { describe, expect, it } from 'vitest';
import { parseWorkspaceState, writeWorkspaceState, readWorkspaceState, type WorkspaceState } from '../../src/utils/workspaceState';
import { pickOrphans } from '../../src/utils/session';

const planes = { x: { enabled: false, position: 1, flip: false }, y: { enabled: true, position: 2, flip: true }, z: { enabled: false, position: 3, flip: false } };
const state: WorkspaceState = {
  version: 1, camera: { position: [1, 2, 3], target: [4, 5, 6] }, navMode: 'walk', walkSpeed: 12,
  sectionEnabled: true, sectionPlanes: planes, hiddenTypes: ['IfcWall'], hiddenStoreys: ['L1'], hiddenModels: ['a.ifc'],
  xrayMode: true, colorByCategory: false, colorOverrideAll: true, categoryColors: { IfcWall: '#ff0000' }, showGrid: false,
  activeTab: 'clash', inspectorOpen: false, dockCollapsed: true, selection: { fileName: 'a.ifc', expressID: 42 }, fileOrder: ['b.ifc', 'pdf:plan'],
};

describe('workspace state', () => {
  it('round-trips through storage', () => {
    const mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    writeWorkspaceState(state, st);
    expect(readWorkspaceState(st)).toEqual(state);
  });
  it('rejects garbage and bad parts', () => {
    expect(parseWorkspaceState(null)).toBeNull();
    expect(parseWorkspaceState('{nope')).toBeNull();
    expect(parseWorkspaceState('{"version":2}')).toBeNull();
    const p = parseWorkspaceState(JSON.stringify({ ...state, camera: { position: [1, 'x', 3], target: [0, 0, 0] }, activeTab: 'bogus' }))!;
    expect(p.camera).toBeNull();
    expect(p.activeTab).toBe('models');
  });
});

describe('session orphan detection', () => {
  const DAY = 24 * 3600_000;
  const now = 100 * DAY;
  const sessions = [
    { sessionId: 'me', lastSeen: 0 },
    { sessionId: 'open', lastSeen: now - 40 * DAY },
    { sessionId: 'closedOld', lastSeen: now - 31 * DAY },
    { sessionId: 'closedRecent', lastSeen: now - 2 * DAY },
  ];
  it('keeps closed sessions for 30 days, deletes older lock-less ones', () => {
    expect(pickOrphans(sessions, new Set(['open']), now, 'me')).toEqual(['closedOld']);
  });
  it('an explicit grace of 0 treats every lock-less session as closed', () => {
    expect(pickOrphans(sessions, new Set(['open']), now, 'me', 0)).toEqual(['closedOld', 'closedRecent']);
  });
  it('never removes the current session', () => {
    expect(pickOrphans(sessions, new Set(), now, 'me', 0)).not.toContain('me');
  });
  it('falls back to age only without Web Locks', () => {
    expect(pickOrphans(sessions, null, now, 'me')).toEqual(['open', 'closedOld']);
  });
});
