import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { validCellKey, normalizeRecord, mergeRecords, createExplorationStore } = require('./exploration-store.cjs');
const record = (cellKey, extra = {}) => ({
  server: 'play.example:25565', dimension: 'minecraft:overworld',
  cellKey, lastVisited: '2026-01-01T00:00:00.000Z', ...extra
});
let directories = [];
afterEach(async () => {
  await Promise.all(directories.map(directory => rm(directory, { recursive: true, force: true })));
  directories = [];
});

describe('persistent exploration progress', () => {
  it('validates and normalizes grid cell records', () => {
    expect(validCellKey('-12,8')).toBe(true);
    expect(validCellKey('x,8')).toBe(false);
    expect(normalizeRecord(record('1,2'))).not.toBeNull();
    expect(normalizeRecord(record('invalid'))).toBeNull();
  });

  it('deduplicates cells by server and dimension while retaining latest visit time', () => {
    const merged = mergeRecords(
      [record('1,2')],
      [record('1,2', { lastVisited: '2026-02-01T00:00:00.000Z' }), record('1,2', { dimension: 'minecraft:the_nether' })]
    );
    expect(merged).toHaveLength(2);
    expect(merged.find(item => item.dimension === 'minecraft:overworld').lastVisited).toBe('2026-02-01T00:00:00.000Z');
  });

  it('persists concurrent completed cells and isolates server/dimension progress', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-progress-'));
    directories.push(directory);
    const file = join(directory, 'progress.json');
    const store = createExplorationStore(file);
    await Promise.all([
      store.markVisited('play.example:25565', 'minecraft:overworld', '1,2'),
      store.markVisited('play.example:25565', 'minecraft:overworld', '2,2'),
      store.markVisited('play.example:25565', 'minecraft:the_nether', '1,2')
    ]);
    const reopened = createExplorationStore(file);
    expect(await reopened.getVisited('play.example:25565', 'minecraft:overworld')).toEqual(new Set(['1,2', '2,2']));
    expect(await reopened.getVisited('play.example:25565', 'minecraft:the_nether')).toEqual(new Set(['1,2']));
    expect(await reopened.getVisited('other.example:25565', 'minecraft:overworld')).toEqual(new Set());
  });
});
