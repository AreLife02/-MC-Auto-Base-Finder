import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { analyzeRegions, DEFAULT_CELL_SIZE } = require('./region-analysis.cjs');
const target = (type, x, z, extra = {}) => ({
  server: 'play.example:25565', dimension: 'minecraft:overworld',
  type, x, y: 30, z, ...extra
});

describe('suspicious region analysis', () => {
  it('groups targets by server, dimension and bounded map cell', () => {
    const regions = analyzeRegions([
      target('spawner', 10, 10),
      target('container', 20, 20),
      target('shulker', 100, 100),
      target('spawner', 10, 10, { dimension: 'minecraft:the_nether' }),
      target('spawner', 10, 10, { server: 'other.example:25565' })
    ]);
    expect(regions).toHaveLength(4);
    expect(regions.every(region => region.targetCount === 1 || region.targetCount === 2)).toBe(true);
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

  it('clamps the cell size and ignores malformed targets', () => {
    expect(DEFAULT_CELL_SIZE).toBe(48);
    const regions = analyzeRegions([null, {}, target('spawner', 1, 1)], { cellSize: 1 });
    expect(regions).toHaveLength(1);
  });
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
