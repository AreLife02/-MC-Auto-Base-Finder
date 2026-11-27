const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

// Encrypted Microsoft/Xbox/Minecraft token cache.
//
// prismarine-auth (used by Mineflayer) accepts a cache *factory* instead of a
// folder path. This module provides one that stores every cache entry as a
// safeStorage blob (Windows DPAPI, bound to the current Windows user) instead of
// plaintext JSON. Tokens are never written unencrypted: when OS encryption is
// unavailable the cache is kept in memory only (the user signs in again next run).
//
// Older builds wrote plaintext "<sha1>_<cacheName>-cache.json" files. migrateLegacyCache()
// encrypts those in place so existing accounts stay signed in, then overwrites and
// removes the plaintext files.

const BLOB_VERSION = 1;
const ENCRYPTED_SUFFIX = '.enc.json';
const LEGACY_PATTERN = /^[0-9a-f]{40}_(.+)-cache\.json$/i;

function safeName(cacheName) {
  const cleaned = String(cacheName || '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 120);
  if (!cleaned || cleaned.startsWith('.')) throw new Error('Invalid token cache name.');
  return cleaned;
}

function createTokenVault({ safeStorage, fsApi = fs, logger = () => {} }) {
  const isAvailable = () => {
    try { return Boolean(safeStorage && safeStorage.isEncryptionAvailable()); } catch { return false; }
  };

  function seal(value) {
    const encrypted = safeStorage.encryptString(JSON.stringify(value));
    return JSON.stringify({ version: BLOB_VERSION, data: Buffer.from(encrypted).toString('base64') });
  }

  function open(text) {
    const envelope = JSON.parse(text);
    if (!envelope || envelope.version !== BLOB_VERSION || typeof envelope.data !== 'string') throw new Error('Unsupported token cache format.');
    const value = JSON.parse(safeStorage.decryptString(Buffer.from(envelope.data, 'base64')));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Token cache has an unexpected shape.');
    return value;
  }

  async function atomicWrite(filePath, text) {
    const temporary = filePath + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
    try {
      await fsApi.writeFile(temporary, text, { mode: 0o600 });
      await fsApi.rename(temporary, filePath);
    } catch (error) {
      await fsApi.rm(temporary, { force: true }).catch(() => {});
      throw error;
    }
  }

  // Overwrite before unlinking so the plaintext does not simply linger in the file
  // (this cannot guarantee removal from SSD wear-levelling or backups).
  async function shred(filePath) {
    try {
      const info = await fsApi.stat(filePath);
      await fsApi.writeFile(filePath, Buffer.alloc(Math.min(info.size, 1024 * 1024)));
    } catch {}
    await fsApi.rm(filePath, { force: true });
  }

  function createCacheFactory(directory) {
    const caches = new Map();
    return ({ cacheName }) => {
      const name = safeName(cacheName);
      if (caches.has(name)) return caches.get(name);
      const filePath = path.join(directory, name + ENCRYPTED_SUFFIX);
      let memory = null;
      let queue = Promise.resolve();
      const serialized = task => { const run = queue.then(task); queue = run.catch(() => {}); return run; };

      async function load() {
        if (memory) return memory;
        if (!isAvailable()) { memory = {}; return memory; }
        try {
          memory = open(await fsApi.readFile(filePath, 'utf8'));
        } catch (error) {
          if (!error || error.code !== 'ENOENT') {
            // Unreadable (e.g. encrypted for another Windows user): set it aside and sign in again.
            logger('Token cache ' + name + ' could not be decrypted; a new sign-in is required.');
            await fsApi.rename(filePath, filePath + '.unreadable-' + Date.now()).catch(() => {});
          }
          memory = {};
        }
        return memory;
      }

      async function persist() {
        if (!isAvailable()) return; // never fall back to plaintext
        await fsApi.mkdir(directory, { recursive: true });
        await atomicWrite(filePath, seal(memory));
      }

      const cache = {
        getCached: () => serialized(async () => ({ ...(await load()) })),
        setCached: value => serialized(async () => { await load(); memory = { ...(value || {}) }; await persist(); }),
        setCachedPartial: value => serialized(async () => { await load(); memory = { ...memory, ...(value || {}) }; await persist(); }),
        reset: () => serialized(async () => { memory = {}; await fsApi.rm(filePath, { force: true }); })
      };
      caches.set(name, cache);
      return cache;
    };
  }

  // Encrypts legacy plaintext caches found in `directory`. Returns counts; a file
  // is only removed after its encrypted replacement was written and read back.
  async function migrateLegacyCache(directory) {
    const result = { migrated: 0, failed: 0, skipped: 0 };
    let entries;
    try { entries = await fsApi.readdir(directory); } catch { return result; }
    const legacy = entries.filter(entry => LEGACY_PATTERN.test(entry));
    if (!legacy.length) return result;
    if (!isAvailable()) { result.skipped = legacy.length; return result; }
    for (const entry of legacy) {
      const source = path.join(directory, entry);
      try {
        const name = safeName(LEGACY_PATTERN.exec(entry)[1]);
        const target = path.join(directory, name + ENCRYPTED_SUFFIX);
        let existing = null;
        try { existing = open(await fsApi.readFile(target, 'utf8')); } catch {}
        if (!existing) {
          const value = JSON.parse(await fsApi.readFile(source, 'utf8'));
          if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Unexpected legacy cache shape.');
          await atomicWrite(target, seal(value));
          open(await fsApi.readFile(target, 'utf8')); // verify round trip before deleting plaintext
        }
        await shred(source);
        result.migrated += 1;
      } catch (error) {
        result.failed += 1;
        logger('Could not migrate a legacy token cache file: ' + (error.message || String(error)));
      }
    }
    return result;
  }

  async function hasPlaintextTokens(directory) {
    try { return (await fsApi.readdir(directory)).some(entry => LEGACY_PATTERN.test(entry)); } catch { return false; }
  }

  return { isAvailable, createCacheFactory, migrateLegacyCache, hasPlaintextTokens };
}

// Verifies at runtime that the installed prismarine-auth really accepts a cache
// factory (construction performs no network access). If not, the caller must not
// pass a factory to Mineflayer.
function probeCacheFactorySupport(loadModule = () => require(require.resolve('prismarine-auth', { paths: [require.resolve('minecraft-protocol')] }))) {
  try {
    const { Authflow, Titles } = loadModule();
    let calls = 0;
    const factory = () => { calls += 1; return { getCached: async () => ({}), setCached: async () => {}, setCachedPartial: async () => {}, reset: async () => {} }; };
    new Authflow('probe', factory, { authTitle: Titles && Titles.MinecraftNintendoSwitch, flow: 'live', deviceType: 'Nintendo' }, () => {});
    return calls > 0;
  } catch {
    return false;
  }
}

module.exports = { createTokenVault, probeCacheFactorySupport, ENCRYPTED_SUFFIX, LEGACY_PATTERN };
