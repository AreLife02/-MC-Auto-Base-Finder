const TARGET_BLOCKS = new Set([
  'spawner',
  'mob_spawner',
  'chest',
  'trapped_chest',
  'barrel'
]);

function classifyBlock(name) {
  if (name === 'spawner' || name === 'mob_spawner') return 'spawner';
  if (name === 'chest' || name === 'trapped_chest' || name === 'barrel') return 'container';
  if (name === 'shulker_box' || (typeof name === 'string' && /^[a-z]+_shulker_box$/.test(name))) return 'shulker';
  return null;
}

function targetKey(target) {
  return [target.server, target.dimension, target.x, target.y, target.z].join(':');
}

function scanLoadedTargets(bot, account, options = {}) {
  const maxDistance = Number.isInteger(options.maxDistance) ? Math.max(8, Math.min(options.maxDistance, 128)) : 48;
  const count = Number.isInteger(options.count) ? Math.max(1, Math.min(options.count, 250)) : 120;
  if (!bot || !bot.entity || !bot.entity.position || typeof bot.findBlocks !== 'function' || typeof bot.blockAt !== 'function') {
    return [];
  }

  // Mineflayer searches its client-side world representation; no chunk requests,
  // movement, pathfinding, or access to server-side/unloaded world data are made here.
  const positions = bot.findBlocks({
    matching: block => Boolean(block && classifyBlock(block.name)),
    maxDistance,
    count
  });

  const found = [];
  for (const position of positions || []) {
    const block = bot.blockAt(position);
    const type = classifyBlock(block && block.name);
    if (!type) continue;
    found.push({
      accountId: account.id,
      server: account.host + ':' + account.port,
      dimension: bot.game && bot.game.dimension ? String(bot.game.dimension) : 'unknown',
      block: block.name,
      type,
      x: Math.floor(position.x),
      y: Math.floor(position.y),
      z: Math.floor(position.z),
      firstSeen: new Date().toISOString(),
      lastSeen: new Date().toISOString()
    });
  }
  return found;
}

module.exports = { TARGET_BLOCKS, classifyBlock, targetKey, scanLoadedTargets };
