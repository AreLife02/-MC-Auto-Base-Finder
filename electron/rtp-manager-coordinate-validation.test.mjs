import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createRtpManager } = require('./rtp-manager.cjs');

function makeBot(position = { x: 0, y: 64, z: 0 }) {
  const bot = new EventEmitter();
  bot.entity = { position };
  bot.game = { dimension: 'minecraft:overworld' };
  bot.chat = vi.fn();
  return bot;
}

describe('RTP coordinate validation', () => {
  it('rejects an invalid starting position without registering a task', async () => {
    const manager = createRtpManager();
    const bot = makeBot({ x: Number.NaN, y: 64, z: 0 });

    await expect(manager.start('account-1', bot, '/rtp')).rejects.toThrow('Bot position is invalid');
    expect(manager.has('account-1')).toBe(false);
    expect(bot.chat).not.toHaveBeenCalled();
    expect(bot.eventNames()).toEqual([]);
  });

  it('ignores non-finite movement updates instead of confirming a teleport', async () => {
    const manager = createRtpManager();
    const bot = makeBot();
    const pending = manager.start('account-1', bot, '/rtp');

    bot.entity.position = { x: Number.POSITIVE_INFINITY, y: 64, z: 0 };
    bot.emit('move');
    bot.entity.position = { x: 12, y: Number.NaN, z: 0 };
    bot.emit('move');
    expect(manager.has('account-1')).toBe(true);

    bot.entity.position = { x: 12, y: 70, z: 4 };
    bot.emit('move');
    await expect(pending).resolves.toMatchObject({
      position: { x: 12, y: 70, z: 4 },
      dimension: 'minecraft:overworld'
    });
    expect(manager.has('account-1')).toBe(false);
    expect(bot.listenerCount('move')).toBe(0);
  });
});
