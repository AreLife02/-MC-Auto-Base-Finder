const TARGET_TYPES = [
  { type: 'spawner', limit: 80 },
  { type: 'shulker', limit: 40 },
  { type: 'container', limit: 40 }
];

function classifyBlock(name) {
  if (name === 'spawner' || name === 'mob_spawner') return 'spawner';
  if (name === 'chest' || name === 'trapped_chest' || name === 'barrel') return 'container';
  if (name === 'shulker_box' || (typeof name === 'string' && /^[a-z]+_shulker_box$/.test(name))) return 'shulker';
  return null;
}

function normalizeServer(server) {
  const value = String(server || '').trim();
  const separator = value.lastIndexOf(':');
  if (separator <= 0) return value.toLowerCase().replace(/\.$/, '');
  const host = value.slice(0, separator).toLowerCase().replace(/\.$/, '');
  return host + value.slice(separator);
}

function targetKey(target) {
  return [normalizeServer(target.server), target.dimension, target.x, target.y, target.z].join(':');
}

function scanLoadedTargets(bot, account, options = {}) {
  const maxDistance = Number.isInteger(options.maxDistance) ? Math.max(8, Math.min(options.maxDistance, 128)) : 48;
  const countPerType = Number.isInteger(options.countPerType) ? Math.max(1, Math.min(options.countPerType, 100)) : null;
  if (!bot || !bot.entity || !bot.entity.position || typeof bot.findBlocks !== 'function' || typeof bot.blockAt !== 'function') {
    return [];
  }
  if (!account || !account.id || !account.host || !Number.isInteger(account.port)) return [];
  const origin = bot.entity.position;
  if (![origin.x, origin.y, origin.z].every(Number.isFinite)) return [];
  const maxDistanceSquared = maxDistance * maxDistance;

  // Query categories independently so nearby chests cannot consume the entire
  // result limit and hide rare spawners or shulker boxes.
  // Mineflayer searches only its client-side world representation: no movement,
  // pathfinding, chunk requests, or access to unloaded/server-side world data.
  const positionsByKey = new Map();
  for (const targetType of TARGET_TYPES) {
    const count = countPerType === null ? targetType.limit : countPerType;
    const positions = bot.findBlocks({
      matching: block => Boolean(block && classifyBlock(block.name) === targetType.type),
      maxDistance,
      count
    });
    for (const position of Array.isArray(positions) ? positions.slice(0, count) : []) {
      if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y) || !Number.isFinite(position.z)) continue;
      const dx = position.x - origin.x;
      const dy = position.y - origin.y;
      const dz = position.z - origin.z;
      if (dx * dx + dy * dy + dz * dz > maxDistanceSquared) continue;
      const key = [Math.floor(position.x), Math.floor(position.y), Math.floor(position.z)].join(',');
      if (!positionsByKey.has(key)) positionsByKey.set(key, position);
    }
  }

  const dimension = bot.game && bot.game.dimension ? String(bot.game.dimension) : 'unknown';
  const server = normalizeServer(account.host + ':' + account.port);
  const now = new Date().toISOString();
  const found = [];
  for (const position of positionsByKey.values()) {
    const block = bot.blockAt(position);
    const type = classifyBlock(block && block.name);
    if (!type) continue;
    found.push({
      accountId: account.id,
      server,
      dimension,
      block: block.name,
      type,
      x: Math.floor(position.x),
      y: Math.floor(position.y),
      z: Math.floor(position.z),
      firstSeen: now,
      lastSeen: now
    });
  }
  return found;
}

module.exports = { TARGET_TYPES, classifyBlock, normalizeServer, targetKey, scanLoadedTargets };
