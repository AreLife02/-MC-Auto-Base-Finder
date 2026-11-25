import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { toPublicAccount, resolveAuthCacheDirectory } = require('./account-profile.cjs');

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

describe('authentication cache path safety', () => {
  const accountId = '123e4567-e89b-42d3-a456-426614174000';

  it('resolves a UUID profile into its own cache directory', () => {
    expect(resolveAuthCacheDirectory('/app-data', accountId)).toBe(resolve('/app-data', 'auth-cache', accountId));
  });

  it.each(['', '..', '../outside', '../../important', 'C:\\Windows\\System32', 'folder/profile'])(
    'rejects unsafe or non-UUID account identifiers: %s',
    id => expect(() => resolveAuthCacheDirectory('/app-data', id)).toThrow('Invalid account identifier')
  );
});
