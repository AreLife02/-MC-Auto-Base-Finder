import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { createEventStore, normalizeEvent } = require('./event-store.cjs');
let directories = [];

afterEach(async () => {
  await Promise.all(directories.map(directory => rm(directory, { recursive: true, force: true })));
  directories = [];
});

async function storeFixture(options) {
  const directory = await mkdtemp(join(tmpdir(), 'mc-finder-events-'));
  directories.push(directory);
  return createEventStore(join(directory, 'events.json'), options);
}

describe('local application event history', () => {
  it('rejects unsupported events and sanitizes sensitive-looking values', () => {
    expect(normalizeEvent({ type: 'chat', title: 'message' })).toBeNull();
    expect(normalizeEvent({ type: 'region-alert', title: 'High-priority region' })).not.toBeNull();
    const event = normalizeEvent({
      type: 'app-error',
      level: 'error',
      title: 'Authentication error',
      detail: 'access_token=secret-value Bearer abc.def.ghi'
    });
    expect(event.detail).not.toContain('secret-value');
    expect(event.detail).not.toContain('abc.def.ghi');
    const webhookEvent = normalizeEvent({ type: 'app-error', title: 'Webhook', detail: 'https://discord.com/api/webhooks/123456789/secret-token' });
    expect(webhookEvent.detail).not.toContain('secret-token');
  });

  it('serializes concurrent appends and returns newest events first', async () => {
    const store = await storeFixture();
    await Promise.all([
      store.append({ type: 'bot-status', level: 'success', title: 'Bot online', accountId: 'a' }),
      store.append({ type: 'target-found', level: 'info', title: 'New target', accountId: 'a' }),
      store.append({ type: 'rtp', level: 'warning', title: 'RTP timed out', accountId: 'b' })
    ]);
    const all = await store.list();
    expect(all).toHaveLength(3);
    expect(all[0].title).toBe('RTP timed out');
    expect(await store.list({ accountId: 'a' })).toHaveLength(2);
    expect(await store.list({ level: 'warning' })).toHaveLength(1);
  });

  it('bounds history length and preserves data after reopening', async () => {
    const store = await storeFixture({ maxEvents: 100 });
    const events = Array.from({ length: 110 }, (_, index) => ({
      type: 'bot-status', title: 'Event ' + index, at: new Date(1700000000000 + index).toISOString()
    }));
    for (const event of events) await store.append(event);
    const reopened = await store.list({ limit: 1000 });
    expect(reopened).toHaveLength(100);
    expect(reopened[0].title).toBe('Event 109');
    expect(reopened[99].title).toBe('Event 10');
  });
});
