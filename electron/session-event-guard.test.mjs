import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { canHandleSessionEvent } = require('./session-event-guard.cjs');

describe('Mineflayer session event guard', () => {
  it('accepts events only from the current healthy session', () => {
    const session = { stopRequested: false, kicked: false, connectionFailed: false };
    const sessions = new Map([['account-1', session]]);
    expect(canHandleSessionEvent(sessions, 'account-1', session)).toBe(true);
  });

  it.each([
    ['replaced', session => ({ ...session }), sessions => sessions.set('account-1', { id: 'replacement' })],
    ['stopped', session => ({ ...session, stopRequested: true })],
    ['kicked', session => ({ ...session, kicked: true })],
    ['connection failed', session => ({ ...session, connectionFailed: true })]
  ])('rejects late events after the session is %s', (_label, update) => {
    const session = { stopRequested: false, kicked: false, connectionFailed: false };
    const sessions = new Map([['account-1', session]]);
    const candidate = update(session);
    if (candidate !== session) sessions.set('account-1', candidate);
    expect(canHandleSessionEvent(sessions, 'account-1', session)).toBe(false);
  });

  it('rejects a missing session', () => {
    expect(canHandleSessionEvent(new Map(), 'account-1', null)).toBe(false);
  });
});
