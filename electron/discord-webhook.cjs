const ALLOWED_HOSTS = new Set(['discord.com', 'discordapp.com']);

function validateDiscordWebhookUrl(value) {
  let url;
  try { url = new URL(String(value || '').trim()); }
  catch { throw new Error('Enter a valid Discord webhook URL.'); }
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname.toLowerCase()) ||
      !/^\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+\/?$/.test(url.pathname) ||
      url.search || url.hash || url.username || url.password || url.port) {
    throw new Error('Webhook must be an HTTPS Discord webhook URL.');
  }
  return url.toString();
}

function buildDiscordPayload(event) {
  const title = String(event && event.title || 'MC Auto Base Finder event').slice(0, 100);
  const detail = String(event && event.detail || '').slice(0, 1200);
  const content = detail ? '**' + title + '**\n' + detail : '**' + title + '**';
  return { content: content.slice(0, 1800), allowed_mentions: { parse: [] } };
}

async function sendDiscordWebhook(url, event, fetchImpl = globalThis.fetch) {
  const validated = validateDiscordWebhookUrl(url);
  if (typeof fetchImpl !== 'function') throw new Error('HTTP delivery is unavailable in this runtime.');
  const response = await fetchImpl(validated, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(buildDiscordPayload(event)),
    signal: AbortSignal.timeout(5000)
  });
  if (!response || !response.ok) throw new Error('Discord webhook returned HTTP ' + (response && response.status || 'unknown') + '.');
  return true;
}

module.exports = { validateDiscordWebhookUrl, buildDiscordPayload, sendDiscordWebhook };
