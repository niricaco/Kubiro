import { describe, expect, it } from 'vitest';
import { yieldNow } from '../../src/utils/yieldNow';

describe('yieldNow', () => {
  it('resolves every waiter, in order', async () => {
    const order: number[] = [];
    await Promise.all([yieldNow().then(() => order.push(1)), yieldNow().then(() => order.push(2)), yieldNow().then(() => order.push(3))]);
    expect(order).toEqual([1, 2, 3]);
  });
  it('does not rely on timers', async () => {
    const real = globalThis.setTimeout;
    (globalThis as any).setTimeout = () => {
      throw new Error('timer used');
    };
    try {
      await yieldNow();
    } finally {
      globalThis.setTimeout = real;
    }
  });
});
