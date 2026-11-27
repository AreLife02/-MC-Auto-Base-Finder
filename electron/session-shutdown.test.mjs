import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { waitForBotEnd, shutdownSessions, canPublishStoppedStatus } = require('./session-shutdown.cjs');
const { createSessionStartManager } = require('./session-start-manager.cjs');


describe('stopped-session status publication', () => {
  it('does not publish offline while a replacement session exists', () => {
    const sessions = new Map([['account-1', { status: 'connecting' }]]);
    expect(canPublishStoppedStatus('account-1', sessions, createSessionStartManager())).toBe(false);
  });

  it('does not publish offline while a replacement session is starting', async () => {
    const sessions = new Map();
    const starts = createSessionStartManager();
    let release;
    const pending = starts.start('account-1', () => new Promise(resolve => { release = resolve; }));
    await Promise.resolve();
    expect(canPublishStoppedStatus('account-1', sessions, starts)).toBe(false);
    release();
    await pending;
    expect(canPublishStoppedStatus('account-1', sessions, starts)).toBe(true);
  });

  it('publishes offline when no session or replacement startup remains', () => {
    expect(canPublishStoppedStatus('account-1', new Map(), createSessionStartManager())).toBe(true);
  });
});

describe('graceful bot session shutdown', () => {
  it('removes the end listener after a normal bot disconnect', async () => {
    const bot = new EventEmitter();
    bot.quit = reason => {
      expect(reason).toBe('Stopped from MC Auto Base Finder');
      setImmediate(() => bot.emit('end'));
    };
    const pending = waitForBotEnd(bot, 100, 'Stopped from MC Auto Base Finder');
    expect(bot.listenerCount('end')).toBe(1);
    await pending;
    expect(bot.listenerCount('end')).toBe(0);
  });

  it('removes the end listener when the bounded wait times out', async () => {
    const bot = new EventEmitter();
    bot.quit = () => {};
    await waitForBotEnd(bot, 5, 'Stop');
    expect(bot.listenerCount('end')).toBe(0);
  });

  it('waits for every bot end event and removes its session', async () => {
    const sessions = new Map();
    for (const id of ['a', 'b']) {
      const bot = new EventEmitter();
      bot.quit = () => setImmediate(() => bot.emit('end'));
      sessions.set(id, { bot, stopRequested: false });
    }
    const ids = await shutdownSessions(sessions, 100);
    expect(ids.sort()).toEqual(['a', 'b']);
    expect(sessions.size).toBe(0);
  });

  it('uses a bounded timeout when a bot never emits end', async () => {
    const bot = new EventEmitter();
    bot.quit = () => {};
    const sessions = new Map([['slow', { bot, stopRequested: false }]]);
    const ids = await shutdownSessions(sessions, 5);
    expect(ids).toEqual(['slow']);
    expect(sessions.size).toBe(0);
    expect(bot.listenerCount('end')).toBe(0);
  });

  it('continues shutdown when a bot quit call throws', async () => {
    const bot = new EventEmitter();
    bot.quit = () => { throw new Error('socket already closed'); };
    const sessions = new Map([['broken', { bot, stopRequested: false }]]);
    await expect(shutdownSessions(sessions, 100)).resolves.toEqual(['broken']);
    expect(sessions.size).toBe(0);
  });
});
