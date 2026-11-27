const DEFAULT_RESERVATION_TTL_MS = 60000;

function worldKey(server, dimension) {
  return String(server) + '|' + String(dimension);
}

function createExplorationCoordinator(options = {}) {
  const ttl = Math.max(1000, Math.min(Number(options.reservationTtlMs) || DEFAULT_RESERVATION_TTL_MS, 10 * 60 * 1000));
  const worlds = new Map();

  function getWorld(server, dimension) {
    const key = worldKey(server, dimension);
    if (!worlds.has(key)) worlds.set(key, { reservations: new Map(), completed: new Set() });
    return worlds.get(key);
  }

  function purge(world, now) {
    for (const [cellKey, reservation] of world.reservations) {
      if (reservation.expiresAt <= now) world.reservations.delete(cellKey);
    }
  }

  function reserve(server, dimension, cellKey, accountId, now = Date.now()) {
    if (!cellKey || !accountId) return false;
    const world = getWorld(server, dimension);
    purge(world, now);
    const current = world.reservations.get(cellKey);
    if (current && current.accountId !== accountId) return false;
    world.reservations.set(cellKey, { accountId, expiresAt: now + ttl });
    return true;
  }

  function release(server, dimension, cellKey, accountId) {
    if (!cellKey) return false;
    const world = getWorld(server, dimension);
    const current = world.reservations.get(cellKey);
    if (!current || (accountId && current.accountId !== accountId)) return false;
    return world.reservations.delete(cellKey);
  }

  function getReserved(server, dimension, accountId, now = Date.now()) {
    const world = getWorld(server, dimension);
    purge(world, now);
    return new Set(Array.from(world.reservations.entries())
      .filter(([, reservation]) => reservation.accountId !== accountId)
      .map(([cellKey]) => cellKey));
  }

  function markCompleted(server, dimension, cellKey) {
    if (!cellKey) return;
    getWorld(server, dimension).completed.add(cellKey);
  }

  function getCompleted(server, dimension) {
    return new Set(getWorld(server, dimension).completed);
  }

  return { reserve, release, getReserved, markCompleted, getCompleted };
}

module.exports = { DEFAULT_RESERVATION_TTL_MS, createExplorationCoordinator };
