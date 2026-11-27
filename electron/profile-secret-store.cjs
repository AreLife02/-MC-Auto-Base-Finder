const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

function createProfileSecretStore({ filePath, safeStorage }) {
  let queue = Promise.resolve();
  const available = () => { try { return Boolean(safeStorage && safeStorage.isEncryptionAvailable()); } catch { return false; } };
  function enqueue(fn) { const result = queue.then(fn); queue = result.catch(() => {}); return result; }
  async function readAll() {
    try {
      const value = JSON.parse(await fs.readFile(filePath, 'utf8'));
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Secret vault format is invalid.');
      return value;
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw new Error('The encrypted character secret vault could not be read.');
    }
  }
  async function writeAll(value) {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const temp = filePath + '.' + crypto.randomUUID() + '.tmp';
    try {
      await fs.writeFile(temp, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temp, filePath);
    } catch (error) { await fs.rm(temp, { force: true }).catch(() => {}); throw error; }
  }
  function encrypt(value) {
    if (!available()) throw new Error('Windows secure storage is unavailable. The server password was not saved.');
    return safeStorage.encryptString(value).toString('base64');
  }
  function decrypt(value) {
    if (!available()) throw new Error('Windows secure storage is unavailable. The server password cannot be read.');
    return safeStorage.decryptString(Buffer.from(value, 'base64'));
  }
  return {
    isAvailable: available,
    set: (id, rawPassword) => enqueue(async () => {
      if (!/^[0-9a-f-]{36}$/i.test(String(id))) throw new Error('Invalid character identifier.');
      const password = String(rawPassword ?? '');
      if (password.length > 256 || /[\r\n\0]/.test(password)) throw new Error('Server password is invalid.');
      const all = await readAll();
      if (!password) delete all[id]; else all[id] = encrypt(password);
      await writeAll(all);
      return { configured: Boolean(password) };
    }),
    get: id => enqueue(async () => {
      const all = await readAll();
      return all[id] ? decrypt(all[id]) : '';
    }),
    has: id => enqueue(async () => Boolean((await readAll())[id])),
    remove: id => enqueue(async () => { const all = await readAll(); delete all[id]; await writeAll(all); }),
    copy: (fromId, toId) => enqueue(async () => {
      const all = await readAll();
      if (all[fromId]) all[toId] = all[fromId]; else delete all[toId];
      await writeAll(all);
    })
  };
}

module.exports = { createProfileSecretStore };
