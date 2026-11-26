import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { createTokenVault, probeCacheFactorySupport } = require('./token-vault.cjs');

// Stand-in for Electron safeStorage: a reversible transform that is clearly not plaintext.
function fakeSafeStorage({ available = true, key = 7 } = {}) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: text => Buffer.from(Buffer.from(text, 'utf8').map(byte => byte ^ key)),
    decryptString: buffer => {
      if (buffer.length && buffer[0] === 0xff && buffer[1] === 0xff) throw new Error('wrong user');
      return Buffer.from(Buffer.from(buffer).map(byte => byte ^ key)).toString('utf8');
    }
  };
}

const directories = [];
afterEach(async () => { while (directories.length) await rm(directories.pop(), { recursive: true, force: true }); });
async function workspace() {
  const directory = await mkdtemp(join(tmpdir(), 'mc-finder-vault-'));
  directories.push(directory);
  return directory;
}
const SECRET = 'eyJhbGciOiJSUzI1NiJ9.super-secret-refresh-token';

describe('encrypted token cache', () => {
  it('round-trips values and never writes the token in plaintext', async () => {
    const directory = await workspace();
    const vault = createTokenVault({ safeStorage: fakeSafeStorage() });
    const cache = vault.createCacheFactory(directory)({ cacheName: 'live_msa' });
    expect(await cache.getCached()).toEqual({});
    await cache.setCached({ token: { refresh_token: SECRET } });
    const names = await readdir(directory);
    expect(names).toEqual(['live_msa.enc.json']);
    expect((await readFile(join(directory, names[0]), 'utf8')).includes(SECRET)).toBe(false);
    const reopened = createTokenVault({ safeStorage: fakeSafeStorage() }).createCacheFactory(directory)({ cacheName: 'live_msa' });
    expect((await reopened.getCached()).token.refresh_token).toBe(SECRET);
  });

  it('merges partial updates, serializes concurrent writes and supports reset', async () => {
    const directory = await workspace();
    const cache = createTokenVault({ safeStorage: fakeSafeStorage() }).createCacheFactory(directory)({ cacheName: 'mca' });
    await Promise.all(Array.from({ length: 10 }, (_, index) => cache.setCachedPartial({ ['k' + index]: index })));
    const value = await cache.getCached();
    expect(Object.keys(value)).toHaveLength(10);
    await cache.reset();
    expect(await cache.getCached()).toEqual({});
    expect(await readdir(directory)).toEqual([]);
  });

  it('keeps tokens in memory only, and writes no file, when OS encryption is unavailable', async () => {
    const directory = await workspace();
    const cache = createTokenVault({ safeStorage: fakeSafeStorage({ available: false }) }).createCacheFactory(directory)({ cacheName: 'xbl' });
    await cache.setCached({ token: SECRET });
    expect((await cache.getCached()).token).toBe(SECRET);
    expect(await readdir(directory)).toEqual([]);
  });

  it('sets aside a blob that cannot be decrypted instead of crashing', async () => {
    const directory = await workspace();
    const storage = fakeSafeStorage();
    const messages = [];
    const vault = createTokenVault({ safeStorage: storage, logger: message => messages.push(message) });
    await writeFile(join(directory, 'msa.enc.json'), JSON.stringify({ version: 1, data: Buffer.from([0xff, 0xff, 1]).toString('base64') }));
    const cache = vault.createCacheFactory(directory)({ cacheName: 'msa' });
    expect(await cache.getCached()).toEqual({});
    expect((await readdir(directory)).some(name => name.startsWith('msa.enc.json.unreadable-'))).toBe(true);
    expect(messages).toHaveLength(1);
    expect(messages[0].includes(SECRET)).toBe(false);
  });

  it('rejects path-like cache names', async () => {
    const vault = createTokenVault({ safeStorage: fakeSafeStorage() });
    const factory = vault.createCacheFactory('/tmp/unused');
    expect(() => factory({ cacheName: '..' })).toThrow();
    expect(() => factory({ cacheName: '' })).toThrow();
    expect(() => factory({ cacheName: '../../evil' })).toThrow();
    const safe = await workspace();
    await vault.createCacheFactory(safe)({ cacheName: 'a/b' }).setCached({ a: 1 });
    expect(await readdir(safe)).toEqual(['a_b.enc.json']);
  });
});

describe('legacy plaintext cache migration', () => {
  const sha = 'a'.repeat(40);

  it('encrypts old files, keeps the values usable and removes the plaintext', async () => {
    const directory = await workspace();
    await writeFile(join(directory, sha + '_live_msa-cache.json'), JSON.stringify({ token: { refresh_token: SECRET } }));
    await writeFile(join(directory, sha + '_mca-cache.json'), JSON.stringify({ mca: { access_token: 'abc' } }));
    await writeFile(join(directory, 'unrelated.txt'), 'keep');
    const vault = createTokenVault({ safeStorage: fakeSafeStorage() });
    expect(await vault.hasPlaintextTokens(directory)).toBe(true);
    expect(await vault.migrateLegacyCache(directory)).toEqual({ migrated: 2, failed: 0, skipped: 0 });
    expect(await vault.hasPlaintextTokens(directory)).toBe(false);
    expect((await readdir(directory)).sort()).toEqual(['live_msa.enc.json', 'mca.enc.json', 'unrelated.txt']);
    const migrated = await vault.createCacheFactory(directory)({ cacheName: 'live_msa' }).getCached();
    expect(migrated.token.refresh_token).toBe(SECRET);
    for (const name of await readdir(directory)) expect((await readFile(join(directory, name), 'utf8')).includes(SECRET)).toBe(false);
  });

  it('leaves legacy files untouched when encryption is unavailable', async () => {
    const directory = await workspace();
    await writeFile(join(directory, sha + '_msa-cache.json'), JSON.stringify({ token: SECRET }));
    const result = await createTokenVault({ safeStorage: fakeSafeStorage({ available: false }) }).migrateLegacyCache(directory);
    expect(result).toEqual({ migrated: 0, failed: 0, skipped: 1 });
    expect(await readdir(directory)).toEqual([sha + '_msa-cache.json']);
  });

  it('does not delete a plaintext file it failed to convert', async () => {
    const directory = await workspace();
    await writeFile(join(directory, sha + '_msa-cache.json'), '{ not json');
    const result = await createTokenVault({ safeStorage: fakeSafeStorage() }).migrateLegacyCache(directory);
    expect(result.failed).toBe(1);
    expect(await readdir(directory)).toEqual([sha + '_msa-cache.json']);
  });

  it('is a no-op for a missing directory and idempotent when run twice', async () => {
    const vault = createTokenVault({ safeStorage: fakeSafeStorage() });
    expect(await vault.migrateLegacyCache('/definitely/not/here')).toEqual({ migrated: 0, failed: 0, skipped: 0 });
    const directory = await workspace();
    await writeFile(join(directory, sha + '_msa-cache.json'), JSON.stringify({ token: SECRET }));
    await vault.migrateLegacyCache(directory);
    expect(await vault.migrateLegacyCache(directory)).toEqual({ migrated: 0, failed: 0, skipped: 0 });
  });
});

describe('prismarine-auth cache-factory probe', () => {
  it('reports support only when the library actually calls the factory', () => {
    const calls = [];
    const supporting = () => ({ Titles: { MinecraftNintendoSwitch: 't' }, Authflow: class { constructor(_u, cache) { calls.push(typeof cache); cache({ cacheName: 'msa' }); } } });
    const ignoring = () => ({ Titles: {}, Authflow: class { constructor() {} } });
    const missing = () => { throw new Error('not installed'); };
    expect(probeCacheFactorySupport(supporting)).toBe(true);
    expect(calls).toEqual(['function']);
    expect(probeCacheFactorySupport(ignoring)).toBe(false);
    expect(probeCacheFactorySupport(missing)).toBe(false);
  });
});

// Runs against the real library whenever dependencies are installed (npm ci), so an
// incompatible prismarine-auth upgrade fails `npm test` instead of breaking sign-in.
let realLibraryAvailable = true;
try { require(require.resolve('prismarine-auth', { paths: [require.resolve('minecraft-protocol')] })); } catch { realLibraryAvailable = false; }
(realLibraryAvailable ? describe : describe.skip)('installed prismarine-auth', () => {
  it('accepts the encrypted cache factory', () => {
    expect(probeCacheFactorySupport()).toBe(true);
  });
});
