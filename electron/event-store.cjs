const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const LEVELS = new Set(['info', 'success', 'warning', 'error']);
const EVENT_TYPES = new Set(['bot-status', 'target-found', 'region-alert', 'rtp', 'discovery-error', 'exploration', 'app-error']);
const MAX_EVENTS = 5000;

function cleanText(value, maxLength = 500) {
  return String(value || '')
    .replace(/https:\/\/(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+/gi, '[redacted webhook]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, '[redacted]')
    .replace(/(access_token|refresh_token|client_secret|password|webhook)(\s*[:=]\s*)[^\s,;]+/gi, '$1$2[redacted]')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, maxLength);
}

function normalizeEvent(event) {
  if (!event || typeof event !== 'object' || !EVENT_TYPES.has(event.type)) return null;
  const level = LEVELS.has(event.level) ? event.level : 'info';
  const timestamp = typeof event.at === 'string' && Number.isFinite(Date.parse(event.at))
    ? new Date(event.at).toISOString()
    : new Date().toISOString();
  const title = cleanText(event.title, 100);
  if (!title) return null;
  return {
    id: typeof event.id === 'string' && event.id.length <= 64 ? event.id : randomUUID(),
    type: event.type,
    level,
    title,
    detail: cleanText(event.detail, 500),
    accountId: cleanText(event.accountId, 64),
    at: timestamp
  };
}

function createEventStore(filePath, options = {}) {
  const limit = Math.max(100, Math.min(Number(options.maxEvents) || MAX_EVENTS, MAX_EVENTS));
  let queue = Promise.resolve();

  async function readDirect() {
    try {
      const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
      return (Array.isArray(parsed) ? parsed : []).map(normalizeEvent).filter(Boolean).slice(-limit);
    } catch (error) {
      if (error && error.code === 'ENOENT') return [];
      throw new Error('Unable to read event history: ' + (error.message || String(error)));
    }
  }

  async function writeDirect(events) {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const temporaryPath = filePath + '.' + process.pid + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(temporaryPath, JSON.stringify(events.slice(-limit)), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temporaryPath, filePath);
    } catch (error) {
      await fs.rm(temporaryPath, { force: true }).catch(() => {});
      throw error;
    }
  }

  function enqueue(operation) {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  }

  function append(rawEvent) {
    const event = normalizeEvent(rawEvent);
    if (!event) return Promise.reject(new Error('Invalid application event.'));
    return enqueue(async () => {
      const events = await readDirect();
      events.push(event);
      await writeDirect(events);
      return event;
    });
  }

  function list(filters = {}) {
    return enqueue(async () => {
      const events = await readDirect();
      const accountId = String(filters.accountId || '');
      const level = LEVELS.has(filters.level) ? filters.level : 'all';
      const filtered = events.filter(event =>
        (!accountId || event.accountId === accountId) &&
        (level === 'all' || event.level === level)
      );
      const requestedLimit = Math.floor(Number(filters.limit) || 500);
      const safeLimit = Math.max(1, Math.min(requestedLimit, 1000));
      return filtered.slice(-safeLimit).reverse();
    });
  }

  return { append, list };
}

module.exports = { LEVELS, EVENT_TYPES, normalizeEvent, createEventStore };
