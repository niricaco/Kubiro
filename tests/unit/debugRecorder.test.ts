import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('debug recorder privacy', () => {
  const src = readFileSync('src/utils/debugRecorder.ts', 'utf8');
  it('never uploads anything', () => {
    expect(src).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|WebSocket/);
  });
  it('does not record typed text, only that a key was pressed', () => {
    expect(src).toMatch(/typing \? 'typing'/);
    expect(src).not.toMatch(/e\.key\b/);
    expect(src).not.toMatch(/\.value\b/);
  });
  it('is off until started and screenshots are opt-in', () => {
    expect(src).toMatch(/private on = false/);
    expect(src).toMatch(/screenshots: false, fileNames: false/);
    expect(src).toMatch(/if \(opts\.screenshots\)/);
  });
});
