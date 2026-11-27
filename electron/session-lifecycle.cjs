function createSessionLifecycle() {
  let closing = false;

  return {
    beginShutdown() {
      if (closing) return false;
      closing = true;
      return true;
    },
    canStart() {
      return !closing;
    },
    assertCanStart() {
      if (closing) throw new Error('Application is closing; new bot sessions are disabled.');
    },
    isClosing() {
      return closing;
    }
  };
}

module.exports = { createSessionLifecycle };
