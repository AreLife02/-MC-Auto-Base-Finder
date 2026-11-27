const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function normalizeAccounts(accounts) {
  if (!Array.isArray(accounts)) throw new Error('Account data must be a JSON array.');
  const valid = [];
  for (const account of accounts) {
    try {
      if (!account || typeof account !== 'object' || Array.isArray(account) ||
        typeof account.id !== 'string' || !account.id.trim() || account.id.length > 64 ||
        typeof account.name !== 'string' || !account.name.trim() || account.name.length > 40 ||
        typeof account.host !== 'string' || !account.host.trim() || account.host.length > 253 || /[\s/]/.test(account.host) ||
        !Number.isInteger(account.port) || account.port < 1 || account.port > 65535 ||
        typeof account.version !== 'string' || !account.version.trim() || account.version.length > 24) continue;
      if (account.authType !== undefined && account.authType !== 'microsoft' && account.authType !== 'offline') continue;
      if (account.authType === 'offline' && !(typeof account.username === 'string' && /^[A-Za-z0-9_]{3,16}$/.test(account.username))) continue;
      valid.push({ ...account });
    } catch {
      // Ignore malformed records while retaining other recoverable profiles.
    }
  }
  if (accounts.length > 0 && valid.length === 0) {
    throw new Error('Account data contains no valid account profiles.');
  }
  return valid;
}

function createAccountStore(filePath) {
  const backupPath = filePath + '.bak';
  let queue = Promise.resolve();

  async function readFile(file) {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    return normalizeAccounts(parsed);
  }

  async function readDirect() {
    try {
      return await readFile(filePath);
    } catch (error) {
      const primaryMissing = Boolean(error && error.code === 'ENOENT');
      try {
        return await readFile(backupPath);
      } catch (backupError) {
        if (backupError && backupError.code === 'ENOENT') {
          if (primaryMissing) return [];
          throw new Error('Account data is corrupted and no backup is available: ' + (error.message || String(error)));
        }
        throw new Error('Account data and its backup are unreadable: ' + (backupError.message || String(backupError)));
      }
    }
  }

  async function writeDirect(accounts) {
    const snapshot = normalizeAccounts(accounts);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const suffix = process.pid + '.' + randomUUID();
    const temporaryPath = filePath + '.' + suffix + '.tmp';
    const backupTemporaryPath = backupPath + '.' + suffix + '.tmp';
    try {
      let hasValidPrimary = false;
      try {
        const current = JSON.parse(await fs.readFile(filePath, 'utf8'));
        normalizeAccounts(current);
        hasValidPrimary = true;
      } catch (error) {
        const recoverablePrimary = error && (
          error.code === 'ENOENT' ||
          error instanceof SyntaxError ||
          error.message === 'Account data must be a JSON array.' ||
          error.message === 'Account data contains no valid account profiles.'
        );
        if (!recoverablePrimary) throw error;
      }
      if (hasValidPrimary) {
        await fs.copyFile(filePath, backupTemporaryPath);
        await fs.rename(backupTemporaryPath, backupPath);
      }
      await fs.writeFile(temporaryPath, JSON.stringify(snapshot, null, 2), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temporaryPath, filePath);
    } catch (error) {
      await Promise.all([
        fs.rm(temporaryPath, { force: true }).catch(() => {}),
        fs.rm(backupTemporaryPath, { force: true }).catch(() => {})
      ]);
      throw new Error('Unable to save account data: ' + (error.message || String(error)));
    }
  }

  function enqueue(operation) {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  }

  function read() {
    return enqueue(readDirect);
  }

  function write(accounts) {
    let snapshot;
    try { snapshot = normalizeAccounts(accounts); }
    catch (error) { return Promise.reject(error); }
    return enqueue(() => writeDirect(snapshot));
  }

  function update(mutator) {
    if (typeof mutator !== 'function') return Promise.reject(new Error('Account update requires a function.'));
    return enqueue(async () => {
      const current = await readDirect();
      const next = normalizeAccounts(await mutator(current.map(account => ({ ...account }))));
      await writeDirect(next);
      return next;
    });
  }

  function flush() {
    return queue;
  }

  return { read, write, update, flush };
}

module.exports = { normalizeAccounts, createAccountStore };
