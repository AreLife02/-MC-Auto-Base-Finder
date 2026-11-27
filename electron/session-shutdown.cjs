function waitForBotEnd(bot, timeoutMs = 1500, reason = 'Application closing') {
  const timeout = Number.isFinite(Number(timeoutMs)) ? Math.max(0, Number(timeoutMs)) : 1500;

  return new Promise(resolve => {
    let settled = false;
    let timer;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (bot && typeof bot.removeListener === 'function') bot.removeListener('end', finish);
      resolve();
    };

    timer = setTimeout(finish, timeout);
    if (!bot || typeof bot.quit !== 'function') {
      finish();
      return;
    }

    if (typeof bot.once === 'function') bot.once('end', finish);
    try {
      bot.quit(reason);
    } catch {
      finish();
    }
  });
}

function shutdownSessions(sessions, timeoutMs = 1500) {
  const entries = Array.from(sessions.entries());
  const timeout = Number.isFinite(Number(timeoutMs)) ? Math.max(0, Number(timeoutMs)) : 1500;

  return Promise.all(entries.map(async ([accountId, session]) => {
    session.stopRequested = true;
    await waitForBotEnd(session.bot, timeout, 'Application closing');
    return accountId;
  })).then(accountIds => {
    for (const [accountId, session] of entries) {
      if (sessions.get(accountId) === session) sessions.delete(accountId);
    }
    return accountIds;
  });
}

function canPublishStoppedStatus(accountId, sessions, sessionStartManager) {
  return !sessions.has(accountId) &&
    !(sessionStartManager && sessionStartManager.isStarting(accountId));
}

module.exports = { waitForBotEnd, shutdownSessions, canPublishStoppedStatus };
