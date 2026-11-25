const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const MAX_TARGETS = 10000;
const VALID_TYPES = new Set(['spawner', 'shulker', 'container']);
const { normalizeServer } = require('./discovery.cjs');

function targetKey(target) {
  return [normalizeServer(target.server), target.dimension, target.x, target.y, target.z].join(':');
}

function normalizeTarget(target) {
  try {
    if (!target || typeof target !== 'object' || Array.isArray(target)) return null;
    const type = VALID_TYPES.has(target.type) ? target.type : null;
    const coordinates = ['x', 'y', 'z'].map(key => Number(target[key]));
    if (!type || !target.server || !target.dimension || coordinates.some(value => !Number.isFinite(value))) return null;
    const [x, y, z] = coordinates.map(Math.floor);
    const now = new Date().toISOString();
    return {
      accountId: String(target.accountId || ''),
      server: normalizeServer(target.server),
      dimension: String(target.dimension),
      block: String(target.block || type).slice(0, 64),
      type, x, y, z,
      firstSeen: validDate(target.firstSeen) || now,
      lastSeen: validDate(target.lastSeen) || now
    };
  } catch {
    return null;
  }
}

function validDate(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toISOString();
}

function mergeTargets(existing, incoming, limit = MAX_TARGETS) {
  const byKey = new Map();
  const mergeOne = raw => {
    const target = normalizeTarget(raw);
    if (!target) return;
    const key = targetKey(target);
    const previous = byKey.get(key);
    if (!previous) {
      byKey.set(key, target);
      return;
    }
    const newer = target.lastSeen >= previous.lastSeen ? target : previous;
    const older = newer === target ? previous : target;
    byKey.set(key, {
      ...older,
      ...newer,
      firstSeen: previous.firstSeen <= target.firstSeen ? previous.firstSeen : target.firstSeen,
      lastSeen: previous.lastSeen >= target.lastSeen ? previous.lastSeen : target.lastSeen
    });
  };
  for (const raw of Array.isArray(existing) ? existing : []) mergeOne(raw);
  for (const raw of Array.isArray(incoming) ? incoming : []) mergeOne(raw);
  return Array.from(byKey.values()).slice(-Math.max(1, Math.min(Number(limit) || MAX_TARGETS, MAX_TARGETS)));
}

function filterTargets(targets, filters = {}) {
  const query = String(filters.query || '').trim().toLocaleLowerCase();
  const type = VALID_TYPES.has(filters.type) ? filters.type : 'all';
  const server = String(filters.server || '').trim().toLocaleLowerCase();
  const dimension = String(filters.dimension || '').trim().toLocaleLowerCase();
  const sorted = (Array.isArray(targets) ? targets : []).filter(target => {
    if (type !== 'all' && target.type !== type) return false;
    if (server && !String(target.server).toLocaleLowerCase().includes(server)) return false;
    if (dimension && !String(target.dimension).toLocaleLowerCase().includes(dimension)) return false;
    if (!query) return true;
    return [target.block, target.server, target.dimension, target.x, target.y, target.z, target.type]
      .some(value => String(value ?? '').toLocaleLowerCase().includes(query));
  });
  sorted.sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)));
  const offset = Math.max(0, Math.floor(Number(filters.offset) || 0));
  const requestedLimit = Math.floor(Number(filters.limit) || 500);
  const limit = Math.max(1, Math.min(requestedLimit, 1000));
  return { total: sorted.length, targets: sorted.slice(offset, offset + limit) };
}

function createTargetStore(filePath, options = {}) {
  const limit = options.maxTargets || MAX_TARGETS;
  let writeQueue = Promise.resolve();

  const backupPath = filePath + '.bak';

  async function readDirect() {
    let primaryError;
    try {
      const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
      if (!Array.isArray(parsed)) throw new Error('Discovery data must be a JSON array.');
      const normalized = mergeTargets([], parsed, limit);
      if (parsed.length > 0 && normalized.length === 0) throw new Error('Discovery data contains no valid target records.');
      return normalized;
    } catch (error) {
      primaryError = error;
    }

    try {
      const backup = JSON.parse(await fs.readFile(backupPath, 'utf8'));
      if (!Array.isArray(backup)) throw new Error('Discovery backup must be a JSON array.');
      const normalizedBackup = mergeTargets([], backup, limit);
      if (backup.length > 0 && normalizedBackup.length === 0) throw new Error('Discovery backup contains no valid target records.');
      return normalizedBackup;
    } catch (backupError) {
      if (primaryError && primaryError.code === 'ENOENT' && backupError && backupError.code === 'ENOENT') return [];
      throw new Error('Unable to read discovery data or its backup: ' + (backupError.message || String(backupError)));
    }
  }

  async function preserveValidPrimary(suffix) {
    try {
      const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
      if (!Array.isArray(parsed) || (parsed.length > 0 && mergeTargets([], parsed, limit).length === 0)) return;
      const backupTemporaryPath = backupPath + '.' + suffix + '.tmp';
      try {
        await fs.copyFile(filePath, backupTemporaryPath);
        await fs.rename(backupTemporaryPath, backupPath);
      } catch (error) {
        await fs.rm(backupTemporaryPath, { force: true }).catch(() => {});
        throw error;
      }
    } catch (error) {
      if (error && (error.code === 'ENOENT' || error instanceof SyntaxError || error.message === 'Discovery data must be a JSON array.')) return;
      throw error;
    }
  }

  async function read() {
    try {
      return await readDirect();
    } catch (error) {
      throw new Error('Unable to read discovery data: ' + (error.message || String(error)));
    }
  }

  async function write(targets) {
    const snapshot = mergeTargets([], targets, limit);
    const operation = writeQueue.then(async () => {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      const suffix = process.pid + '.' + randomUUID();
      await preserveValidPrimary(suffix);
      const temporaryPath = filePath + '.' + suffix + '.tmp';
      try {
        await fs.writeFile(temporaryPath, JSON.stringify(snapshot), { encoding: 'utf8', mode: 0o600 });
        await fs.rename(temporaryPath, filePath);
      } catch (error) {
        await fs.rm(temporaryPath, { force: true }).catch(() => {});
        throw error;
      }
    });
    writeQueue = operation.catch(() => {});
    return operation;
  }

  async function upsertWithChanges(incoming, options = {}) {
    const isCurrent = typeof options.isCurrent === 'function' ? options.isCurrent : () => true;
    const operation = writeQueue.then(async () => {
      const current = await readDirect();
      if (!isCurrent()) return { targets: current, newlyAdded: [], cancelled: true };
      const normalizedIncoming = mergeTargets([], incoming, limit);
      const existingKeys = new Set(current.map(targetKey));
      const newlyAdded = normalizedIncoming.filter(target => !existingKeys.has(targetKey(target)));
      const merged = mergeTargets(current, normalizedIncoming, limit);
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      const suffix = process.pid + '.' + randomUUID();
      await preserveValidPrimary(suffix);
      if (!isCurrent()) return { targets: current, newlyAdded: [], cancelled: true };
      const temporaryPath = filePath + '.' + suffix + '.tmp';
      try {
        await fs.writeFile(temporaryPath, JSON.stringify(merged), { encoding: 'utf8', mode: 0o600 });
        if (!isCurrent()) {
          await fs.rm(temporaryPath, { force: true });
          return { targets: current, newlyAdded: [], cancelled: true };
        }
        await fs.rename(temporaryPath, filePath);
      } catch (error) {
        await fs.rm(temporaryPath, { force: true }).catch(() => {});
        throw error;
      }
      return { targets: merged, newlyAdded };
    });
    writeQueue = operation.catch(() => {});
    return operation;
  }

  async function upsert(incoming) {
    const result = await upsertWithChanges(incoming);
    return result.targets;
  }

  function flush() {
    return writeQueue;
  }

  return { read, write, upsert, upsertWithChanges, flush, search: async filters => filterTargets(await read(), filters) };
}

module.exports = { MAX_TARGETS, targetKey, normalizeTarget, mergeTargets, filterTargets, createTargetStore };
