const DEFAULT_TIMEOUT_MS = 20000;
const MIN_TIMEOUT_MS = 5000;
const MAX_TIMEOUT_MS = 45000;

function validateRtpCommand(command) {
  const value = String(command || '').trim();
  if (!value) throw new Error('Configure an RTP command for this server first.');
  if (value.length > 128 || !value.startsWith('/') || /[\\r\\n]/.test(value)) {
    throw new Error('RTP command must be a single slash command of at most 128 characters.');
  }
  return value;
}

function createRtpManager(options = {}) {
  const tasks = new Map();
  const schedule = options.setTimeout || setTimeout;
  const cancel = options.clearTimeout || clearTimeout;

  function start(accountId, bot, rawCommand, config = {}) {
    if (tasks.has(accountId)) return Promise.reject(new Error('An RTP request is already running for this bot.'));
    if (!bot || !bot.entity || !bot.entity.position || typeof bot.chat !== 'function' || typeof bot.on !== 'function' || typeof bot.removeListener !== 'function') {
      return Promise.reject(new Error('Bot must be online and spawned before requesting RTP.'));
    }

    let command;
    try { command = validateRtpCommand(rawCommand); }
    catch (error) { return Promise.reject(error); }

    const origin = { x: bot.entity.position.x, y: bot.entity.position.y, z: bot.entity.position.z };
    if (![origin.x, origin.y, origin.z].every(Number.isFinite)) {
      return Promise.reject(new Error('Bot position is invalid; RTP cannot be safely confirmed.'));
    }
    const originDimension = bot.game && bot.game.dimension ? String(bot.game.dimension) : 'unknown';
    const timeoutMs = Math.max(MIN_TIMEOUT_MS, Math.min(Number(config.timeoutMs) || DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS));
    const minDistance = Math.max(4, Math.min(Number(config.minDistance) || 8, 64));

    return new Promise((resolve, reject) => {
      let settled = false;
      let timer;
      let taskRecord;

      const cleanup = () => {
        if (timer !== undefined && timer !== null) {
          try { cancel(timer); } catch {}
        }
        for (const [event, listener] of [
          ['move', check], ['spawn', check], ['respawn', check],
          ['death', onDeath], ['end', onEnd], ['kicked', onKicked], ['error', onError]
        ]) {
          try { bot.removeListener(event, listener); } catch {}
        }
        if (tasks.get(accountId) === taskRecord) tasks.delete(accountId);
      };
      const finish = (error, result) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve(result);
      };
      const onDeath = () => finish(new Error('Bot died before RTP teleport was confirmed.'));
      const onEnd = () => finish(new Error('Bot disconnected before RTP teleport was confirmed.'));
      const onKicked = reason => {
        const detail = typeof reason === 'string' ? reason : 'The server disconnected this bot.';
        finish(new Error('Bot was kicked before RTP teleport was confirmed: ' + detail.slice(0, 200)));
      };
      const onError = error => finish(new Error('Bot connection failed before RTP teleport was confirmed: ' + (error && error.message ? error.message : String(error))));
      const check = () => {
        if (!bot.entity || !bot.entity.position) return;
        const position = bot.entity.position;
        // Ignore malformed movement updates. NaN/Infinity must never be treated
        // as evidence that a teleport occurred.
        if (![position.x, position.y, position.z].every(Number.isFinite)) return;
        const dimension = bot.game && bot.game.dimension ? String(bot.game.dimension) : 'unknown';
        const distance = Math.hypot(position.x - origin.x, position.z - origin.z);
        if (dimension !== originDimension || distance >= minDistance) {
          finish(null, {
            command,
            origin,
            position: { x: position.x, y: position.y, z: position.z },
            dimension,
            distance,
            dimensionChanged: dimension !== originDimension
          });
        }
      };

      taskRecord = { cancel: () => finish(new Error('RTP request cancelled.')) };
      tasks.set(accountId, taskRecord);
      try {
        bot.on('move', check);
        bot.on('spawn', check);
        bot.on('respawn', check);
        bot.on('death', onDeath);
        bot.on('end', onEnd);
        bot.on('kicked', onKicked);
        bot.on('error', onError);
        timer = schedule(() => finish(new Error('RTP timed out; no teleport was confirmed. Check the configured command and server response.')), timeoutMs);
      } catch (error) {
        finish(new Error('Unable to initialize RTP request: ' + (error.message || String(error))));
        return;
      }
      try {
        bot.chat(command);
      } catch (error) {
        finish(new Error('Unable to send RTP command: ' + (error.message || String(error))));
      }
    });
  }

  function cancelAccount(accountId) {
    const task = tasks.get(accountId);
    if (!task) return false;
    task.cancel();
    return true;
  }

  function cancelAll() {
    for (const task of Array.from(tasks.values())) task.cancel();
  }

  return { start, cancelAccount, cancelAll, has: accountId => tasks.has(accountId) };
}

module.exports = { DEFAULT_TIMEOUT_MS, validateRtpCommand, createRtpManager };
