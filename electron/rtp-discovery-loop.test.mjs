import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createRtpDiscoveryLoop, DEFAULT_RTP_DISCOVERY_INTERVAL_MS } = require('./rtp-discovery-loop.cjs');

describe('repeated RTP discovery loop', () => {
  it('performs the first hop immediately and schedules later hops at a bounded interval', async () => {
    vi.useFakeTimers();
    try {
      let hops = 0;
      const onHop = vi.fn();
      const loop = createRtpDiscoveryLoop({
        intervalMs: 5000,
        performHop: async () => ({ hop: ++hops }),
        onHop
      });
      const run = loop.start();
      await expect(run.firstHop).resolves.toEqual({ hop: 1 });
      expect(hops).toBe(1);
      await vi.advanceTimersByTimeAsync(5000);
      expect(hops).toBe(2);
      expect(onHop).toHaveBeenNthCalledWith(2, { hop: 2 }, 2);
      expect(loop.cancel()).toBe(true);
      await expect(run.done).resolves.toBe(2);
      expect(loop.isRunning()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reuses the active run instead of starting a second concurrent loop', async () => {
    vi.useFakeTimers();
    try {
      let hops = 0;
      const loop = createRtpDiscoveryLoop({
        intervalMs: 5000,
        performHop: async () => ({ hop: ++hops })
      });
      const first = loop.start();
      const duplicate = loop.start();
      expect(duplicate.started).toBe(false);
      expect(duplicate.firstHop).toBe(first.firstHop);
      expect(duplicate.done).toBe(first.done);
      await expect(first.firstHop).resolves.toEqual({ hop: 1 });
      expect(hops).toBe(1);
      expect(loop.cancel()).toBe(true);
      await expect(first.done).resolves.toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not schedule another hop when cancellation arrives during an active hop', async () => {
    vi.useFakeTimers();
    try {
      let finishHop;
      let hops = 0;
      const loop = createRtpDiscoveryLoop({
        performHop: () => new Promise(resolve => {
          hops += 1;
          finishHop = resolve;
        })
      });
      const run = loop.start();
      expect(hops).toBe(1);
      expect(loop.cancel()).toBe(true);
      finishHop({ hop: 1 });
      await expect(run.firstHop).rejects.toThrow('cancelled before the first teleport');
      await expect(run.done).resolves.toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels the dwell timer without starting another teleport', async () => {
    vi.useFakeTimers();
    try {
      let hops = 0;
      const loop = createRtpDiscoveryLoop({ performHop: async () => ++hops });
      const run = loop.start();
      await expect(run.firstHop).resolves.toBe(1);
      expect(loop.cancel()).toBe(true);
      await expect(run.done).resolves.toBe(1);
      await vi.advanceTimersByTimeAsync(DEFAULT_RTP_DISCOVERY_INTERVAL_MS * 2);
      expect(hops).toBe(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('can start a fresh loop after the cancelled in-flight hop has settled', async () => {
    vi.useFakeTimers();
    try {
      let finishFirst;
      const firstLoop = createRtpDiscoveryLoop({
        performHop: () => new Promise(resolve => { finishFirst = resolve; })
      });
      const firstRun = firstLoop.start();
      expect(firstLoop.cancel()).toBe(true);
      finishFirst({ hop: 'cancelled' });
      await expect(firstRun.firstHop).rejects.toThrow('cancelled before the first teleport');
      await expect(firstRun.done).resolves.toBe(0);
      expect(firstLoop.isRunning()).toBe(false);

      const secondLoop = createRtpDiscoveryLoop({ performHop: async () => ({ hop: 'fresh' }) });
      const secondRun = secondLoop.start();
      await expect(secondRun.firstHop).resolves.toEqual({ hop: 'fresh' });
      expect(secondLoop.cancel()).toBe(true);
      await expect(secondRun.done).resolves.toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a failed first teleport and rejects the startup result', async () => {
    const failure = new Error('RTP timed out');
    const onError = vi.fn();
    const loop = createRtpDiscoveryLoop({
      performHop: async () => { throw failure; },
      onError
    });
    const run = loop.start();
    await expect(run.firstHop).rejects.toBe(failure);
    await expect(run.done).rejects.toBe(failure);
    expect(onError).toHaveBeenCalledWith(failure, 0);
    expect(loop.isRunning()).toBe(false);
  });

  it('stops after a later teleport fails and reports the hop count', async () => {
    vi.useFakeTimers();
    try {
      let hops = 0;
      const failure = new Error('second RTP failed');
      const onError = vi.fn();
      const loop = createRtpDiscoveryLoop({
        intervalMs: 5000,
        performHop: async () => {
          hops += 1;
          if (hops === 2) throw failure;
          return hops;
        },
        onError
      });
      const run = loop.start();
      await expect(run.firstHop).resolves.toBe(1);
      await vi.advanceTimersByTimeAsync(5000);
      await expect(run.done).rejects.toBe(failure);
      expect(onError).toHaveBeenCalledWith(failure, 1);
      expect(loop.isRunning()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('settles cancellation when timer cleanup throws and handles a zero timer handle', async () => {
    let scheduled;
    const clearTimer = vi.fn(() => { throw new Error('timer already cleared'); });
    const loop = createRtpDiscoveryLoop({
      performHop: async () => 'first',
      setTimeout: callback => { scheduled = callback; return 0; },
      clearTimeout: clearTimer
    });
    const run = loop.start();
    await expect(run.firstHop).resolves.toBe('first');
    expect(loop.cancel()).toBe(true);
    await expect(run.done).resolves.toBe(1);
    expect(clearTimer).toHaveBeenCalledWith(0);
    expect(loop.isRunning()).toBe(false);
  });

});
