import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createSessionStartManager } = require('./session-start-manager.cjs');

describe('single-flight bot startup manager', () => {
  it('coalesces concurrent starts for the same account', async () => {
    const manager = createSessionStartManager();
    let release;
    const operation = vi.fn(() => new Promise(resolve => { release = resolve; }));

    const first = manager.start('account-1', operation);
    const second = manager.start('account-1', operation);

    expect(manager.isStarting('account-1')).toBe(true);
    expect(operation).toHaveBeenCalledTimes(0);
    await Promise.resolve();
    expect(operation).toHaveBeenCalledTimes(1);
    release({ started: true, alreadyRunning: false });

    await expect(first).resolves.toEqual({ started: true, alreadyRunning: false });
    await expect(second).resolves.toEqual({ started: true, alreadyRunning: false });
    expect(manager.isStarting('account-1')).toBe(false);
  });

  it('cancels a pending start and exposes cancellation after awaited preparation', async () => {
    const manager = createSessionStartManager();
    let release;
    const preparation = new Promise(resolve => { release = resolve; });
    const operation = vi.fn(async isCancelled => {
      await preparation;
      if (isCancelled()) throw new Error('Bot startup was cancelled.');
      return 'created';
    });

    const pending = manager.start('account-1', operation);
    await Promise.resolve();
    expect(manager.cancel('account-1')).toBe(true);
    release();
    await expect(pending).rejects.toThrow('Bot startup was cancelled.');
    expect(manager.isStarting('account-1')).toBe(false);
    expect(manager.cancel('account-1')).toBe(false);
  });

  it('isolates different account ids and permits retry after a failure', async () => {
    const manager = createSessionStartManager();
    const first = manager.start('one', async () => 'one');
    const second = manager.start('two', async () => 'two');
    await expect(first).resolves.toBe('one');
    await expect(second).resolves.toBe('two');

    await expect(manager.start('one', async () => { throw new Error('startup failed'); })).rejects.toThrow('startup failed');
    await expect(manager.start('one', async () => 'retried')).resolves.toBe('retried');
  });
});
