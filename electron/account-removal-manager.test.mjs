import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createAccountRemovalManager } = require('./account-removal-manager.cjs');

describe('per-profile account removal lifecycle', () => {
  it('locks a profile while its removal is pending', async () => {
    const manager = createAccountRemovalManager();
    let release;
    const removal = manager.run('account-1', () => new Promise(resolve => { release = resolve; }));
    await Promise.resolve();
    expect(manager.isRemoving('account-1')).toBe(true);
    await expect(manager.run('account-1', async () => 'duplicate')).rejects.toThrow('already in progress');
    await expect(manager.run('account-2', async () => 'independent')).resolves.toBe('independent');
    release();
    await removal;
    expect(manager.isRemoving('account-1')).toBe(false);
  });

  it('releases the profile lock when removal fails', async () => {
    const manager = createAccountRemovalManager();
    await expect(manager.run('account-1', async () => { throw new Error('disk failure'); })).rejects.toThrow('disk failure');
    expect(manager.isRemoving('account-1')).toBe(false);
    await expect(manager.run('account-1', async () => 'retry')).resolves.toBe('retry');
  });
});
