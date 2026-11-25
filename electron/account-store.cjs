const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function createAccountStore(filePath) {
  const backupPath = filePath + '.bak';
  let queue = Promise.resolve();

  async function readFile(file) {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!Array.isArray(parsed)) throw new Error('Account data must be a JSON array.');
    return parsed;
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
    if (!Array.isArray(accounts)) throw new Error('Account data must be an array.');
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const suffix = process.pid + '.' + randomUUID();
    const temporaryPath = filePath + '.' + suffix + '.tmp';
    const backupTemporaryPath = backupPath + '.' + suffix + '.tmp';
    try {
      let hasValidPrimary = false;
      try {
        const current = JSON.parse(await fs.readFile(filePath, 'utf8'));
        hasValidPrimary = Array.isArray(current);
      } catch (error) {
        const recoverablePrimary = error && (error.code === 'ENOENT' || error instanceof SyntaxError || error.message === 'Account data must be a JSON array.');
        if (!recoverablePrimary) throw error;
      }
      if (hasValidPrimary) {
        await fs.copyFile(filePath, backupTemporaryPath);
        await fs.rename(backupTemporaryPath, backupPath);
      }
      await fs.writeFile(temporaryPath, JSON.stringify(accounts, null, 2), { encoding: 'utf8', mode: 0o600 });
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
    const snapshot = Array.isArray(accounts) ? accounts.map(account => ({ ...account })) : accounts;
    return enqueue(() => writeDirect(snapshot));
  }

  function update(mutator) {
    if (typeof mutator !== 'function') return Promise.reject(new Error('Account update requires a function.'));
    return enqueue(async () => {
      const current = await readDirect();
      const next = await mutator(current.map(account => ({ ...account })));
      if (!Array.isArray(next)) throw new Error('Account update must return an array.');
      await writeDirect(next);
      return next;
    });
  }

  function flush() {
    return queue;
  }

  return { read, write, update, flush };
}

module.exports = { createAccountStore };
