function canHandleSessionEvent(sessions, accountId, session) {
  return Boolean(session) &&
    sessions.get(accountId) === session &&
    !session.stopRequested &&
    !session.kicked &&
    !session.connectionFailed;
}

module.exports = { canHandleSessionEvent };
