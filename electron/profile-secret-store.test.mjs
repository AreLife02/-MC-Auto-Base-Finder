import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProfileSecretStore } from './profile-secret-store.cjs';

describe('encrypted per-character secret vault', () => {
  it('encrypts, isolates, copies and removes passwords without plaintext persistence', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mcf-secrets-'));
    try {
      const safeStorage = {
        isEncryptionAvailable: () => true,
        encryptString: value => Buffer.from(value.split('').reverse().join('')),
        decryptString: value => value.toString().split('').reverse().join('')
      };
      const store = createProfileSecretStore({ filePath: join(dir, 'secrets.json'), safeStorage });
      const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
      await store.set(a, 'test-password');
      expect(await store.get(a)).toBe('test-password');
      expect(await store.get(b)).toBe('');
      expect(await store.has(a)).toBe(true);
      await store.copy(a, b);
      expect(await store.get(b)).toBe('test-password');
      const raw = await readFile(join(dir, 'secrets.json'), 'utf8');
      expect(raw).not.toContain('test-password');
      await store.remove(a);
      expect(await store.has(a)).toBe(false);
      expect(await store.get(b)).toBe('test-password');
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  it('fails closed when OS encryption is unavailable', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mcf-secrets-'));
    try {
      const store = createProfileSecretStore({ filePath: join(dir, 'secrets.json'), safeStorage: { isEncryptionAvailable: () => false } });
      await expect(store.set('11111111-1111-4111-8111-111111111111', 'secret')).rejects.toThrow('not saved');
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
