import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

  it('recovers progress from the last valid backup when the primary file is corrupted', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-progress-backup-'));
    directories.push(directory);
    const file = join(directory, 'progress.json');
    const store = createExplorationStore(file);
    await store.markVisited('play.example:25565', 'minecraft:overworld', '1,2');
    await store.markVisited('play.example:25565', 'minecraft:overworld', '2,2');
    const backup = JSON.parse(await readFile(file + '.bak', 'utf8'));
    expect(backup.map(item => item.cellKey)).toEqual(['1,2']);
    await writeFile(file, '{broken json', 'utf8');
    expect(await createExplorationStore(file).getVisited('play.example:25565', 'minecraft:overworld')).toEqual(new Set(['1,2']));
  });

  it('recovers from a nonempty primary array containing no valid cells without overwriting its backup', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-progress-invalid-records-'));
    directories.push(directory);
    const file = join(directory, 'progress.json');
    await writeFile(file, JSON.stringify([{ invalid: true }]), 'utf8');
    await writeFile(file + '.bak', JSON.stringify([record('7,8')]), 'utf8');
    const store = createExplorationStore(file);
    expect(await store.getVisited('play.example:25565', 'minecraft:overworld')).toEqual(new Set(['7,8']));
    await store.markVisited('play.example:25565', 'minecraft:overworld', '9,10');
    expect(JSON.parse(await readFile(file + '.bak', 'utf8')).map(item => item.cellKey)).toEqual(['7,8']);
  });

  it('fails visibly when both exploration progress files are invalid', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-progress-corrupt-'));
    directories.push(directory);
    const file = join(directory, 'progress.json');
    await writeFile(file, '{broken json', 'utf8');
    await writeFile(file + '.bak', '{}', 'utf8');
    await expect(createExplorationStore(file).read()).rejects.toThrow('backup');
  });
  it('recovers from throwing malformed progress fields and keeps accepting writes', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-malformed-progress-'));
    directories.push(directory);
    const file = join(directory, 'progress.json');
    await writeFile(file, JSON.stringify([record('1,2', { server: { toString: null } })]), 'utf8');
    await writeFile(file + '.bak', JSON.stringify([record('7,8')]), 'utf8');
    const store = createExplorationStore(file);
    expect(await store.getVisited('play.example:25565', 'minecraft:overworld')).toEqual(new Set(['7,8']));
    await store.markVisited('play.example:25565', 'minecraft:overworld', '9,10');
    expect(await store.getVisited('play.example:25565', 'minecraft:overworld')).toEqual(new Set(['7,8', '9,10']));
    expect(JSON.parse(await readFile(file + '.bak', 'utf8')).map(item => item.cellKey)).toEqual(['7,8']);
  });

  it('flush waits for queued exploration progress writes', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-progress-flush-'));
    directories.push(directory);
    const file = join(directory, 'progress.json');
    const store = createExplorationStore(file);
    const write = store.markVisited('play.example:25565', 'minecraft:overworld', '3,4');
    await store.flush();
    await write;
    expect(JSON.parse(await readFile(file, 'utf8')).map(item => item.cellKey)).toEqual(['3,4']);
  });

});
