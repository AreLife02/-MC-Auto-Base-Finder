import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { waitForLoadedArea } = require('./world-readiness.cjs');

class Position {
  constructor(x, y, z) { this.x = x; this.y = y; this.z = z; }
}

function botWithBlocks(blockAt) {
  return {
    entity: { position: new Position(10.8, 64, -3.2) },
    blockAt
  };
}

describe('loaded-world readiness after teleport', () => {
  it('waits until both feet and floor positions are available', async () => {
    let calls = 0;
    const bot = botWithBlocks(() => (++calls < 3 ? null : { name: 'air' }));
    const sleep = vi.fn(async () => {});
    await expect(waitForLoadedArea(bot, { sleep, now: () => 0, timeoutMs: 1000 })).resolves.toBe(true);
    expect(calls).toBe(4);
    expect(sleep).toHaveBeenCalled();
  });

  it('aborts promptly when the RTP pipeline is cancelled', async () => {
    await expect(waitForLoadedArea(botWithBlocks(() => null), {
      isCancelled: () => true,
      now: () => 0,
      sleep: async () => {}
    })).rejects.toThrow('RTP request cancelled');
  });

  it('times out when the new area never becomes available', async () => {
    let clock = 0;
    await expect(waitForLoadedArea(botWithBlocks(() => null), {
      timeoutMs: 1000,
      pollMs: 250,
      now: () => clock,
      sleep: async ms => { clock += ms; }
    })).rejects.toThrow('new area did not load');
  });

  it('rejects a disconnected bot instead of waiting indefinitely', async () => {
    await expect(waitForLoadedArea({ entity: null }, { now: () => 0 })).rejects.toThrow('Bot disconnected');
  });
});
