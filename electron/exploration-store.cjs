const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const MAX_CELLS = 100000;

function validCellKey(value) {
  return typeof value === 'string' && /^-?\d+,-?\d+$/.test(value);
}

function normalizeRecord(record) {
  try {
    if (!record || typeof record !== 'object' || Array.isArray(record) || !record.server || !record.dimension || !validCellKey(record.cellKey)) return null;
    const lastVisited = typeof record.lastVisited === 'string' && Number.isFinite(Date.parse(record.lastVisited))
      ? new Date(record.lastVisited).toISOString()
      : new Date(0).toISOString();
    return { server: String(record.server), dimension: String(record.dimension), cellKey: record.cellKey, lastVisited };
  } catch {
    return null;
  }
}

function mergeRecords(existing, incoming) {
  const records = new Map();
  for (const raw of [...(Array.isArray(existing) ? existing : []), ...(Array.isArray(incoming) ? incoming : [])]) {
    const record = normalizeRecord(raw);
    if (!record) continue;
    const key = [record.server, record.dimension, record.cellKey].join('|');
    const previous = records.get(key);
    if (!previous || record.lastVisited > previous.lastVisited) records.set(key, record);
  }
  return Array.from(records.values()).sort((a, b) => a.lastVisited.localeCompare(b.lastVisited)).slice(-MAX_CELLS);
}

function createExplorationStore(filePath) {
  const backupPath = filePath + '.bak';
  let queue = Promise.resolve();

  async function readSnapshot(file) {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!Array.isArray(parsed)) throw new Error('Exploration progress must be a JSON array.');
    const normalized = mergeRecords([], parsed);
    if (parsed.length > 0 && normalized.length === 0) throw new Error('Exploration progress contains no valid records.');
    return normalized;
  }

  async function readDirect() {
    try {
      return await readSnapshot(filePath);
    } catch (primaryError) {
      try {
        return await readSnapshot(backupPath);
      } catch (backupError) {
        if (primaryError && primaryError.code === 'ENOENT' && backupError && backupError.code === 'ENOENT') return [];
        if (backupError && backupError.code === 'ENOENT') {
          throw new Error('Exploration progress is corrupted and no backup is available: ' + (primaryError.message || String(primaryError)));
        }
        throw new Error('Exploration progress and its backup are unreadable: ' + (backupError.message || String(backupError)));
      }
    }
  }

  async function writeDirect(records) {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const suffix = process.pid + '.' + randomUUID();
    const temporaryPath = filePath + '.' + suffix + '.tmp';
    const backupTemporaryPath = backupPath + '.' + suffix + '.tmp';
    try {
      try {
        const current = JSON.parse(await fs.readFile(filePath, 'utf8'));
        if (Array.isArray(current) && (current.length === 0 || current.some(record => normalizeRecord(record)))) {
          await fs.copyFile(filePath, backupTemporaryPath);
          await fs.rename(backupTemporaryPath, backupPath);
        }
      } catch (error) {
        if (!error || (error.code !== 'ENOENT' && !(error instanceof SyntaxError) && error.message !== 'Exploration progress must be a JSON array.')) throw error;
      }
      await fs.writeFile(temporaryPath, JSON.stringify(records.slice(-MAX_CELLS)), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temporaryPath, filePath);
    } catch (error) {
      await Promise.all([
        fs.rm(temporaryPath, { force: true }).catch(() => {}),
        fs.rm(backupTemporaryPath, { force: true }).catch(() => {})
      ]);
      throw new Error('Unable to save exploration progress: ' + (error.message || String(error)));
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

  function write(records) {
    const snapshot = mergeRecords([], records);
    return enqueue(() => writeDirect(snapshot));
  }

  function markVisited(server, dimension, cellKey) {
    if (!server || !dimension || !validCellKey(cellKey)) return Promise.reject(new Error('Invalid exploration cell identity.'));
    return enqueue(async () => {
      const records = await readDirect();
      const merged = mergeRecords(records, [{ server, dimension, cellKey, lastVisited: new Date().toISOString() }]);
      await writeDirect(merged);
      return merged;
    });
  }

  function getVisited(server, dimension) {
    return enqueue(async () => {
      const records = await readDirect();
      return new Set(records.filter(record => record.server === server && record.dimension === dimension).map(record => record.cellKey));
    });
  }

  function flush() {
    return queue;
  }

  return { read, write, markVisited, getVisited, flush };
}

module.exports = { MAX_CELLS, validCellKey, normalizeRecord, mergeRecords, createExplorationStore };
