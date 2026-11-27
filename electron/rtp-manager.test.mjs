import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createRtpManager, validateRtpCommand } = require('./rtp-manager.cjs');

function fakeBot() {
  const bot = new EventEmitter();
  bot.entity = { position: { x: 0, y: 64, z: 0 } };
  bot.game = { dimension: 'minecraft:overworld' };
  bot.chat = vi.fn();
  return bot;
}

describe('configurable RTP manager', () => {
  it('accepts only a single slash command', () => {
    expect(validateRtpCommand(' /rtp ')).toBe('/rtp');
    expect(() => validateRtpCommand('rtp')).toThrow('slash command');
    expect(() => validateRtpCommand('/rtp\n/op')).toThrow('single slash command');
    expect(() => validateRtpCommand('')).toThrow('Configure an RTP command');
  });

  it('confirms teleport only after a meaningful position change', async () => {
    const manager = createRtpManager();
    const bot = fakeBot();
    const pending = manager.start('a', bot, '/rtp');
    expect(bot.chat).toHaveBeenCalledWith('/rtp');
    bot.entity.position = { x: 3, y: 64, z: 0 };
    bot.emit('move');
    expect(manager.has('a')).toBe(true);
    bot.entity.position = { x: 12, y: 70, z: 4 };
    bot.emit('move');
    await expect(pending).resolves.toMatchObject({ distance: 12.649110640673518, dimension: 'minecraft:overworld' });
    expect(manager.has('a')).toBe(false);
    expect(bot.listenerCount('move')).toBe(0);
  });

  it('confirms dimension changes even when coordinates are similar', async () => {
    const manager = createRtpManager();
    const bot = fakeBot();
    const pending = manager.start('a', bot, '/wild');
    bot.game.dimension = 'minecraft:the_nether';
    bot.emit('respawn');
    await expect(pending).resolves.toMatchObject({ dimensionChanged: true, dimension: 'minecraft:the_nether' });
  });

  it('rejects a death event instead of treating respawn movement as RTP', async () => {
    const manager = createRtpManager();
    const bot = fakeBot();
    const pending = manager.start('a', bot, '/rtp');
    const assertion = expect(pending).rejects.toThrow('Bot died');
    bot.entity.position = { x: 100, y: 64, z: 100 };
    bot.emit('death');
    await assertion;
    expect(manager.has('a')).toBe(false);
    expect(bot.listenerCount('death')).toBe(0);
  });

  it.each([
    ['end', undefined, 'Bot disconnected'],
    ['kicked', 'You are not allowed to use RTP', 'kicked before RTP'],
    ['error', new Error('socket closed'), 'connection failed before RTP']
  ])('rejects and removes listeners when the bot emits %s', async (event, payload, message) => {
    const manager = createRtpManager();
    const bot = fakeBot();
    const pending = manager.start('a', bot, '/rtp');
    const assertion = expect(pending).rejects.toThrow(message);
    bot.emit(event, payload);
    await assertion;
    expect(manager.has('a')).toBe(false);
    for (const name of ['move', 'spawn', 'respawn', 'death', 'end', 'kicked', 'error']) {
      expect(bot.listenerCount(name)).toBe(0);
    }
  });

  it('cleans up listeners and releases the account lock when sending the command throws', async () => {
    const manager = createRtpManager();
    const bot = fakeBot();
    bot.chat.mockImplementation(() => { throw new Error('socket is closed'); });
    await expect(manager.start('a', bot, '/rtp')).rejects.toThrow('Unable to send RTP command: socket is closed');
    expect(manager.has('a')).toBe(false);
    for (const event of ['move', 'spawn', 'respawn', 'death', 'end', 'kicked', 'error']) {
      expect(bot.listenerCount(event)).toBe(0);
    }
  });

  it('times out without a teleport and allows retry', async () => {
    vi.useFakeTimers();
    try {
      const manager = createRtpManager();
      const bot = fakeBot();
      const pending = manager.start('a', bot, '/rtp', { timeoutMs: 5000 });
      const assertion = expect(pending).rejects.toThrow('RTP timed out');
      await vi.advanceTimersByTimeAsync(5000);
      await assertion;
      expect(manager.has('a')).toBe(false);
      expect(bot.listenerCount('move')).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('prevents concurrent RTP requests and supports cancellation', async () => {
    const manager = createRtpManager();
    const bot = fakeBot();
    const pending = manager.start('a', bot, '/rtp');
    await expect(manager.start('a', bot, '/wild')).rejects.toThrow('already running');
    const assertion = expect(pending).rejects.toThrow('cancelled');
    expect(manager.cancelAccount('a')).toBe(true);
    await assertion;
    expect(manager.cancelAccount('a')).toBe(false);
  });

  it('releases the account lock even if a listener cleanup throws, allowing a fresh request', async () => {
    const manager = createRtpManager();
    const bot = fakeBot();
    const originalRemove = bot.removeListener.bind(bot);
    bot.removeListener = (event, listener) => {
      const result = originalRemove(event, listener);
      if (event === 'move') throw new Error('listener already detached');
      return result;
    };
    const first = manager.start('a', bot, '/rtp');
    const assertion = expect(first).rejects.toThrow('cancelled');
    expect(manager.cancelAccount('a')).toBe(true);
    await assertion;
    expect(manager.has('a')).toBe(false);

    bot.removeListener = originalRemove;
    const second = manager.start('a', bot, '/rtp');
    expect(manager.has('a')).toBe(true);
    expect(manager.cancelAccount('a')).toBe(true);
    await expect(second).rejects.toThrow('cancelled');
    expect(manager.has('a')).toBe(false);
  });

  it('cleans up partial listener registration when bot setup throws', async () => {
    const manager = createRtpManager();
    const bot = fakeBot();
    const originalOn = bot.on.bind(bot);
    let registrations = 0;
    bot.on = (event, listener) => {
      registrations += 1;
      if (registrations === 4) throw new Error('listener registration failed');
      return originalOn(event, listener);
    };
    await expect(manager.start('a', bot, '/rtp')).rejects.toThrow('Unable to initialize RTP request');
    expect(manager.has('a')).toBe(false);
    expect(bot.listenerCount('move')).toBe(0);
    expect(bot.listenerCount('spawn')).toBe(0);
    expect(bot.listenerCount('respawn')).toBe(0);
  });
});
