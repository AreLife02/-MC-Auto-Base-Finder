function shutdownSessions(sessions, timeoutMs = 1500) {
  const entries = Array.from(sessions.entries());
  const timeout = Number.isFinite(Number(timeoutMs)) ? Math.max(0, Number(timeoutMs)) : 1500;

  return Promise.all(entries.map(([accountId, session]) => new Promise(resolve => {
    let settled = false;
    let timer;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (session.bot && typeof session.bot.removeListener === 'function') {
        session.bot.removeListener('end', finish);
      }
      resolve(accountId);
    };

    session.stopRequested = true;
    timer = setTimeout(finish, timeout);

    if (!session.bot || typeof session.bot.quit !== 'function') {
      finish();
      return;
    }

    if (typeof session.bot.once === 'function') session.bot.once('end', finish);
    try {
      session.bot.quit('Application closing');
    } catch {
      finish();
    }
  }))).then(accountIds => {
    for (const [accountId, session] of entries) {
      if (sessions.get(accountId) === session) sessions.delete(accountId);
    }
    return accountIds;
  });
}

module.exports = { shutdownSessions };
