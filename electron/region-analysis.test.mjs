import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { analyzeRegions, DEFAULT_CELL_SIZE, DEFAULT_CLUSTER_DISTANCE } = require('./region-analysis.cjs');
const target = (type, x, z, extra = {}) => ({
  server: 'play.example:25565', dimension: 'minecraft:overworld',
  type, x, y: 30, z, ...extra
});

describe('suspicious region analysis', () => {
  it('groups targets by server, dimension and nearby horizontal position', () => {
    const regions = analyzeRegions([
      target('spawner', 10, 10),
      target('container', 20, 20),
      target('shulker', 100, 100),
      target('spawner', 10, 10, { dimension: 'minecraft:the_nether' }),
      target('spawner', 10, 10, { server: 'other.example:25565' })
    ]);
    expect(regions).toHaveLength(4);
    expect(regions.map(region => region.targetCount).sort()).toEqual([1, 1, 1, 2]);
  });

  it('merges close targets across the old fixed-cell boundary', () => {
    const regions = analyzeRegions([
      target('spawner', 47, 20),
      target('shulker', 49, 20)
    ]);
    expect(regions).toHaveLength(1);
    expect(regions[0]).toMatchObject({
      targetCount: 2,
      counts: { spawner: 1, shulker: 1, container: 0 },
      score: 60,
      x: 48,
      z: 20
    });
  });

  it('keeps distant targets in separate candidate regions', () => {
    const regions = analyzeRegions([
      target('spawner', 0, 0),
      target('shulker', 49, 0)
    ]);
    expect(regions).toHaveLength(2);
    expect(regions.map(region => region.targetCount)).toEqual([1, 1]);
  });

  it('bounds transitive clustering so a long chain cannot become one huge region', () => {
    const targets = [
      target('spawner', 0, 0),
      target('shulker', 40, 0),
      target('container', 80, 0),
      target('spawner', 120, 0)
    ];
    const forward = analyzeRegions(targets);
    const reverse = analyzeRegions(targets.slice().reverse());
    expect(forward.map(region => region.targetCount).sort()).toEqual([1, 3]);
    expect(reverse.map(region => region.targetCount).sort()).toEqual([1, 3]);
    expect(forward.map(region => region.id).sort()).toEqual(reverse.map(region => region.id).sort());
  });

  it('merges regions whose DNS hostnames differ only by case', () => {
    const regions = analyzeRegions([
      target('spawner', 10, 10, { server: 'Play.Example.COM:25565' }),
      target('shulker', 12, 10, { server: 'play.example.com:25565' })
    ]);
    expect(regions).toHaveLength(1);
    expect(regions[0].server).toBe('play.example.com:25565');
    expect(regions[0].counts).toEqual({ spawner: 1, shulker: 1, container: 0 });
  });

  it('scores mixed target clusters higher and explains the component counts', () => {
    const regions = analyzeRegions([
      target('spawner', 5, 5),
      target('spawner', 6, 5),
      target('shulker', 8, 5),
      target('shulker', 9, 5),
      target('container', 10, 5),
      target('container', 11, 5)
    ]);
    expect(regions).toHaveLength(1);
    expect(regions[0].score).toBe(100);
    expect(regions[0].level).toBe('very-high');
    expect(regions[0].confidence).toBe('elevated');
    expect(regions[0].counts).toEqual({ spawner: 2, shulker: 2, container: 2 });
    expect(regions[0].reasons).toContain('2 spawner(s): +70');
    expect(regions[0].reasons).toContain('Multiple target categories: +10');
    expect(regions[0].reasons).toContain('All three target categories: +10');
    expect(regions[0].reasons).toContain('Raw score 128 capped at 100');
  });

  it('does not label a single storage block as a confirmed base', () => {
    const [region] = analyzeRegions([target('container', 1, 1)]);
    expect(region.level).toBe('low');
    expect(region.confidence).toBe('weak');
    expect(region.score).toBe(4);
  });

  it('clamps cluster distance and ignores malformed targets', () => {
    expect(DEFAULT_CELL_SIZE).toBe(48);
    expect(DEFAULT_CLUSTER_DISTANCE).toBe(48);
    const regions = analyzeRegions([null, {}, target('spawner', 1, 1)], { cellSize: 1 });
    expect(regions).toHaveLength(1);
  });

  it('does not inflate region scores from duplicate coordinates or malformed records', () => {
    const duplicate = target('spawner', 10, 10, { lastSeen: '2026-11-25T10:00:00.000Z' });
    const newer = { ...duplicate, lastSeen: '2026-11-25T11:00:00.000Z' };
    const [region] = analyzeRegions([
      duplicate,
      newer,
      target('shulker', 12, 10),
      { ...target('spawner', 15, 10), y: Number.NaN },
      { ...target('unknown', 15, 10) }
    ]);
    expect(region.targetCount).toBe(2);
    expect(region.counts).toEqual({ spawner: 1, shulker: 1, container: 0 });
    expect(region.score).toBe(60);
  });

  it('keeps dimensions and server identities isolated even at identical coordinates', () => {
    const regions = analyzeRegions([
      target('spawner', 10, 10),
      target('shulker', 10, 10, { dimension: 'minecraft:the_nether' }),
      target('container', 10, 10, { server: 'other.example:25565' })
    ]);
    expect(regions).toHaveLength(3);
    expect(regions.every(region => region.targetCount === 1)).toBe(true);
  });
});
