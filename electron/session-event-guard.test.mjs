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

  it('rejects events from a replaced session', () => {
    const session = { stopRequested: false, kicked: false, connectionFailed: false };
    const sessions = new Map([['account-1', { id: 'replacement' }]]);
    expect(canHandleSessionEvent(sessions, 'account-1', session)).toBe(false);
  });

  it.each([
    ['stopped', { stopRequested: true, kicked: false, connectionFailed: false }],
    ['kicked', { stopRequested: false, kicked: true, connectionFailed: false }],
    ['failed', { stopRequested: false, kicked: false, connectionFailed: true }]
  ])('rejects late events after the session is %s', (_label, session) => {
    const sessions = new Map([['account-1', session]]);
    expect(canHandleSessionEvent(sessions, 'account-1', session)).toBe(false);
  });

  it('blocks ordinary events while dead but permits the respawn transition', () => {
    const session = { stopRequested: false, kicked: false, connectionFailed: false, dead: true };
    const sessions = new Map([['account-1', session]]);
    expect(canHandleSessionEvent(sessions, 'account-1', session)).toBe(false);
    expect(canHandleSessionEvent(sessions, 'account-1', session, { allowDead: true })).toBe(true);
  });

  it('rejects a missing session', () => {
    expect(canHandleSessionEvent(new Map(), 'account-1', null)).toBe(false);
  });
});
