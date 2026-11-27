const path = require('node:path');

function toPublicAccount(account, status, phase) {
  if (!account || typeof account !== 'object') return null;
  const { discordWebhookEncrypted, ...safeAccount } = account;
  return {
    ...safeAccount,
    authType: safeAccount.authType === 'offline' ? 'offline' : 'microsoft',
    discordWebhookConfigured: Boolean(discordWebhookEncrypted),
    ...(status ? { status } : {}),
    ...(phase ? { phase } : {})
  };
}

function resolveAuthCacheDirectory(userDataPath, accountId) {
  const id = String(accountId || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('Invalid account identifier for authentication cache.');
  }
  const root = path.resolve(userDataPath, 'auth-cache');
  const candidate = path.resolve(root, id);
  const relative = path.relative(root, candidate);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('Authentication cache path must remain inside the application data directory.');
  }
  return candidate;
}

module.exports = { toPublicAccount, resolveAuthCacheDirectory };
