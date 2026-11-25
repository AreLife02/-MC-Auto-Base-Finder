import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { classifyBlock, scanLoadedTargets } = require('./discovery.cjs');

describe('prioritized loaded-world discovery', () => {
  it('recognizes canonical and colored target block names', () => {
    expect(classifyBlock('spawner')).toBe('spawner');
    expect(classifyBlock('mob_spawner')).toBe('spawner');
    expect(classifyBlock('shulker_box')).toBe('shulker');
    expect(classifyBlock('blue_shulker_box')).toBe('shulker');
    expect(classifyBlock('chest')).toBe('container');
    expect(classifyBlock('trapped_chest')).toBe('container');
    expect(classifyBlock('barrel')).toBe('container');
    expect(classifyBlock('stone')).toBeNull();
  });

  it('queries rare target categories separately so containers cannot crowd them out', () => {
    const entries = [
      [{ x: 1, y: 20, z: 3 }, 'spawner'],
      [{ x: 2, y: 20, z: 3 }, 'purple_shulker_box'],
      [{ x: 3, y: 20, z: 3 }, 'chest']
    ];
    const blocks = new Map(entries.map(([position, name]) => [[position.x, position.y, position.z].join(','), { name }]));
    const bot = {
      entity: { position: { x: 0, y: 64, z: 0 } },
      game: { dimension: 'minecraft:overworld' },
      findBlocks: vi.fn(({ matching, count }) => {
        expect(count).toBeGreaterThan(0);
        return entries.filter(([, name]) => matching({ name })).map(([position]) => position);
      }),
      blockAt: position => blocks.get([position.x, position.y, position.z].join(','))
    };
    const account = { id: 'account-1', host: 'play.example', port: 25565 };
    const found = scanLoadedTargets(bot, account);
    expect(bot.findBlocks).toHaveBeenCalledTimes(3);
    expect(found.map(target => target.type)).toEqual(['spawner', 'shulker', 'container']);
    expect(found[0]).toMatchObject({ accountId: 'account-1', server: 'play.example:25565', dimension: 'minecraft:overworld', x: 1, y: 20, z: 3 });
  });

  it('clamps configured scan distance and per-category result count', () => {
    const bot = {
      entity: { position: { x: 0, y: 64, z: 0 } },
      findBlocks: vi.fn(() => []),
      blockAt: vi.fn()
    };
    scanLoadedTargets(bot, { id: 'a', host: 'example.org', port: 25565 }, { maxDistance: 999, countPerType: 999 });
    for (const [options] of bot.findBlocks.mock.calls) {
      expect(options.maxDistance).toBe(128);
      expect(options.count).toBe(100);
    }
  });

  it('does not inspect data when the bot is not spawned or account data is invalid', () => {
    const bot = { entity: null, findBlocks: vi.fn(), blockAt: vi.fn() };
    expect(scanLoadedTargets(bot, { id: 'a', host: 'example.org', port: 25565 })).toEqual([]);
    expect(scanLoadedTargets({ ...bot, entity: { position: {} } }, null)).toEqual([]);
    expect(bot.findBlocks).not.toHaveBeenCalled();
  });
});
