function createAccountRemovalManager() {
  const removals = new Set();

  async function run(accountId, operation) {
    const key = String(accountId || '');
    if (!key) throw new Error('Account id is required to remove a profile.');
    if (typeof operation !== 'function') throw new Error('A profile removal operation is required.');
    if (removals.has(key)) throw new Error('Profile removal is already in progress.');

    removals.add(key);
    try {
      return await operation();
    } finally {
      removals.delete(key);
    }
  }

  function isRemoving(accountId) {
    return removals.has(String(accountId || ''));
  }

  return { run, isRemoving };
}

module.exports = { createAccountRemovalManager };
