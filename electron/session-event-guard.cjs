function canHandleSessionEvent(sessions, accountId, session, options = {}) {
  return Boolean(session) &&
    sessions.get(accountId) === session &&
    !session.stopRequested &&
    !session.kicked &&
    !session.connectionFailed &&
    (options.allowDead === true || !session.dead);
}

module.exports = { canHandleSessionEvent };
