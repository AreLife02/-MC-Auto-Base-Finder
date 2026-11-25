const { app, BrowserWindow, ipcMain, shell, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const mineflayer = require('mineflayer');
const { targetKey, scanLoadedTargets } = require('./discovery.cjs');

const isDev = !app.isPackaged;
let mainWindow;
const sessions = new Map();
const accountStatuses = new Map();
const chatHistory = new Map();
const reconnectAttempts = new Map();
const reconnectTimers = new Map();
const discoveryTimers = new Map();
const discoveryBusy = new Set();
const MAX_STORED_TARGETS = 10000;
const MAX_CHAT_MESSAGES = 200;
const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_BASE_DELAY_MS = 2000;
const RECONNECT_MAX_DELAY_MS = 30000;

function accountFile() {
  return path.join(app.getPath('userData'), 'accounts.json');
}

function targetFile() {
  return path.join(app.getPath('userData'), 'discovered-targets.json');
}

async function readTargets() {
  try {
    const raw = await fs.readFile(targetFile(), 'utf8');
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value : [];
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
}

async function writeTargets(targets) {
  const file = targetFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.tmp';
  await fs.writeFile(temp, JSON.stringify(targets.slice(-MAX_STORED_TARGETS), null, 2), { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temp, file);
}

async function scanAccountTargets(accountId) {
  if (discoveryBusy.has(accountId)) return;
  const session = sessions.get(accountId);
  if (!session || session.status !== 'online') {
    stopDiscovery(accountId, 'Bot is no longer online');
    return;
  }
  discoveryBusy.add(accountId);
  try {
    const accounts = await readAccounts();
    const account = accounts.find(item => item.id === accountId);
    if (!account) throw new Error('Saved server profile was not found.');
    const found = scanLoadedTargets(session.bot, account, { maxDistance: 48 });
    if (!found.length) {
      emitBotEvent(accountId, 'discovery-status', { discoveryStatus: 'scanning', detail: 'No supported targets in the currently loaded area' });
      return;
    }

    const stored = await readTargets();
    const byKey = new Map(stored.map(target => [targetKey(target), target]));
    const newlyFound = [];
    for (const item of found) {
      const key = targetKey(item);
      const existing = byKey.get(key);
      if (existing) {
        existing.lastSeen = item.lastSeen;
        existing.accountId = accountId;
      } else {
        byKey.set(key, item);
        newlyFound.push(item);
      }
    }
    const updated = Array.from(byKey.values()).slice(-MAX_STORED_TARGETS);
    await writeTargets(updated);
    emitBotEvent(accountId, 'discovery-targets', { targets: found, newCount: newlyFound.length, total: updated.length });
    emitBotEvent(accountId, 'discovery-status', { discoveryStatus: 'scanning', detail: newlyFound.length ? `Found ${newlyFound.length} new target(s)` : `Area checked; ${found.length} known target(s) refreshed` });
  } catch (error) {
    emitBotEvent(accountId, 'discovery-status', { discoveryStatus: 'error', detail: error.message || String(error) });
  } finally {
    discoveryBusy.delete(accountId);
  }
}

function stopDiscovery(accountId, detail = 'Discovery stopped') {
  const timer = discoveryTimers.get(accountId);
  if (timer) clearInterval(timer);
  discoveryTimers.delete(accountId);
  discoveryBusy.delete(accountId);
  emitBotEvent(accountId, 'discovery-status', { discoveryStatus: 'stopped', detail });
}

async function startDiscovery(accountId) {
  if (discoveryTimers.has(accountId)) return { started: true, alreadyRunning: true };
  const session = sessions.get(accountId);
  if (!session || session.status !== 'online') throw new Error('Connect this bot and wait until it is online before starting discovery.');
  const timer = setInterval(() => scanAccountTargets(accountId), 8000);
  if (typeof timer.unref === 'function') timer.unref();
  discoveryTimers.set(accountId, timer);
  emitBotEvent(accountId, 'discovery-status', { discoveryStatus: 'scanning', detail: 'Inspecting only blocks in the client-loaded area (48-block radius)' });
  await scanAccountTargets(accountId);
  return { started: true, alreadyRunning: false };
}

function authCacheDir(accountId) {
  return path.join(app.getPath('userData'), 'auth-cache', accountId);
}

async function readAccounts() {
  try {
    const raw = await fs.readFile(accountFile(), 'utf8');
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value : [];
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
}

async function writeAccounts(accounts) {
  const file = accountFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.tmp';
  await fs.writeFile(temp, JSON.stringify(accounts, null, 2), { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temp, file);
}

function emitBotEvent(accountId, type, data = {}) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('bot:event', { accountId, type, ...data, at: new Date().toISOString() });
  }
}

function setAccountStatus(accountId, status, detail = '') {
  accountStatuses.set(accountId, status);
  emitBotEvent(accountId, 'status', { status, detail });
}

function pushChat(accountId, direction, message) {
  const entry = { direction, message: String(message).slice(0, 2000), at: new Date().toISOString() };
  const history = chatHistory.get(accountId) || [];
  history.push(entry);
  if (history.length > MAX_CHAT_MESSAGES) history.splice(0, history.length - MAX_CHAT_MESSAGES);
  chatHistory.set(accountId, history);
  emitBotEvent(accountId, 'chat', entry);
}

function clearReconnect(accountId, resetAttempts = false) {
  const timer = reconnectTimers.get(accountId);
  if (timer) clearTimeout(timer);
  reconnectTimers.delete(accountId);
  if (resetAttempts) reconnectAttempts.delete(accountId);
}

function scheduleReconnect(accountId) {
  if (reconnectTimers.has(accountId) || sessions.has(accountId)) return;
  const attempts = reconnectAttempts.get(accountId) || 0;
  if (attempts >= MAX_RECONNECT_ATTEMPTS) {
    setAccountStatus(accountId, 'error', 'Reconnect limit reached. Start the bot manually to try again.');
    reconnectAttempts.delete(accountId);
    return;
  }

  const nextAttempt = attempts + 1;
  const delay = Math.min(RECONNECT_BASE_DELAY_MS * (2 ** (nextAttempt - 1)), RECONNECT_MAX_DELAY_MS);
  reconnectAttempts.set(accountId, nextAttempt);
  setAccountStatus(accountId, 'connecting', `Connection lost. Retry ${nextAttempt}/${MAX_RECONNECT_ATTEMPTS} in ${Math.ceil(delay / 1000)}s`);

  const timer = setTimeout(() => {
    reconnectTimers.delete(accountId);
    startBot(accountId).catch(error => {
      setAccountStatus(accountId, 'error', error.message || String(error));
    });
  }, delay);
  reconnectTimers.set(accountId, timer);
}

async function startBot(accountId) {
  clearReconnect(accountId);
  const accounts = await readAccounts();
  const account = accounts.find(item => item.id === accountId);
  if (!account) throw new Error('Saved account profile was not found.');
  if (sessions.has(accountId)) return { started: true, alreadyRunning: true };

  const authDirectory = authCacheDir(accountId);
  await fs.mkdir(authDirectory, { recursive: true });
  setAccountStatus(accountId, 'connecting', 'Starting Microsoft device-code authentication');

  let bot;
  try {
    bot = mineflayer.createBot({
      host: account.host,
      port: account.port,
      username: account.id,
      auth: 'microsoft',
      profilesFolder: authDirectory,
      version: account.version,
      onMsaCode: data => emitBotEvent(accountId, 'auth-code', {
        userCode: data.user_code,
        verificationUri: data.verification_uri,
        expiresIn: data.expires_in
      })
    });
  } catch (error) {
    setAccountStatus(accountId, 'error', error.message || String(error));
    throw error;
  }

  const session = { bot, status: 'connecting', stopRequested: false, kicked: false };
  sessions.set(accountId, session);
  bot.on('login', () => {
    session.status = 'connecting';
    setAccountStatus(accountId, 'connecting', 'Minecraft login accepted; waiting for world spawn');
  });
  bot.on('spawn', () => {
    clearReconnect(accountId, true);
    session.status = 'online';
    setAccountStatus(accountId, 'online', 'Connected and spawned');
  });
  bot.on('message', message => pushChat(accountId, 'incoming', message.toString()));
  bot.on('kicked', reason => {
    session.kicked = true;
    session.status = 'error';
    setAccountStatus(accountId, 'error', typeof reason === 'string' ? reason : JSON.stringify(reason));
  });
  bot.on('error', error => {
    session.status = 'error';
    setAccountStatus(accountId, 'error', error.message || String(error));
  });
  bot.on('end', () => {
    stopDiscovery(accountId, 'Bot disconnected; discovery paused');
    if (sessions.get(accountId) !== session) return;
    sessions.delete(accountId);
    if (session.stopRequested) {
      setAccountStatus(accountId, 'offline', 'Stopped by user');
      return;
    }
    if (session.kicked) {
      setAccountStatus(accountId, 'error', 'The server disconnected this bot. Automatic reconnect is paused.');
      reconnectAttempts.delete(accountId);
      return;
    }
    scheduleReconnect(accountId);
  });
  return { started: true, alreadyRunning: false };
}

async function stopBot(accountId) {
  stopDiscovery(accountId, 'Stopped by user');
  clearReconnect(accountId, true);
  const session = sessions.get(accountId);
  if (!session) {
    setAccountStatus(accountId, 'offline', 'Not connected');
    return true;
  }
  session.stopRequested = true;
  sessions.delete(accountId);
  const ended = new Promise(resolve => {
    const timeout = setTimeout(resolve, 1500);
    session.bot.once('end', () => { clearTimeout(timeout); resolve(); });
  });
  try { session.bot.quit('Stopped from MC Auto Base Finder'); } catch {}
  await ended;
  setAccountStatus(accountId, 'offline', 'Stopped by user');
  return true;
}

function registerIpc() {
  ipcMain.handle('accounts:list', async () => {
    const accounts = await readAccounts();
    return accounts.map(account => ({ ...account, status: accountStatuses.get(account.id) || 'offline' }));
  });
  ipcMain.handle('accounts:add', async (_event, input) => {
    const name = String(input?.name || '').trim();
    const host = String(input?.host || '').trim();
    const port = Number(input?.port ?? 25565);
    const version = String(input?.version || '1.21.11').trim();
    if (!version || version.length > 24) throw new Error('Enter a valid Minecraft version.');
    if (!name || name.length > 40) throw new Error('Account label must be 1–40 characters.');
    if (!host || host.length > 253 || /[\s/]/.test(host)) throw new Error('Enter a valid server host name or IP.');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port must be between 1 and 65535.');
    const accounts = await readAccounts();
    const account = { id: crypto.randomUUID(), name, host, port, version, status: 'offline', createdAt: new Date().toISOString() };
    accounts.push(account);
    await writeAccounts(accounts);
    return account;
  });
  ipcMain.handle('accounts:remove', async (_event, id) => {
    if (sessions.has(id)) await stopBot(id);
    const accounts = await readAccounts();
    await writeAccounts(accounts.filter(account => account.id !== id));
    accountStatuses.delete(id);
    chatHistory.delete(id);
    await fs.rm(authCacheDir(id), { recursive: true, force: true });
    return true;
  });
  ipcMain.handle('targets:list', async () => readTargets());
  ipcMain.handle('discovery:start', (_event, id) => startDiscovery(id));
  ipcMain.handle('discovery:stop', (_event, id) => { stopDiscovery(id, 'Stopped by user'); return true; });
  ipcMain.handle('bot:start', (_event, id) => startBot(id));
  ipcMain.handle('bot:stop', (_event, id) => stopBot(id));
  ipcMain.handle('bot:send', (_event, id, rawMessage) => {
    const message = String(rawMessage || '').trim();
    if (!message || message.length > 256 || /[\r\n]/.test(message)) throw new Error('Chat message must be 1–256 characters on one line.');
    const session = sessions.get(id);
    if (!session || session.status !== 'online') throw new Error('This bot is not connected.');
    session.bot.chat(message);
    pushChat(id, 'outgoing', message);
    return true;
  });
  ipcMain.handle('bot:history', (_event, id) => chatHistory.get(id) || []);
  ipcMain.handle('auth:open-microsoft', () => shell.openExternal('https://www.microsoft.com/link'));
  ipcMain.handle('clipboard:write', (_event, value) => {
    const text = String(value || '').slice(0, 64);
    clipboard.writeText(text);
    return true;
  });
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, packaged: app.isPackaged }));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#0b0e14',
    title: 'MC Auto Base Finder',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.removeMenu();
  if (isDev) mainWindow.loadURL('http://127.0.0.1:5173');
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

app.whenReady().then(() => {
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', event => {
  for (const accountId of reconnectTimers.keys()) clearReconnect(accountId, true);
  for (const accountId of discoveryTimers.keys()) stopDiscovery(accountId, 'Application closing');
  if (sessions.size === 0) return;
  event.preventDefault();
  for (const [accountId, session] of sessions) {
    try { session.bot.quit('Application closing'); } catch {}
    sessions.delete(accountId);
    setAccountStatus(accountId, 'offline', 'Application closing');
  }
  app.quit();
});
