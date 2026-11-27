import { describe, expect, it } from 'vitest';
import { canChatInPhase, phaseLabel } from './connection-phase';

describe('connection phases', () => {
  it('keeps chat disabled until the server accepted the connection', () => {
    expect(canChatInPhase('connecting', 'connecting')).toBe(false);
    expect(canChatInPhase('connecting', undefined)).toBe(false);
    expect(canChatInPhase('offline', undefined)).toBe(false);
    expect(canChatInPhase('error', undefined)).toBe(false);
  });
  it('enables chat once joined, when a login is requested, and in game', () => {
    expect(canChatInPhase('connecting', 'joined')).toBe(true);
    expect(canChatInPhase('connecting', 'login-required')).toBe(true);
    expect(canChatInPhase('online', 'ready')).toBe(true);
    expect(canChatInPhase('recovering', undefined)).toBe(true);
  });
  it('labels only a spawned bot as online', () => {
    expect(phaseLabel('connecting', 'joined')).not.toBe('online');
    expect(phaseLabel('connecting', 'login-required')).toBe('login required');
    expect(phaseLabel('online', 'ready')).toBe('online');
  });
});
