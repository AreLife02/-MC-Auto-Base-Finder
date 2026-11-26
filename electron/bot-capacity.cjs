const MAX_ACTIVE_BOTS = 30;

function hasBotCapacity(activeCount) {
  const count = Number(activeCount);
  return Number.isInteger(count) && count >= 0 && count < MAX_ACTIVE_BOTS;
}

function remainingBotSlots(activeCount) {
  const count = Number(activeCount);
  if (!Number.isInteger(count) || count < 0) return MAX_ACTIVE_BOTS;
  return Math.max(0, MAX_ACTIVE_BOTS - count);
}

module.exports = { MAX_ACTIVE_BOTS, hasBotCapacity, remainingBotSlots };
