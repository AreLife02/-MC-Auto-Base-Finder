const fs = require('node:fs/promises');
const path = require('node:path');

const MAX_CELLS = 100000;

function validCellKey(value) {
  return typeof value === 'string' && /^-?\d+,-?\d+$/.test(value);
}

function normalizeRecord(record) {
  if (!record || typeof record !== 'object' || !record.server || !record.dimension || !validCellKey(record.cellKey)) return null;
  const lastVisited = typeof record.lastVisited === 'string' && Number.isFinite(Date.parse(record.lastVisited))
    ? new Date(record.lastVisited).toISOString()
    : new Date(0).toISOString();
  return { server: String(record.server), dimension: String(record.dimension), cellKey: record.cellKey, lastVisited };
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
  let queue = Promise.resolve();
  async function read() {
    try {
      const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
      return mergeRecords([], parsed);
    } catch (error) {
      if (error && error.code === 'ENOENT') return [];
      throw new Error('Unable to read exploration progress: ' + (error.message || String(error)));
    }
  }
  async function write(records) {
    const snapshot = mergeRecords([], records);
    const operation = queue.then(async () => {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      const temporary = filePath + '.' + process.pid + '.tmp';
      try {
        await fs.writeFile(temporary, JSON.stringify(snapshot), { encoding: 'utf8', mode: 0o600 });
        await fs.rename(temporary, filePath);
      } catch (error) {
        await fs.rm(temporary, { force: true }).catch(() => {});
        throw error;
      }
    });
    queue = operation.catch(() => {});
    return operation;
  }
  async function markVisited(server, dimension, cellKey) {
    if (!server || !dimension || !validCellKey(cellKey)) throw new Error('Invalid exploration cell identity.');
    const operation = queue.then(async () => {
      const records = await read();
      const merged = mergeRecords(records, [{ server, dimension, cellKey, lastVisited: new Date().toISOString() }]);
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      const temporary = filePath + '.' + process.pid + '.tmp';
      try {
        await fs.writeFile(temporary, JSON.stringify(merged), { encoding: 'utf8', mode: 0o600 });
        await fs.rename(temporary, filePath);
      } catch (error) {
        await fs.rm(temporary, { force: true }).catch(() => {});
        throw error;
      }
      return merged;
    });
    queue = operation.catch(() => {});
    return operation;
  }
  async function getVisited(server, dimension) {
    const records = await read();
    return new Set(records.filter(record => record.server === server && record.dimension === dimension).map(record => record.cellKey));
  }
  return { read, write, markVisited, getVisited };
}

module.exports = { MAX_CELLS, validCellKey, normalizeRecord, mergeRecords, createExplorationStore };
