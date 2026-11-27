import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { looksLikeAuthPrompt, canChatInPhase } = require('./auth-prompt.cjs');

describe('login prompt detection', () => {
  it('recognises common login and register requests', () => {
    for (const text of ['Please /login <password>', 'Lütfen /login <şifre> yazarak giriş yapın', '/register <password> <password>', 'Kayıt ol: /register şifre şifre', 'Please login with /l <password>', 'Giriş yap: /login sifre']) {
      expect(looksLikeAuthPrompt(text)).toBe(true);
    }
  });
  it('ignores ordinary chat', () => {
    for (const text of ['Welcome to the server!', '<Steve> hello everyone', 'You have 3 new mails', '', null]) {
      expect(looksLikeAuthPrompt(text)).toBe(false);
    }
  });
  it('allows chat only after the server accepted the connection', () => {
    expect(canChatInPhase('connecting', 'connecting')).toBe(false);
    expect(canChatInPhase('connecting', 'joined')).toBe(true);
    expect(canChatInPhase('connecting', 'login-required')).toBe(true);
    expect(canChatInPhase('online', 'ready')).toBe(true);
    expect(canChatInPhase('offline', undefined)).toBe(false);
    expect(canChatInPhase('error', 'joined')).toBe(false);
  });
});
