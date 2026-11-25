import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { classifyBlock, normalizeServer, targetKey, scanLoadedTargets } = require('./discovery.cjs');

describe('discovery block classification', () => {
  it('recognizes spawners and common containers', () => {
    expect(classifyBlock('spawner')).toBe('spawner');
    expect(classifyBlock('mob_spawner')).toBe('spawner');
    expect(classifyBlock('chest')).toBe('container');
    expect(classifyBlock('trapped_chest')).toBe('container');
    expect(classifyBlock('barrel')).toBe('container');
  });

  it('recognizes shulker boxes but ignores unrelated blocks', () => {
    expect(classifyBlock('shulker_box')).toBe('shulker');
    expect(classifyBlock('purple_shulker_box')).toBe('shulker');
    expect(classifyBlock('white_shulker_box')).toBe('shulker');
    expect(classifyBlock('stone')).toBeNull();
    expect(classifyBlock(null)).toBeNull();
  });

  it('normalizes DNS hostnames and deduplicates server case variants', () => {
    expect(normalizeServer('Play.Example.COM:25565')).toBe('play.example.com:25565');
    expect(normalizeServer('play.example.com.:25565')).toBe('play.example.com:25565');
    const target = { server: 'Play.Example:25565', dimension: 'overworld', x: 1, y: 2, z: 3 };
    expect(targetKey(target)).toBe(targetKey({ ...target, server: 'play.example:25565' }));
    expect(targetKey(target)).not.toBe(targetKey({ ...target, x: 2 }));
  });
  it('preserves explicit ports and IP literals while normalizing host casing', () => {
    expect(normalizeServer('192.168.1.10:25565')).toBe('192.168.1.10:25565');
    expect(normalizeServer('192.168.1.10:19132')).toBe('192.168.1.10:19132');
    expect(normalizeServer('[2001:DB8::1]:25565')).toBe('[2001:db8::1]:25565');
    expect(normalizeServer('EXAMPLE.NET')).toBe('example.net');
    expect(normalizeServer('')).toBe('');
  });

});

describe('scanLoadedTargets', () => {
  it('returns only target blocks from the bot client world', () => {
    const positions = [{ x: 1, y: 20, z: 3 }, { x: 4, y: 21, z: 6 }, { x: 7, y: 22, z: 9 }];
    const blocks = new Map([
      ['1,20,3', { name: 'spawner' }],
      ['4,21,6', { name: 'stone' }],
      ['7,22,9', { name: 'purple_shulker_box' }]
    ]);
    const bot = {
      entity: { position: { x: 0, y: 64, z: 0 } },
      game: { dimension: 'minecraft:overworld' },
      findBlocks: vi.fn(() => positions),
      blockAt: position => blocks.get([position.x, position.y, position.z].join(','))
    };
    const account = { id: 'account-1', host: 'play.example', port: 25565 };
    const found = scanLoadedTargets(bot, account);
    expect(found).toHaveLength(2);
    expect(found.map(item => item.type)).toEqual(['spawner', 'shulker']);
    expect(found[0]).toMatchObject({ accountId: 'account-1', server: 'play.example:25565', dimension: 'minecraft:overworld', x: 1, y: 20, z: 3 });
    expect(bot.findBlocks).toHaveBeenCalledTimes(3);
    expect(bot.findBlocks.mock.calls.map(([options]) => options.count)).toEqual([80, 40, 40]);
    expect(bot.findBlocks.mock.calls.every(([options]) => options.maxDistance === 48)).toBe(true);
  });

  it('rejects out-of-radius and non-finite results even if the adapter returns them', () => {
    const origin = { x: 0, y: 64, z: 0 };
    const positions = [
      { x: 1, y: 64, z: 1 },
      { x: 100, y: 64, z: 0 },
      { x: Number.NaN, y: 64, z: 0 }
    ];
    const bot = {
      entity: { position: origin },
      game: { dimension: 'minecraft:overworld' },
      findBlocks: vi.fn(() => positions),
      blockAt: vi.fn(() => ({ name: 'spawner' }))
    };
    const found = scanLoadedTargets(bot, { id: 'a', host: 'example.org', port: 25565 }, { maxDistance: 16 });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ x: 1, y: 64, z: 1 });
    expect(bot.blockAt).toHaveBeenCalledTimes(1);
  });

  it('does not scan when the bot position is invalid', () => {
    const bot = { entity: { position: { x: Number.NaN, y: 64, z: 0 } }, findBlocks: vi.fn(), blockAt: vi.fn() };
    expect(scanLoadedTargets(bot, { id: 'a', host: 'example.org', port: 25565 })).toEqual([]);
    expect(bot.findBlocks).not.toHaveBeenCalled();
  });

  it('does not scan if the bot has no spawned entity', () => {
    const bot = { entity: null, findBlocks: vi.fn(), blockAt: vi.fn() };
    expect(scanLoadedTargets(bot, { id: 'x', host: 'h', port: 1 })).toEqual([]);
    expect(bot.findBlocks).not.toHaveBeenCalled();
  });
});
