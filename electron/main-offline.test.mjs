import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import Module from 'node:module';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Runs the real electron/main.cjs against a fake `electron` and `mineflayer`. This
// exercises the IPC handlers and the bot start path for offline and Microsoft
// accounts without a display or a Minecraft server. It does NOT prove that a real
// server accepts the connection.
const require = createRequire(import.meta.url);
const mainPath = require.resolve('./main.cjs');
const directories = [];
// On Windows, async file handles from the fake Electron process can briefly keep
// files in the temp profile open after a test finishes. Retry transient ENOTEMPTY/EPERM.
afterEach(async () => {
  while (directories.length) {
    await rm(directories.pop(), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

async function bootMain({ autoSpawn = true } = {}) {
  const userData = await mkdtemp(join(tmpdir(), 'mc-finder-offline-'));
  directories.push(userData);
  const handlers = new Map();
  const created = [];
  const frame = { url: 'http://127.0.0.1:5173/' };
  const webContents = { send() {}, setWindowOpenHandler() {}, on() {}, mainFrame: frame };
  const window = { webContents, removeMenu() {}, loadURL() {}, loadFile() {}, once() {}, isDestroyed: () => false };
  class BrowserWindow { constructor() { return window; } static getAllWindows() { return [window]; } }
  const fakeElectron = {
    app: { isPackaged: false, getPath: () => userData, getVersion: () => '0', whenReady: () => Promise.resolve(), on() {}, quit() {} },
    BrowserWindow,
    ipcMain: { handle: (channel, listener) => handlers.set(channel, listener) },
    shell: { openExternal: async () => {} },
    clipboard: { writeText() {} },
    safeStorage: { isEncryptionAvailable: () => true, encryptString: text => Buffer.from(text), decryptString: buffer => buffer.toString() }
  };
  const fakeMineflayer = {
    createBot(options) {
      const bot = new EventEmitter();
      bot.options = options;
      bot.entity = { position: { x: 0, y: 64, z: 0 } };
      bot.game = { dimension: 'overworld' };
      bot.quit = () => setImmediate(() => bot.emit('end'));
      bot.end = bot.quit;
      bot.chat = () => {};
      created.push(bot);
      if (autoSpawn) setImmediate(() => { bot.emit('login'); bot.emit('spawn'); });
      return bot;
    }
  };
  const originalLoad = Module._load;
  Module._load = function patched(request, ...rest) {
    if (request === 'electron') return fakeElectron;
    if (request === 'mineflayer') return fakeMineflayer;
    return originalLoad.call(this, request, ...rest);
  };
  delete require.cache[mainPath];
  try { require(mainPath); } finally { Module._load = originalLoad; }
  await new Promise(resolve => setImmediate(resolve));
  const call = (channel, ...args) => Promise.resolve().then(() => handlers.get(channel)({ sender: webContents, senderFrame: frame }, ...args));
  return { userData, call, created };
}

const server = { host: 'offline.example.net', port: 25565, version: '1.21.11' };
const exists = async path => { try { await stat(path); return true; } catch { return false; } };
const settle = () => new Promise(resolve => setTimeout(resolve, 40));

describe('offline accounts in the main process', () => {
  it('creates offline accounts from a player name and lists them with their type', async () => {
    const { call } = await bootMain();
    const account = await call('accounts:add', { authType: 'offline', username: 'Scout_1', ...server });
    expect(account.authType).toBe('offline');
    expect(account.username).toBe('Scout_1');
    expect(account.name).toBe('Scout_1');
    const listed = await call('accounts:list');
    expect(listed).toHaveLength(1);
    expect(listed[0].authType).toBe('offline');
    await expect(call('accounts:add', { authType: 'offline', username: 'scout_1', ...server })).rejects.toThrow();
    await expect(call('accounts:add', { authType: 'offline', username: 'x', ...server })).rejects.toThrow();
  });

  it('connects offline bots without Microsoft auth, tokens or an auth-cache directory', async () => {
    const { call, created, userData } = await bootMain();
    const account = await call('accounts:add', { authType: 'offline', username: 'Scout_1', ...server });
    await call('bot:start', account.id);
    await settle();
    expect(created).toHaveLength(1);
    expect(created[0].options).toEqual({ host: server.host, port: 25565, username: 'Scout_1', auth: 'offline', version: '1.21.11' });
    expect(await exists(join(userData, 'auth-cache'))).toBe(false);
    expect((await call('accounts:list'))[0].status).toBe('online');
    await call('bot:stop', account.id);
    expect((await call('accounts:list'))[0].status).toBe('offline');
  });

  it('runs many offline bots at once and keeps one bot failing from affecting the others', async () => {
    const { call, created } = await bootMain();
    const accounts = [];
    for (let index = 0; index < 12; index += 1) accounts.push(await call('accounts:add', { authType: 'offline', username: 'Bot_' + String(index).padStart(2, '0'), ...server }));
    await Promise.all(accounts.map(account => call('bot:start', account.id)));
    await settle();
    expect(created).toHaveLength(12);
    expect(new Set(created.map(bot => bot.options.username)).size).toBe(12);
    expect((await call('accounts:list')).filter(account => account.status === 'online')).toHaveLength(12);
    created[3].emit('error', new Error('Failed to verify username!'));
    await settle();
    const statuses = await call('accounts:list');
    expect(statuses.filter(account => account.status === 'online')).toHaveLength(11);
    expect(statuses.find(account => account.id === accounts[3].id).status).toBe('error');
    await Promise.all(accounts.map(account => call('bot:stop', account.id)));
  });

  it('still starts Microsoft accounts with the Microsoft options and a per-profile auth cache', async () => {
    const { call, created, userData } = await bootMain();
    const account = await call('accounts:add', { name: 'Main', ...server });
    expect(account.authType).toBe('microsoft');
    await call('bot:start', account.id);
    await settle();
    expect(created[0].options.auth).toBe('microsoft');
    expect(created[0].options.username).toBe(account.id);
    expect(typeof created[0].options.onMsaCode).toBe('function');
    expect(await exists(join(userData, 'auth-cache', account.id))).toBe(true);
    await call('bot:stop', account.id);
  });

  it('mixes both account types and removing an offline account touches no token cache', async () => {
    const { call, created, userData } = await bootMain();
    const microsoft = await call('accounts:add', { name: 'Main', ...server });
    const offline = await call('accounts:add', { authType: 'offline', username: 'Scout_1', ...server });
    await call('bot:start', microsoft.id);
    await call('bot:start', offline.id);
    await settle();
    expect(created.map(bot => bot.options.auth).sort()).toEqual(['microsoft', 'offline']);
    expect(await call('accounts:remove', offline.id)).toBe(true);
    expect(await exists(join(userData, 'auth-cache', microsoft.id))).toBe(true);
    expect((await call('accounts:list')).map(account => account.authType)).toEqual(['microsoft']);
    await call('bot:stop', microsoft.id);
  });
});

describe('chat before the world spawn (login plugins)', () => {
  it('accepts /login while connecting once the server accepted the login, and keeps chats separate', async () => {
    const { call, created } = await bootMain({ autoSpawn: false });
    const a = await call('accounts:add', { authType: 'offline', username: 'Alpha', ...server });
    const b = await call('accounts:add', { authType: 'offline', username: 'Beta', ...server });
    const sent = [];
    await call('bot:start', a.id); await call('bot:start', b.id);
    created.forEach((bot, index) => { bot.chat = text => sent.push([index, text]); });
    await expect(call('bot:send', a.id, '/login secret')).rejects.toThrow('not accepted');
    // Some servers deliver the login prompt before Mineflayer's public login event.
    created[0].emit('message', { toString: () => 'Please /login <password>' });
    await call('bot:send', a.id, '/login secret');
    // A late login event must not downgrade the prompt phase or disable the chat again.
    created[0].emit('login');
    await call('bot:send', a.id, '/login second-secret');
    expect(sent).toEqual([[0, '/login secret'], [0, '/login second-secret']]);
    const history = await call('bot:history', a.id);
    expect(history.map(entry => entry.direction)).toEqual(['incoming', 'outgoing', 'outgoing']);
    expect(history.map(entry => entry.message)).toEqual(['Please /login <password>', '/login ********', '/login ********']);
    expect(JSON.stringify(history)).not.toContain('secret');
    expect(JSON.stringify(history)).not.toContain('second-secret');
    expect(await call('bot:history', b.id)).toEqual([]);
    const entry = (await call('accounts:list')).find(item => item.id === a.id);
    expect(entry.status).toBe('connecting');
    expect(entry.phase).toBe('login-required');
  });

  it('separates joined from online: only a spawn makes the account online', async () => {
    const { call, created } = await bootMain({ autoSpawn: false });
    const a = await call('accounts:add', { authType: 'offline', username: 'Alpha', ...server });
    await call('bot:start', a.id);
    const state = async () => (await call('accounts:list')).find(item => item.id === a.id);
    expect(await state()).toMatchObject({ status: 'connecting', phase: 'connecting' });
    await expect(call('bot:send', a.id, '/login x')).rejects.toThrow('not accepted');
    created[0].emit('login');
    expect(await state()).toMatchObject({ status: 'connecting', phase: 'joined' });
    created[0].emit('message', { toString: () => 'Welcome!' });
    expect((await state()).phase).toBe('joined');
    created[0].emit('message', { toString: () => 'Please /register <password> <password>' });
    expect(await state()).toMatchObject({ status: 'connecting', phase: 'login-required' });
    created[0].emit('spawn');
    expect(await state()).toMatchObject({ status: 'online', phase: 'ready' });
  });

  it('persists per-character settings and encrypted server passwords through scoped IPC', async () => {
    const { call, userData } = await bootMain();
    const account = await call('accounts:add', { authType: 'offline', username: 'VaultBot', ...server });
    const initial = await call('accounts:settings:get', account.id);
    expect(initial.automation.antiAfk).toBe(false);
    await call('accounts:settings:set', account.id, { automation: { antiAfk: true }, advanced: { group: 'Test group' } });
    expect((await call('accounts:settings:get', account.id)).automation.antiAfk).toBe(true);
    await call('accounts:secret:set', account.id, 'private-server-password');
    expect(await call('accounts:secret:status', account.id)).toMatchObject({ configured: true, encryptionAvailable: true });
    const raw = await (await import('node:fs/promises')).readFile(join(userData, 'profile-secrets.json'), 'utf8');
    expect(raw).not.toContain('private-server-password');
    const accountJson = await (await import('node:fs/promises')).readFile(join(userData, 'accounts.json'), 'utf8');
    expect(accountJson).not.toContain('private-server-password');
    const copy = await call('accounts:duplicate', account.id);
    expect(copy.id).not.toBe(account.id);
    expect((await call('accounts:settings:get', copy.id)).automation.antiAfk).toBe(true);
    expect(await call('accounts:secret:status', copy.id)).toMatchObject({ configured: true });
    await call('accounts:remove', account.id);
    await expect(call('accounts:settings:get', account.id)).rejects.toThrow('not found');
    expect((await call('accounts:settings:get', copy.id)).automation.antiAfk).toBe(true);
    await call('accounts:remove', copy.id);
  });

  it('refuses to send once the bot is offline', async () => {
    const { call, created } = await bootMain();
    const a = await call('accounts:add', { authType: 'offline', username: 'Alpha', ...server });
    await call('bot:start', a.id); await settle();
    await call('bot:stop', a.id); await settle();
    await expect(call('bot:send', a.id, 'hello')).rejects.toThrow('not connected');
  });
});
