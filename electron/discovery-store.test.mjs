import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { targetKey, normalizeTarget, mergeTargets, filterTargets, createTargetStore } = require('./discovery-store.cjs');
const sample = (overrides = {}) => ({
  accountId: 'account-1', server: 'play.example:25565', dimension: 'minecraft:overworld',
  block: 'spawner', type: 'spawner', x: 10, y: 20, z: 30,
  firstSeen: '2026-01-01T00:00:00.000Z', lastSeen: '2026-01-02T00:00:00.000Z',
  ...overrides
});

let directories = [];
afterEach(async () => {
  await Promise.all(directories.map(directory => rm(directory, { recursive: true, force: true })));
  directories = [];
});

describe('discovery store normalization and merging', () => {
  it('normalizes coordinates and rejects malformed targets', () => {
    expect(normalizeTarget(sample({ x: '10.9', y: 20, z: 30 })).x).toBe(10);
    expect(normalizeTarget(sample({ type: 'unknown' }))).toBeNull();
    expect(normalizeTarget(sample({ x: Infinity }))).toBeNull();
  });

  it('uses a case-normalized server, dimension and coordinates as the unique identity', () => {
    const target = sample({ server: 'Play.Example:25565' });
    expect(targetKey(target)).toBe(targetKey({ ...target, server: 'play.example:25565' }));
    expect(targetKey(target)).not.toBe(targetKey({ ...target, dimension: 'minecraft:the_nether' }));
    expect(targetKey(target)).not.toBe(targetKey({ ...target, server: 'other.example:25565' }));
  });

  it('normalizes legacy server host casing when reading and merging records', () => {
    const [normalized] = mergeTargets([], [sample({ server: 'Play.Example.COM:25565' })]);
    expect(normalized.server).toBe('play.example.com:25565');
    const merged = mergeTargets([sample({ server: 'Play.Example.COM:25565' })], [sample({ server: 'play.example.com:25565', type: 'shulker', block: 'purple_shulker_box' })]);
    expect(merged).toHaveLength(1);
    expect(merged[0].type).toBe('shulker');
  });

  it('persists a changed target block type at the same coordinate', () => {
    const original = sample();
    const replacement = sample({
      block: 'purple_shulker_box',
      type: 'shulker',
      firstSeen: '2026-02-01T00:00:00.000Z',
      lastSeen: '2026-02-02T00:00:00.000Z'
    });
    const [updated] = mergeTargets([original], [replacement]);
    expect(updated.block).toBe('purple_shulker_box');
    expect(updated.type).toBe('shulker');
    expect(updated.firstSeen).toBe(original.firstSeen);
    expect(updated.lastSeen).toBe(replacement.lastSeen);
  });

  it('preserves firstSeen while refreshing lastSeen and caps stored records', () => {
    const updated = mergeTargets([sample()], [sample({ firstSeen: '2026-02-01T00:00:00.000Z', lastSeen: '2026-02-02T00:00:00.000Z' })]);
    expect(updated).toHaveLength(1);
    expect(updated[0].firstSeen).toBe('2026-01-01T00:00:00.000Z');
    expect(updated[0].lastSeen).toBe('2026-02-02T00:00:00.000Z');
    expect(mergeTargets([], [sample(), sample({ x: 11 })], 1)).toHaveLength(1);
  });
});

describe('discovery search and pagination', () => {
  const targets = [
    sample(),
    sample({ type: 'shulker', block: 'purple_shulker_box', x: 11, lastSeen: '2026-02-01T00:00:00.000Z' }),
    sample({ type: 'container', block: 'trapped_chest', x: 12, dimension: 'minecraft:the_nether' })
  ];

  it('filters by text, category, server and dimension', () => {
    expect(filterTargets(targets, { query: 'purple' }).total).toBe(1);
    expect(filterTargets(targets, { type: 'container', dimension: 'nether' }).targets).toHaveLength(1);
    expect(filterTargets(targets, { server: 'PLAY.EXAMPLE', type: 'spawner' }).total).toBe(1);
    expect(filterTargets(targets, { query: '11, 20, 30' }).total).toBe(0);
  });

  it('sorts newest first and applies bounded pagination', () => {
    const page = filterTargets(targets, { offset: 1, limit: 1 });
    expect(page.total).toBe(3);
    expect(page.targets).toHaveLength(1);
    expect(page.targets[0].x).toBe(10);
    expect(filterTargets(targets, { limit: 999999 }).targets).toHaveLength(3);
  });
});

describe('persistent discovery target store', () => {
  it('persists concurrent upserts and returns searchable data', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-store-'));
    directories.push(directory);
    const file = join(directory, 'targets.json');
    const store = createTargetStore(file);
    await Promise.all([
      store.upsert([sample()]),
      store.upsert([sample({ type: 'shulker', block: 'blue_shulker_box', x: 40 })])
    ]);
    const reopened = createTargetStore(file);
    const result = await reopened.search({ query: 'blue', limit: 10 });
    expect(result.total).toBe(1);
    expect(result.targets[0].block).toBe('blue_shulker_box');
    expect(await reopened.read()).toHaveLength(2);
  });

  it('starts with an empty store when the file does not exist', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-empty-'));
    directories.push(directory);
    expect(await createTargetStore(join(directory, 'missing.json')).read()).toEqual([]);
  });

  it('recovers the last valid target snapshot when the primary file is corrupted', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-backup-'));
    directories.push(directory);
    const file = join(directory, 'targets.json');
    const store = createTargetStore(file);
    await store.upsert([sample()]);
    await store.upsert([sample({ x: 11 })]);
    const backup = JSON.parse(await readFile(file + '.bak', 'utf8'));
    expect(backup).toHaveLength(1);
    expect(backup[0].x).toBe(10);

    await writeFile(file, '{broken json', 'utf8');
    const recovered = await createTargetStore(file).read();
    expect(recovered).toHaveLength(1);
    expect(recovered[0].x).toBe(10);
  });

  it('uses the backup when the primary is a nonempty array containing no valid targets', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-invalid-records-'));
    directories.push(directory);
    const file = join(directory, 'targets.json');
    await writeFile(file, JSON.stringify([{ invalid: true }]), 'utf8');
    await writeFile(file + '.bak', JSON.stringify([sample({ x: 77 })]), 'utf8');
    const store = createTargetStore(file);
    expect((await store.read()).map(target => target.x)).toEqual([77]);
    await store.upsert([sample({ x: 78 })]);
    expect(JSON.parse(await readFile(file + '.bak', 'utf8')).map(target => target.x)).toEqual([77]);
  });

  it('keeps the newest observation when canonical server identities collide', () => {
    const older = sample({ server: 'PLAY.EXAMPLE.:25565', block: 'chest', type: 'container', lastSeen: '2026-01-01T00:00:00.000Z' });
    const newer = sample({ server: 'play.example:25565', block: 'purple_shulker_box', type: 'shulker', lastSeen: '2026-02-01T00:00:00.000Z' });
    const merged = mergeTargets([newer, older], []);
    expect(merged).toHaveLength(1);
    expect(merged[0].block).toBe('purple_shulker_box');
    expect(merged[0].lastSeen).toBe('2026-02-01T00:00:00.000Z');
  });

  it('fails visibly when both target files contain no valid records', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-invalid-backup-'));
    directories.push(directory);
    const file = join(directory, 'targets.json');
    await writeFile(file, JSON.stringify([{ invalid: true }]), 'utf8');
    await writeFile(file + '.bak', JSON.stringify([{ alsoInvalid: true }]), 'utf8');
    await expect(createTargetStore(file).read()).rejects.toThrow('backup');
  });

  it('reports unrecoverable corruption when neither primary nor backup is valid', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-corrupt-'));
    directories.push(directory);
    const file = join(directory, 'targets.json');
    await writeFile(file, '{broken json', 'utf8');
    await expect(createTargetStore(file).read()).rejects.toThrow('backup');
  });
  it('recovers from throwing malformed record fields and keeps accepting writes', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-malformed-primary-'));
    directories.push(directory);
    const file = join(directory, 'targets.json');
    await writeFile(file, JSON.stringify([sample({ server: { toString: null } })]), 'utf8');
    await writeFile(file + '.bak', JSON.stringify([sample({ x: 77 })]), 'utf8');
    const store = createTargetStore(file);
    expect((await store.read()).map(target => target.x)).toEqual([77]);
    await store.upsert([sample({ x: 78 })]);
    expect(JSON.parse(await readFile(file, 'utf8')).map(target => target.x)).toEqual([77, 78]);
    expect(JSON.parse(await readFile(file + '.bak', 'utf8')).map(target => target.x)).toEqual([77]);
  });

  it('identifies newly added targets atomically across concurrent bot scans', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-target-concurrency-'));
    directories.push(directory);
    const store = createTargetStore(join(directory, 'targets.json'));
    const [first, second] = await Promise.all([
      store.upsertWithChanges([sample()]),
      store.upsertWithChanges([sample()])
    ]);
    expect(first.targets).toHaveLength(1);
    expect(second.targets).toHaveLength(1);
    expect(first.newlyAdded).toHaveLength(1);
    expect(second.newlyAdded).toHaveLength(0);
    expect(await store.read()).toHaveLength(1);
  });

  it('flush waits for queued target writes', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-target-flush-'));
    directories.push(directory);
    const file = join(directory, 'targets.json');
    const store = createTargetStore(file);
    const write = store.upsert([sample()]);
    await store.flush();
    await write;
    expect(JSON.parse(await readFile(file, 'utf8'))).toHaveLength(1);
  });

  it('does not persist a scan result when its generation is cancelled while queued', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mc-finder-stale-scan-'));
    directories.push(directory);
    const file = join(directory, 'targets.json');
    const store = createTargetStore(file);
    const firstWrite = store.upsert([sample({ x: 10 })]);
    let validityChecks = 0;
    const staleWrite = store.upsertWithChanges([sample({ x: 99 })], {
      isCurrent: () => ++validityChecks < 3
    });
    const [, staleResult] = await Promise.all([firstWrite, staleWrite]);
    expect(validityChecks).toBe(3);
    expect(staleResult).toMatchObject({ cancelled: true, newlyAdded: [] });
    expect((await store.read()).map(target => target.x)).toEqual([10]);
  });

});
