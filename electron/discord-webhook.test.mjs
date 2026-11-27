import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { validateDiscordWebhookUrl, buildDiscordPayload, sendDiscordWebhook } = require('./discord-webhook.cjs');

const valid = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_ABC-123';

describe('optional Discord webhook delivery', () => {
  it('accepts only HTTPS Discord webhook endpoints', () => {
    expect(validateDiscordWebhookUrl(valid)).toBe(valid);
    expect(() => validateDiscordWebhookUrl('http://discord.com/api/webhooks/1/token')).toThrow('HTTPS');
    expect(() => validateDiscordWebhookUrl('https://evil.example/api/webhooks/1/token')).toThrow('HTTPS');
    expect(() => validateDiscordWebhookUrl('https://discord.com/channels/1/2')).toThrow('HTTPS');
    expect(() => validateDiscordWebhookUrl(valid + '?wait=true')).toThrow('HTTPS');
    expect(() => validateDiscordWebhookUrl(valid.replace('discord.com/', 'discord.com:444/'))).toThrow('HTTPS');
  });

  it('prevents mention parsing and bounds outgoing content', () => {
    const payload = buildDiscordPayload({ title: 'New target', detail: '@everyone spawner at 1, 2, 3' });
    expect(payload.allowed_mentions).toEqual({ parse: [] });
    expect(payload.content).toContain('@everyone');
    expect(payload.content.length).toBeLessThanOrEqual(1800);
  });

  it('posts JSON and rejects unsuccessful HTTP responses', async () => {
    const fetch = vi.fn(async (_url, options) => ({ ok: true, status: 204, options }));
    await expect(sendDiscordWebhook(valid, { title: 'Bot online' }, fetch)).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledWith(valid, expect.objectContaining({ method: 'POST', headers: { 'content-type': 'application/json' } }));
    await expect(sendDiscordWebhook(valid, { title: 'Failed' }, async () => ({ ok: false, status: 429 }))).rejects.toThrow('HTTP 429');
  });
});
