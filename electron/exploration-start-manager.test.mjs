import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createExplorationStartManager } = require('./exploration-start-manager.cjs');

describe('exploration startup coordination', () => {
  it('shares one in-flight startup promise for the same account', async () => {
    const manager = createExplorationStartManager();
    let calls = 0;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const first = manager.start('account-1', async () => {
      calls += 1;
      await gate;
      return { started: true };
    });
    const second = manager.start('account-1', async () => {
      calls += 1;
      return { started: false };
    });
    expect(first).toBe(second);
    expect(manager.isStarting('account-1')).toBe(true);
    release();
    await expect(first).resolves.toEqual({ started: true });
    expect(calls).toBe(1);
    expect(manager.isStarting('account-1')).toBe(false);
  });

  it('allows cancellation while asynchronous preparation is pending', async () => {
    const manager = createExplorationStartManager();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const pending = manager.start('account-1', async isCancelled => {
      await gate;
      if (isCancelled()) throw new Error('Exploration start was cancelled.');
      return { started: true };
    });
    expect(manager.cancel('account-1')).toBe(true);
    release();
    await expect(pending).rejects.toThrow('cancelled');
    expect(manager.isStarting('account-1')).toBe(false);
  });

  it('keeps startup state isolated between accounts', async () => {
    const manager = createExplorationStartManager();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const pending = manager.start('account-1', async isCancelled => {
      await gate;
      return !isCancelled();
    });
    await expect(manager.start('account-2', async () => 'other')).resolves.toBe('other');
    expect(manager.cancel('account-1')).toBe(true);
    release();
    await expect(pending).resolves.toBe(false);
  });

  it('rejects invalid startup requests', async () => {
    const manager = createExplorationStartManager();
    await expect(manager.start('', async () => true)).rejects.toThrow('Account id');
    await expect(manager.start('account-1', null)).rejects.toThrow('operation');
  });
  it('cancels all pending startups during application shutdown', async () => {
    const manager = createExplorationStartManager();
    let releaseOne;
    let releaseTwo;
    const gateOne = new Promise(resolve => { releaseOne = resolve; });
    const gateTwo = new Promise(resolve => { releaseTwo = resolve; });
    const one = manager.start('one', async isCancelled => {
      await gateOne;
      return !isCancelled();
    });
    const two = manager.start('two', async isCancelled => {
      await gateTwo;
      return !isCancelled();
    });
    manager.cancelAll();
    releaseOne();
    releaseTwo();
    await expect(one).resolves.toBe(false);
    await expect(two).resolves.toBe(false);
    expect(manager.isStarting('one')).toBe(false);
    expect(manager.isStarting('two')).toBe(false);
  });

  it('cleans up after a failed startup and allows a retry', async () => {
    const manager = createExplorationStartManager();
    await expect(manager.start('account-1', async () => {
      throw new Error('startup failed');
    })).rejects.toThrow('startup failed');
    expect(manager.isStarting('account-1')).toBe(false);
    await expect(manager.start('account-1', async () => ({ started: true }))).resolves.toEqual({ started: true });
  });

});
