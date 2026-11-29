import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProfileSettingsStore, defaults, normalizeProfileSettings } from './profile-settings.cjs';

describe('per-character settings', () => {
  it('provides safe defaults for existing accounts without a settings record', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mcf-settings-'));
    try {
      const store = createProfileSettingsStore(join(dir, 'profiles.json'));
      expect(await store.get('11111111-1111-4111-8111-111111111111')).toEqual(defaults());
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  it('keeps two characters independent and copies settings explicitly', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mcf-settings-'));
    try {
      const store = createProfileSettingsStore(join(dir, 'profiles.json'));
      const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
      await store.set(a, { automation: { antiAfk: true }, advanced: { group: 'Night' } });
      expect((await store.get(a)).automation.antiAfk).toBe(true);
      expect((await store.get(b)).automation.antiAfk).toBe(false);
      await store.copy(a, b);
      expect((await store.get(b)).advanced.group).toBe('Night');
      await store.remove(a);
      expect((await store.get(a)).automation.antiAfk).toBe(false);
      expect((await store.get(b)).automation.antiAfk).toBe(true);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  it('keeps movement Anti-AFK disabled by default and validates its timing bounds', () => {
    expect(defaults().automation.movementAntiAfk).toBe(false);
    expect(normalizeProfileSettings({ automation: { movementAntiAfk: true, movementAntiAfkIntervalSeconds: 30, movementAntiAfkDurationMs: 900 } }).automation).toMatchObject({ movementAntiAfk: true, movementAntiAfkIntervalSeconds: 30, movementAntiAfkDurationMs: 900 });
    expect(() => normalizeProfileSettings({ automation: { movementAntiAfkIntervalSeconds: 5 } })).toThrow();
    expect(() => normalizeProfileSettings({ automation: { movementAntiAfkDurationMs: 2000 } })).toThrow();
  });
  it('validates commands and rejects out-of-range timing values', () => {
    expect(() => normalizeProfileSettings({ login: { loginCommand: 'x'.repeat(121) } })).toThrow();
    expect(() => normalizeProfileSettings({ connection: { maxReconnectAttempts: 999 } })).toThrow();
  });
  it('does not write secrets into the settings file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mcf-settings-'));
    try {
      const store = createProfileSettingsStore(join(dir, 'profiles.json'));
      await store.set('11111111-1111-4111-8111-111111111111', { automation: { antiAfk: true } });
      const raw = await readFile(join(dir, 'profiles.json'), 'utf8');
      // Command templates intentionally contain the literal placeholder {password};
      // what must never be stored is a password value or field.
      expect(raw.replace(/\{password\}/g, '')).not.toMatch(/password|secret|token/i);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
