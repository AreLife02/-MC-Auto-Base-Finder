'use strict';

const FOOD_NAMES = new Set([
  'apple','golden_apple','enchanted_golden_apple','bread','baked_potato','potato','carrot',
  'golden_carrot','beetroot','beetroot_soup','mushroom_stew','rabbit_stew','cooked_beef',
  'cooked_porkchop','cooked_chicken','cooked_mutton','cooked_rabbit','cooked_cod','cooked_salmon',
  'pumpkin_pie','cookie','melon_slice','dried_kelp','sweet_berries','glow_berries','honey_bottle'
]);
const VERIFY_PATTERN = /captcha|verification|verify\s+(you|yourself)|doğrula|dogrula|güvenlik kodu|guvenlik kodu/i;
const REGISTER_PATTERN = /register|\/reg\b|kay[ıi]t\s+ol|kay[ıi]t\s+yap/i;
const LOGIN_PATTERN = /login|log\s*in|\/log(?:in)?\b|\/l\b|giri[sş]\s+yap|[şs]ifre/i;
const AUTH_SUCCESS_PATTERN = /(?<!not\s)(?:successfully\s+(?:logged\s*in|registered|authenticated)|(?<!not\s)logged\s*in|login\s+successful|registration\s+successful|ba[şs]ar[ıi]yla\s+(?:giri[şs]|kay[ıi]t)|giri[şs]\s+ba[şs]ar[ıi]l[ıi]|kay[ıi]t\s+ba[şs]ar[ıi]l[ıi])/i;
const AUTH_FAILURE_PATTERN = /(?:incorrect|wrong|invalid)\s+password|password\s+(?:is\s+)?(?:incorrect|wrong|invalid)|login\s+failed|[şs]ifre\s+(?:yanl[ıi][şs]|hatal[ıi]|geçersiz|gecersiz)|yanl[ıi][şs]\s+[şs]ifre/i;

function renderSecretCommand(template, password) {
  if (typeof template !== 'string' || !template.trim() || typeof password !== 'string' || !password) return '';
  if (/[\r\n\0]/.test(template) || template.length > 120 || /[\r\n\0]/.test(password)) return '';
  const command = template.replace(/\{password\}/gi, password).trim();
  if (!command.startsWith('/') || command.length > 256 || /[\r\n\0]/.test(command)) return '';
  return command;
}

function createAutomationRuntime({ bot, settings, getPassword, notify = () => {}, onAuthCommand, onNearbyPlayer, isMovementSafe, timers = globalThis }) {
  let active = false;
  let disposed = false;
  let tickTimer = null;
  let transferTimer = null;
  let movementTimer = null;
  let nextMovementAt = 0;
  let activeMovement = '';
  let lastAuthAt = 0;
  let authKind = '';
  let pendingAuthKind = '';
  let pendingAuthUntil = 0;
  let lastFoodAttempt = 0;
  let lastClickAt = 0;
  let commandIndex = 0;
  let busyEating = false;
  let transferSent = false;
  let lowHealthAlerted = false;
  const nearbyPlayers = new Set();
  const notificationAt = new Map();
  const config = settings || {};
  const login = config.login || {};
  const automation = config.automation || {};
  const commands = Array.isArray(login.extraAfkCommands) ? login.extraAfkCommands.filter(value => typeof value === 'string' && value.trim().startsWith('/') && value.length <= 120) : [];
  const sendAuth = typeof onAuthCommand === 'function' ? onAuthCommand : command => bot.chat(command);
  const notifications = config.notifications || {};
  const handleNearbyPlayer = typeof onNearbyPlayer === 'function' ? onNearbyPlayer : () => {};
  const canMove = typeof isMovementSafe === 'function' ? isMovementSafe : () => true;
  const MOVEMENT_CONTROLS = ['forward', 'back', 'left', 'right'];
  function stopMovement() {
    if (movementTimer) timers.clearTimeout(movementTimer);
    movementTimer = null;
    for (const control of MOVEMENT_CONTROLS) {
      try { bot.setControlState(control, false); } catch {}
    }
    activeMovement = '';
  }
  function runMovement(now) {
    if (!automation.movementAntiAfk || movementTimer || now < nextMovementAt) return;
    const intervalSeconds = Math.max(15, Math.min(300, Number(automation.movementAntiAfkIntervalSeconds) || 60));
    nextMovementAt = now + intervalSeconds * 1000;
    if (!bot.entity?.position || bot.entity.onGround === false) return;
    try { if (!canMove()) return; } catch { return; }
    const direction = MOVEMENT_CONTROLS[Math.floor(Math.random() * MOVEMENT_CONTROLS.length)];
    const durationMs = Math.max(300, Math.min(1500, Number(automation.movementAntiAfkDurationMs) || 700));
    stopMovement();
    try {
      bot.setControlState(direction, true);
      activeMovement = direction;
      movementTimer = timers.setTimeout(() => {
        movementTimer = null;
        stopMovement();
      }, durationMs);
      if (typeof movementTimer?.unref === 'function') movementTimer.unref();
    } catch { stopMovement(); }
  }
  function notifyLimited(key, title, detail, level = 'warning', cooldownMs = 60000) {
    const now = Date.now();
    if (notificationAt.has(key) && now - notificationAt.get(key) < cooldownMs) return;
    notificationAt.set(key, now);
    notify(title, detail, level);
  }
  function checkNearbyPlayers(now) {
    if (!(notifications.nearbyPlayer || notifications.stopWhenPlayerNearby) || !bot.entity?.position || !bot.players) return;
    const current = new Set();
    for (const player of Object.values(bot.players)) {
      if (!player || !player.username || player.username === bot.username || !player.entity?.position) continue;
      const distance = bot.entity.position.distanceTo
        ? bot.entity.position.distanceTo(player.entity.position)
        : Math.hypot(bot.entity.position.x - player.entity.position.x, bot.entity.position.y - player.entity.position.y, bot.entity.position.z - player.entity.position.z);
      if (!Number.isFinite(distance) || distance > 8) continue;
      current.add(player.username);
      if (!nearbyPlayers.has(player.username)) {
        if (notifications.nearbyPlayer) notifyLimited('nearby:' + player.username, 'Player nearby', player.username + ' is within 8 blocks.', 'warning', 60000);
        if (notifications.stopWhenPlayerNearby) { try { handleNearbyPlayer(player.username); } catch {} }
      }
    }
    nearbyPlayers.clear();
    for (const username of current) nearbyPlayers.add(username);
  }

  async function handleMessage(rawText) {
    if (disposed || !rawText) return false;
    const text = String(rawText).slice(0, 1000);
    if (VERIFY_PATTERN.test(text)) {
      if (config.notifications?.pauseOnVerification !== false) pause();
      notify('Verification required — automation paused', 'The server requested a verification or CAPTCHA. Complete it manually; the app will not solve it.', 'warning');
      return false;
    }
    if (pendingAuthKind && Date.now() <= pendingAuthUntil && AUTH_SUCCESS_PATTERN.test(text)) {
      const completed = pendingAuthKind;
      pendingAuthKind = '';
      notify(completed === 'register' ? 'Registration confirmed' : 'Login confirmed', 'The server sent a message indicating that authentication succeeded.', 'success');
    } else if (pendingAuthKind && Date.now() <= pendingAuthUntil && AUTH_FAILURE_PATTERN.test(text)) {
      const failed = pendingAuthKind;
      pendingAuthKind = '';
      notify(failed === 'register' ? 'Registration may have failed' : 'Login failed', 'The server rejected the authentication attempt. Check the character password and command template.', 'error');
    } else if (pendingAuthKind && Date.now() > pendingAuthUntil) pendingAuthKind = '';
    if (notifications.privateMessage && /(?:whisper|private message|message from|tells you|-> you|fısıldadı|fisildadi|özel mesaj)/i.test(text)) {
      notifyLimited('private-message', 'Private message received', 'A server chat message appears to be a private message.', 'info', 10000);
    }
    const kind = REGISTER_PATTERN.test(text) ? 'register' : LOGIN_PATTERN.test(text) ? 'login' : '';
    if (!kind || (kind === 'register' ? !login.autoRegister : !login.autoLogin)) return false;
    const now = Date.now();
    if (authKind === kind && now - lastAuthAt < 30000) return false;
    if (now - lastAuthAt < 2500) return false;
    authKind = kind;
    lastAuthAt = now;
    try {
      const password = await getPassword();
      const template = kind === 'register' ? login.registerCommand : login.loginCommand;
      const command = renderSecretCommand(template, password);
      if (!command) {
        notify('Automatic authentication unavailable', 'No usable encrypted server password or valid command template is configured.', 'warning');
        return false;
      }
      sendAuth(command);
      pendingAuthKind = kind;
      pendingAuthUntil = Date.now() + 45000;
      notify(kind === 'register' ? 'Registration command sent' : 'Login command sent', 'The configured command was sent once; waiting for the server to confirm the result.', 'info');
      return true;
    } catch {
      notify('Automatic authentication failed', 'The encrypted server password could not be read. Check Windows secure storage and the character settings.', 'error');
      return false;
    }
  }

  async function eatIfNeeded(now) {
    if (!automation.autoEat || busyEating || !bot.entity || !Number.isFinite(bot.food) || bot.food > 14 || now - lastFoodAttempt < 5000) return;
    const item = bot.inventory?.items?.().find(entry => FOOD_NAMES.has(entry.name));
    if (!item) {
      lastFoodAttempt = now;
      notify('Automatic eating unavailable', 'The bot is hungry but has no supported food in its inventory.', 'warning');
      return;
    }
    lastFoodAttempt = now;
    busyEating = true;
    try {
      await bot.equip(item, 'hand');
      await bot.consume();
    } catch {
      notify('Automatic eating failed', 'The bot could not equip or consume the selected food.', 'warning');
    } finally { busyEating = false; }
  }

  function tick() {
    if (!active || disposed || !bot.entity) return;
    const now = Date.now();
    if (notifications.lowHealth && Number.isFinite(bot.health)) {
      const threshold = Math.max(1, Math.min(20, Number(notifications.lowHealthThreshold) || 6));
      if (bot.health <= threshold && !lowHealthAlerted) {
        lowHealthAlerted = true;
        notifyLimited('low-health', 'Bot health is low', 'Current health: ' + bot.health + ' / 20.', 'warning', 30000);
      } else if (bot.health > threshold + 2) lowHealthAlerted = false;
    }
    checkNearbyPlayers(now);
    runMovement(now);
    if (automation.autoClicker && now - lastClickAt >= 1000) {
      lastClickAt = now;
      try { bot.swingArm('right'); } catch { /* ignore transient bot state */ }
    }
    if ((automation.antiAfk || automation.autoCommands) && commands.length) {
      const interval = Math.max(10, Math.min(600, Number(automation.antiAfkIntervalSeconds) || 45)) * 1000;
      if (!tick.lastAfkAt || now - tick.lastAfkAt >= interval) {
        tick.lastAfkAt = now;
        const command = commands[commandIndex++ % commands.length];
        try { bot.chat(command); } catch { notify('AFK command failed', 'The configured AFK command could not be sent.', 'warning'); }
      }
    }
    eatIfNeeded(now).catch(() => {});
  }

  function start() {
    if (disposed || active) return;
    active = true;
    tick.lastAfkAt = 0;
    nextMovementAt = Date.now() + Math.max(15, Math.min(300, Number(automation.movementAntiAfkIntervalSeconds) || 60)) * 1000;
    if (!transferSent && login.transferMode === 'command' && typeof login.transferCommand === 'string') {
      const command = login.transferCommand.trim();
      if (command.startsWith('/') && command.length <= 120 && !/[\r\n\0]/.test(command)) {
        transferTimer = timers.setTimeout(() => {
          transferTimer = null;
          if (!active || disposed) return;
          transferSent = true;
          try { bot.chat(command); notify('Server transfer command sent', 'The configured transfer command was sent once.', 'info'); }
          catch { notify('Server transfer failed', 'The configured transfer command could not be sent.', 'warning'); }
        }, Math.max(250, Math.min(10000, Number(login.commandDelayMs) || 1500)));
        if (typeof transferTimer?.unref === 'function') transferTimer.unref();
      }
    }
    tickTimer = timers.setInterval(tick, 1000);
    if (typeof tickTimer?.unref === 'function') tickTimer.unref();
    if (typeof bot.on === 'function') bot.on('health', () => { if (active) tick(); });
    tick();
  }
  function pause() {
    active = false;
    if (tickTimer) timers.clearInterval(tickTimer);
    tickTimer = null;
    if (transferTimer) timers.clearTimeout(transferTimer);
    transferTimer = null;
    stopMovement();
    try { bot.setControlState('sneak', false); } catch {}
  }
  function dispose() {
    if (disposed) return;
    pause();
    disposed = true;
  }
  return { handleMessage, start, pause, dispose, stopMovement, get active() { return active; }, get activeMovement() { return activeMovement; } };
}

module.exports = { createAutomationRuntime, renderSecretCommand, FOOD_NAMES };
