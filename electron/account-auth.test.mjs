import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  accountAuthType, validateOfflineUsername, parseNewAccountInput, hasDuplicateOfflineAccount,
  buildBotOptions, explainConnectionFailure, OFFLINE_START_SPACING_MS
} = require('./account-auth.cjs');
const { toPublicAccount } = require('./account-profile.cjs');
const { normalizeAccounts } = require('./account-store.cjs');

const server = { host: 'play.example.net', port: 25565, version: '1.21.11' };

describe('account type handling', () => {
  it('treats legacy accounts without authType as Microsoft', () => {
    expect(accountAuthType({ id: 'x' })).toBe('microsoft');
    expect(accountAuthType({ authType: 'microsoft' })).toBe('microsoft');
    expect(accountAuthType({ authType: 'offline' })).toBe('offline');
    expect(accountAuthType({ authType: 'weird' })).toBe('microsoft');
    expect(accountAuthType(null)).toBe('microsoft');
  });

  it('validates offline player names', () => {
    expect(validateOfflineUsername(' Bot_01 ')).toBe('Bot_01');
    for (const bad of ['ab', 'a'.repeat(17), 'has space', 'ünï', 'bad-name', '', null, undefined]) {
      expect(() => validateOfflineUsername(bad)).toThrow();
    }
  });

  it('creates an offline account from just a player name plus the server', () => {
    expect(parseNewAccountInput({ authType: 'offline', username: 'Scout_1', ...server }))
      .toEqual({ authType: 'offline', name: 'Scout_1', username: 'Scout_1', ...server });
    expect(parseNewAccountInput({ authType: 'offline', username: 'Scout_1', name: 'My scout', ...server }).name).toBe('My scout');
    expect(() => parseNewAccountInput({ authType: 'offline', ...server })).toThrow();
    expect(() => parseNewAccountInput({ authType: 'offline', username: 'ok_name', ...server, host: 'bad host' })).toThrow();
    expect(() => parseNewAccountInput({ authType: 'offline', username: 'ok_name', ...server, port: 0 })).toThrow();
  });

  it('keeps the Microsoft form unchanged and requires its label', () => {
    expect(parseNewAccountInput({ name: 'Main', ...server })).toEqual({ authType: 'microsoft', name: 'Main', ...server });
    expect(() => parseNewAccountInput({ name: '', ...server })).toThrow();
    expect(() => parseNewAccountInput({ authType: 'cracked', name: 'x', ...server })).toThrow();
    expect('username' in parseNewAccountInput({ name: 'Main', username: 'ignored', ...server })).toBe(false);
  });

  it('rejects a duplicate offline name on the same server only', () => {
    const existing = [{ authType: 'offline', username: 'Scout_1', ...server }];
    expect(hasDuplicateOfflineAccount(existing, { authType: 'offline', username: 'scout_1', ...server, host: 'PLAY.example.net.' })).toBe(true);
    expect(hasDuplicateOfflineAccount(existing, { authType: 'offline', username: 'Scout_2', ...server })).toBe(false);
    expect(hasDuplicateOfflineAccount(existing, { authType: 'offline', username: 'Scout_1', ...server, port: 25566 })).toBe(false);
    expect(hasDuplicateOfflineAccount(existing, { authType: 'microsoft', ...server })).toBe(false);
  });
});

describe('bot connection options', () => {
  it('offline bots use the player name with no Microsoft auth, cache or token callback', () => {
    const options = buildBotOptions({ id: 'uuid', authType: 'offline', username: 'Scout_1', ...server }, { profilesFolder: '/secret', onMsaCode: () => {} });
    expect(options).toEqual({ host: server.host, port: 25565, username: 'Scout_1', auth: 'offline', version: '1.21.11' });
    expect('profilesFolder' in options).toBe(false);
    expect('onMsaCode' in options).toBe(false);
  });

  it('Microsoft bots keep the previous options exactly', () => {
    const onMsaCode = () => {};
    const options = buildBotOptions({ id: 'profile-uuid', ...server }, { profilesFolder: 'FOLDER', onMsaCode });
    expect(options).toEqual({ host: server.host, port: 25565, username: 'profile-uuid', auth: 'microsoft', profilesFolder: 'FOLDER', version: '1.21.11', onMsaCode });
  });

  it('adds an online-mode hint only for offline accounts', () => {
    const offline = { authType: 'offline', username: 'Scout_1' };
    expect(explainConnectionFailure(offline, 'Failed to verify username!').includes('offline-mode')).toBe(true);
    expect(explainConnectionFailure(offline, 'Server is full')).toBe('Server is full');
    expect(explainConnectionFailure({ id: 'm' }, 'Failed to verify username!')).toBe('Failed to verify username!');
  });

  it('spaces offline logins beyond the common 4 second connection throttle', () => {
    expect(OFFLINE_START_SPACING_MS > 4000).toBe(true);
  });
});

describe('public profile and persistence', () => {
  it('exposes authType and the offline username to the UI', () => {
    expect(toPublicAccount({ id: 'a', name: 'Legacy' }, 'offline').authType).toBe('microsoft');
    const offline = toPublicAccount({ id: 'b', name: 'Scout', authType: 'offline', username: 'Scout_1' }, 'online');
    expect(offline.authType).toBe('offline');
    expect(offline.username).toBe('Scout_1');
  });

  it('keeps legacy and offline records and drops malformed offline records', () => {
    const base = { name: 'n', host: 'h', port: 25565, version: '1.21.11' };
    const kept = normalizeAccounts([
      { id: 'legacy', ...base },
      { id: 'off', ...base, authType: 'offline', username: 'Scout_1' },
      { id: 'bad1', ...base, authType: 'offline', username: 'x' },
      { id: 'bad2', ...base, authType: 'offline' },
      { id: 'bad3', ...base, authType: 'cracked' }
    ]).map(account => account.id);
    expect(kept).toEqual(['legacy', 'off']);
  });
});
