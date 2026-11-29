const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const SETTINGS_VERSION = 1;
const MODES = ['none', 'command', 'gui'];

function defaults() {
  return {
    version: SETTINGS_VERSION,
    login: { autoLogin: false, loginCommand: '/login {password}', autoRegister: false, registerCommand: '/register {password} {password}', transferMode: 'none', transferCommand: '', secondMenuTarget: '', commandDelayMs: 1500, slowLogin: true, extraAfkCommands: [] },
    automation: { antiAfk: false, antiAfkIntervalSeconds: 45, autoEat: false, autoClicker: false, autoCommands: false, aiChat: false, movementAntiAfk: false, movementAntiAfkIntervalSeconds: 60, movementAntiAfkDurationMs: 700 },
    connection: { autoReconnect: true, autoRespawn: false, reconnectDelaySeconds: 5, maxReconnectAttempts: 5, lowPowerMode: false, customOptions: {} },
    notifications: { offlineAfter60Seconds: true, lowHealth: false, lowHealthThreshold: 6, privateMessage: false, nearbyPlayer: false, pauseOnVerification: true, stopWhenPlayerNearby: false },
    advanced: { group: 'Default', notes: '' }
  };
}

function boundedString(value, max, label) {
  if (typeof value !== 'string' || value.length > max) throw new Error(label + ' is invalid.');
  return value;
}
function bool(value, fallback) { return typeof value === 'boolean' ? value : fallback; }
function integer(value, min, max, fallback, label) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(label + ' is out of range.');
  return value;
}
function normalizeProfileSettings(input) {
  const base = defaults();
  if (input === undefined || input === null) return base;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Character settings must be an object.');
  const section = name => input[name] && typeof input[name] === 'object' && !Array.isArray(input[name]) ? input[name] : {};
  const login = section('login'), automation = section('automation'), connection = section('connection'), notifications = section('notifications'), advanced = section('advanced');
  const mode = login.transferMode === undefined ? base.login.transferMode : login.transferMode;
  if (!MODES.includes(mode)) throw new Error('Unknown server transfer mode.');
  const commands = login.extraAfkCommands === undefined ? [] : login.extraAfkCommands;
  if (!Array.isArray(commands) || commands.length > 20) throw new Error('At most 20 extra AFK commands are allowed.');
  const customOptions = connection.customOptions === undefined ? {} : connection.customOptions;
  if (!customOptions || typeof customOptions !== 'object' || Array.isArray(customOptions) || Object.keys(customOptions).length > 20) throw new Error('Custom connection options are invalid.');
  const safeOptions = {};
  for (const [key, value] of Object.entries(customOptions)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key) || !['string','number','boolean'].includes(typeof value) || (typeof value === 'string' && value.length > 200)) throw new Error('Custom connection option is invalid.');
    safeOptions[key] = value;
  }
  return {
    version: SETTINGS_VERSION,
    login: {
      autoLogin: bool(login.autoLogin, false), loginCommand: boundedString(login.loginCommand ?? base.login.loginCommand, 120, 'Login command'),
      autoRegister: bool(login.autoRegister, false), registerCommand: boundedString(login.registerCommand ?? base.login.registerCommand, 120, 'Register command'),
      transferMode: mode, transferCommand: boundedString(login.transferCommand ?? '', 120, 'Transfer command'),
      secondMenuTarget: boundedString(login.secondMenuTarget ?? '', 80, 'Menu target'),
      commandDelayMs: integer(login.commandDelayMs, 250, 10000, base.login.commandDelayMs, 'Command delay'),
      slowLogin: bool(login.slowLogin, true), extraAfkCommands: commands.map(value => boundedString(value, 120, 'AFK command').trim()).filter(Boolean)
    },
    automation: {
      antiAfk: bool(automation.antiAfk, false), antiAfkIntervalSeconds: integer(automation.antiAfkIntervalSeconds, 10, 600, 45, 'Anti-AFK interval'),
      autoEat: bool(automation.autoEat, false), autoClicker: bool(automation.autoClicker, false), autoCommands: bool(automation.autoCommands, false), aiChat: bool(automation.aiChat, false),
      movementAntiAfk: bool(automation.movementAntiAfk, false), movementAntiAfkIntervalSeconds: integer(automation.movementAntiAfkIntervalSeconds, 15, 300, 60, 'Movement Anti-AFK interval'), movementAntiAfkDurationMs: integer(automation.movementAntiAfkDurationMs, 300, 1500, 700, 'Movement Anti-AFK duration')
    },
    connection: {
      autoReconnect: bool(connection.autoReconnect, true), autoRespawn: bool(connection.autoRespawn, false),
      reconnectDelaySeconds: integer(connection.reconnectDelaySeconds, 1, 300, 5, 'Reconnect delay'),
      maxReconnectAttempts: integer(connection.maxReconnectAttempts, 0, 20, 5, 'Reconnect attempts'),
      lowPowerMode: bool(connection.lowPowerMode, false), customOptions: safeOptions
    },
    notifications: {
      offlineAfter60Seconds: bool(notifications.offlineAfter60Seconds, true), lowHealth: bool(notifications.lowHealth, false),
      lowHealthThreshold: integer(notifications.lowHealthThreshold, 1, 20, 6, 'Health threshold'),
      privateMessage: bool(notifications.privateMessage, false), nearbyPlayer: bool(notifications.nearbyPlayer, false),
      pauseOnVerification: bool(notifications.pauseOnVerification, true), stopWhenPlayerNearby: bool(notifications.stopWhenPlayerNearby, false)
    },
    advanced: { group: boundedString(advanced.group ?? 'Default', 40, 'Group'), notes: boundedString(advanced.notes ?? '', 500, 'Notes') }
  };
}

function createProfileSettingsStore(filePath) {
  let queue = Promise.resolve();
  const backupPath = filePath + '.bak';
  async function readDirect() {
    try {
      const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Profile settings file is invalid.');
      const result = {};
      for (const [id, value] of Object.entries(parsed)) if (/^[0-9a-f-]{36}$/i.test(id)) result[id] = normalizeProfileSettings(value);
      return result;
    } catch (error) {
      try {
        const parsed = JSON.parse(await fs.readFile(backupPath, 'utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Backup format is invalid.');
        const result = {};
        for (const [id, value] of Object.entries(parsed)) if (/^[0-9a-f-]{36}$/i.test(id)) result[id] = normalizeProfileSettings(value);
        return result;
      } catch (backupError) {
        if (backupError.code === 'ENOENT' && error.code === 'ENOENT') return {};
        if (backupError.code === 'ENOENT') throw error;
        throw new Error('Character settings and backup are unreadable.');
      }
    }
  }
  async function writeDirect(value) {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const temp = filePath + '.' + crypto.randomUUID() + '.tmp';
    try {
      try {
        const current = JSON.parse(await fs.readFile(filePath, 'utf8'));
        if (current && typeof current === 'object' && !Array.isArray(current)) {
          for (const [id, value] of Object.entries(current)) if (/^[0-9a-f-]{36}$/i.test(id)) normalizeProfileSettings(value);
          await fs.copyFile(filePath, backupPath);
        }
      } catch (error) { if (error.code !== 'ENOENT') { /* Preserve the last known-good backup when the primary is corrupt. */ } }
      await fs.writeFile(temp, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temp, filePath);
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }
  function enqueue(fn) { const result = queue.then(fn); queue = result.catch(() => {}); return result; }
  return {
    read: () => enqueue(readDirect),
    get: id => enqueue(async () => (await readDirect())[id] || defaults()),
    set: (id, value) => enqueue(async () => {
      if (!/^[0-9a-f-]{36}$/i.test(String(id))) throw new Error('Invalid character identifier.');
      const all = await readDirect(); all[id] = normalizeProfileSettings(value); await writeDirect(all); return all[id];
    }),
    remove: id => enqueue(async () => { const all = await readDirect(); delete all[id]; await writeDirect(all); }),
    copy: (fromId, toId) => enqueue(async () => {
      const all = await readDirect();
      if (!all[fromId]) return defaults();
      all[toId] = normalizeProfileSettings(all[fromId]); await writeDirect(all); return all[toId];
    })
  };
}

module.exports = { SETTINGS_VERSION, defaults, normalizeProfileSettings, createProfileSettingsStore };
