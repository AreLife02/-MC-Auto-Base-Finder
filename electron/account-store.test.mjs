import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { createAccountStore, normalizeAccounts } = require('./account-store.cjs');
let directories = [];

afterEach(async () => {
  await Promise.all(directories.map(directory => rm(directory, { recursive: true, force: true })));
  directories = [];
});

async function temporaryStore() {
  const directory = await mkdtemp(join(tmpdir(), 'mc-finder-accounts-'));
  directories.push(directory);
  return { directory, file: join(directory, 'accounts.json') };
}

describe('serialized account persistence', () => {
  it('filters malformed profile records while retaining valid profiles', () => {
    expect(normalizeAccounts([{ id: 'valid', name: 'Valid' }, null, {}, { id: 42 }])).toEqual([{ id: 'valid', name: 'Valid' }]);
    expect(() => normalizeAccounts([{ invalid: true }])).toThrow('no valid account profiles');
  });
  it('keeps concurrent account additions instead of overwriting each other', async () => {
    const { file } = await temporaryStore();
    const store = createAccountStore(file);
    await Promise.all([
      store.update(accounts => [...accounts, { id: 'a', name: 'Alpha' }]),
      store.update(accounts => [...accounts, { id: 'b', name: 'Beta' }]),
      store.update(accounts => [...accounts, { id: 'c', name: 'Gamma' }])
    ]);
    expect((await store.read()).map(account => account.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('writes a recoverable backup before replacing existing account data', async () => {
    const { file } = await temporaryStore();
    const store = createAccountStore(file);
    await store.write([{ id: 'a', name: 'Alpha' }]);
    await store.write([{ id: 'a', name: 'Alpha updated' }]);
    const backup = JSON.parse(await readFile(file + '.bak', 'utf8'));
    expect(backup[0].name).toBe('Alpha');
    expect((await store.read())[0].name).toBe('Alpha updated');
  });

  it('recovers from a malformed primary file using the last valid backup', async () => {
    const { file } = await temporaryStore();
    const store = createAccountStore(file);
    await store.write([{ id: 'a', name: 'Alpha' }]);
    await store.write([{ id: 'a', name: 'Alpha updated' }]);
    await writeFile(file, '{broken json', 'utf8');
    expect((await store.read())[0].name).toBe('Alpha');
    await store.update(accounts => [...accounts, { id: 'b', name: 'Beta' }]);
    const backup = JSON.parse(await readFile(file + '.bak', 'utf8'));
    expect(backup[0].name).toBe('Alpha');
    expect((await store.read()).map(account => account.id).sort()).toEqual(['a', 'b']);
  });

  it('recovers the backup when the primary account file is missing', async () => {
    const { file } = await temporaryStore();
    const store = createAccountStore(file);
    await store.write([{ id: 'a', name: 'Alpha' }]);
    await store.write([{ id: 'a', name: 'Alpha updated' }]);
    await rm(file);
    expect((await store.read())[0].name).toBe('Alpha');
  });

  it('recovers a nonempty primary array with no valid profiles without overwriting its backup', async () => {
    const { file } = await temporaryStore();
    const store = createAccountStore(file);
    await store.write([{ id: 'a', name: 'Alpha' }]);
    await store.write([{ id: 'a', name: 'Alpha updated' }]);
    await writeFile(file, JSON.stringify([{ invalid: true }, { id: 42 }]), 'utf8');

    expect((await store.read()).map(account => account.name)).toEqual(['Alpha']);
    await store.update(accounts => [...accounts, { id: 'b', name: 'Beta' }]);
    expect((await store.read()).map(account => account.id).sort()).toEqual(['a', 'b']);
    expect(JSON.parse(await readFile(file + '.bak', 'utf8'))[0].name).toBe('Alpha');
  });

  it('does not silently replace malformed account data when no backup exists', async () => {
    const { file } = await temporaryStore();
    await writeFile(file, '{broken json', 'utf8');
    const store = createAccountStore(file);
    await expect(store.read()).rejects.toThrow('corrupted');
  });
  it('flush waits for an in-flight account update to finish', async () => {
    const { file } = await temporaryStore();
    const store = createAccountStore(file);
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const update = store.update(async accounts => {
      await gate;
      return [...accounts, { id: 'pending', name: 'Pending profile' }];
    });
    let flushed = false;
    const flush = store.flush().then(() => { flushed = true; });
    await Promise.resolve();
    expect(flushed).toBe(false);
    release();
    await Promise.all([update, flush]);
    expect(flushed).toBe(true);
    expect((await store.read()).map(account => account.id)).toEqual(['pending']);
  });

});
