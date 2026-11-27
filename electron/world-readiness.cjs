async function waitForLoadedArea(bot, options = {}) {
  const timeoutMs = Math.max(1000, Math.min(Number(options.timeoutMs) || 12000, 30000));
  const pollMs = Math.max(50, Math.min(Number(options.pollMs) || 250, 1000));
  const now = options.now || Date.now;
  const sleep = options.sleep || (milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)));
  const isCancelled = options.isCancelled || (() => false);
  const deadline = now() + timeoutMs;

  while (now() < deadline) {
    if (isCancelled()) throw new Error('RTP request cancelled.');
    if (!bot || !bot.entity || !bot.entity.position || typeof bot.blockAt !== 'function') {
      throw new Error('Bot disconnected before the new area loaded.');
    }
    const position = bot.entity.position;
    const Vector = position.constructor;
    try {
      const feet = bot.blockAt(new Vector(Math.floor(position.x), Math.floor(position.y), Math.floor(position.z)));
      const floor = bot.blockAt(new Vector(Math.floor(position.x), Math.floor(position.y) - 1, Math.floor(position.z)));
      if (feet && floor) return true;
    } catch {}
    await sleep(pollMs);
  }

  if (isCancelled()) throw new Error('RTP request cancelled.');
  throw new Error('Teleport was detected, but the new area did not load in time.');
}

module.exports = { waitForLoadedArea };
