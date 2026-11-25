import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { waitForBotEnd, shutdownSessions } = require('./session-shutdown.cjs');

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
