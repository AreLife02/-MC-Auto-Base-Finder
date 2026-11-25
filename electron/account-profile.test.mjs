import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { toPublicAccount } = require('./account-profile.cjs');

describe('public account projection', () => {
  it('never exposes encrypted webhook secrets to the renderer', () => {
    const account = toPublicAccount({ id: 'a', name: 'Main', discordWebhookEncrypted: 'ciphertext' }, 'online');
    expect(account).toMatchObject({ id: 'a', name: 'Main', discordWebhookConfigured: true, status: 'online' });
    expect(account).not.toHaveProperty('discordWebhookEncrypted');
  });

  it('reports an unconfigured webhook without exposing secret storage fields', () => {
    const account = toPublicAccount({ id: 'b', name: 'Alt' }, 'offline');
    expect(account).toMatchObject({ discordWebhookConfigured: false, status: 'offline' });
    expect(account).not.toHaveProperty('discordWebhookEncrypted');
  });
});
