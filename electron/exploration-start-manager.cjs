function createExplorationStartManager() {
  const pending = new Map();

  function start(accountId, operation) {
    const key = String(accountId || '');
    if (!key) return Promise.reject(new Error('Account id is required to start exploration.'));
    if (typeof operation !== 'function') return Promise.reject(new Error('An exploration startup operation is required.'));

    const existing = pending.get(key);
    if (existing) return existing.promise;

    const entry = { cancelled: false, promise: null };
    const promise = Promise.resolve().then(() => operation(() => entry.cancelled));
    entry.promise = promise;
    pending.set(key, entry);

    const cleanup = () => {
      if (pending.get(key) === entry) pending.delete(key);
    };
    promise.then(cleanup, cleanup);
    return promise;
  }

  function cancel(accountId) {
    const entry = pending.get(String(accountId || ''));
    if (!entry) return false;
    entry.cancelled = true;
    return true;
  }

  function cancelAll() {
    for (const entry of pending.values()) entry.cancelled = true;
  }

  function isStarting(accountId) {
    return pending.has(String(accountId || ''));
  }

  return { start, cancel, cancelAll, isStarting };
}

module.exports = { createExplorationStartManager };
