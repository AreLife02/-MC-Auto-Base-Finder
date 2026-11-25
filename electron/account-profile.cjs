function toPublicAccount(account, status) {
  if (!account || typeof account !== 'object') return null;
  const { discordWebhookEncrypted, ...safeAccount } = account;
  return {
    ...safeAccount,
    discordWebhookConfigured: Boolean(discordWebhookEncrypted),
    ...(status ? { status } : {})
  };
}

module.exports = { toPublicAccount };
