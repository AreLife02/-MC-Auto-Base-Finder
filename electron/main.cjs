const { app, BrowserWindow, ipcMain, shell, clipboard, safeStorage, Notification } = require('electron');
const { createDesktopNotifier } = require('./desktop-notify.cjs');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const mineflayer = require('mineflayer');
const { MAX_ACTIVE_BOTS, hasBotCapacity } = require('./bot-capacity.cjs');
const { normalizeServer, scanLoadedTargets } = require('./discovery.cjs');
const { createTargetStore } = require('./discovery-store.cjs');
const { analyzeRegions } = require('./region-analysis.cjs');
const { chooseExplorationRoute, findPath, isSafeStand, isSafeTransition, standY } = require('./exploration.cjs');
const { createExplorationStore } = require('./exploration-store.cjs');
const { createExplorationCoordinator } = require('./exploration-coordinator.cjs');
const { createTokenVault, probeCacheFactorySupport } = require('./token-vault.cjs');
const { createAccountStore } = require('./account-store.cjs');
const { createProfileSettingsStore } = require('./profile-settings.cjs');
const { createProfileSecretStore } = require('./profile-secret-store.cjs');
const { looksLikeAuthPrompt, canChatInPhase } = require('./auth-prompt.cjs');
const { accountAuthType, parseNewAccountInput, hasDuplicateOfflineAccount, buildBotOptions, explainConnectionFailure } = require('./account-auth.cjs');
const { waitForBotEnd, shutdownSessions, canPublishStoppedStatus } = require('./session-shutdown.cjs');
const { canHandleSessionEvent } = require('./session-event-guard.cjs');
const { createSessionLifecycle } = require('./session-lifecycle.cjs');
const { createSessionStartManager } = require('./session-start-manager.cjs');
const { createAccountRemovalManager } = require('./account-removal-manager.cjs');
const { createExplorationStartManager } = require('./exploration-start-manager.cjs');
const { createRtpManager, validateRtpCommand } = require('./rtp-manager.cjs');
const { createRtpDiscoveryLoop } = require('./rtp-discovery-loop.cjs');
const { waitForLoadedArea } = require('./world-readiness.cjs');
const { createEventStore } = require('./event-store.cjs');
const { validateDiscordWebhookUrl, sendDiscordWebhook } = require('./discord-webhook.cjs');
const { toPublicAccount, resolveAuthCacheDirectory } = require('./account-profile.cjs');
const { isTrustedIpcSender, isTrustedNavigationUrl, isValidAccountId } = require('./ipc-security.cjs');
const { createAutomationRuntime } = require('./automation-runtime.cjs');

const isDev = !app.isPackaged;
let mainWindow;
let shutdownExitAllowed = false;
const sessionLifecycle = createSessionLifecycle();
const sessionStartManager = createSessionStartManager();
const accountRemovalManager = createAccountRemovalManager();
const explorationStartManager = createExplorationStartManager();
const explorationStartingDiscovery = new Set();
const rtpManager = createRtpManager();
const sessions = new Map();
const accountStatuses = new Map();
const accountPhases = new Map();
const chatHistory = new Map();
const reconnectAttempts = new Map();
const reconnectTimers = new Map();
const offlineNotificationTimers = new Map();
const discoveryTimers = new Map();
const discoveryGeneration = new Map();
const discoveryBusy = new Set();
const discoveryErrorSignatures = new Map();
const alertedRegions = new Set();
const explorationTasks = new Map();
const explorationMovementBlocks = new Set();
const rtpTasks = new Map();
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

const accountStore = createAccountStore(accountFile());
const profileSettingsStore = createProfileSettingsStore(path.join(app.getPath('userData'), 'profile-settings.json'));
const profileSecretStore = createProfileSecretStore({ filePath: path.join(app.getPath('userData'), 'profile-secrets.json'), safeStorage });
const targetStore = createTargetStore(targetFile(), { maxTargets: MAX_STORED_TARGETS });
const eventStore = createEventStore(path.join(app.getPath('userData'), 'events.json'));
const explorationStore = createExplorationStore(path.join(app.getPath('userData'), 'exploration-progress.json'));
const explorationCoordinator = createExplorationCoordinator();
const readTargets = () => targetStore.read();

async function scanAccountTargets(accountId, generation = discoveryGeneration.get(accountId), options = {}) {
  if (generation !== discoveryGeneration.get(accountId) || discoveryBusy.has(accountId)) return;
  const session = sessions.get(accountId);
  if (!session || session.status !== 'online') {
    stopDiscovery(accountId, 'Bot is no longer online');
    return;
  }
  const isCurrentScan = () =>
    generation === discoveryGeneration.get(accountId) &&
    sessions.get(accountId) === session &&
    session.status === 'online';
  discoveryBusy.add(accountId);
  try {
    if (session.bot.entity) {
      const position = session.bot.entity.position;
      emitBotEvent(accountId, 'bot-position', {
        position: { x: position.x, y: position.y, z: position.z },
        dimension: session.bot.game && session.bot.game.dimension ? String(session.bot.game.dimension) : 'unknown'
      });
    }
    const accounts = await readAccounts();
    if (!isCurrentScan()) return;
    const account = accounts.find(item => item.id === accountId);
    if (!account) throw new Error('Saved server profile was not found.');
    const found = scanLoadedTargets(session.bot, account, { maxDistance: 48 });
    if (!found.length) {
      discoveryErrorSignatures.delete(accountId);
      if (generation === discoveryGeneration.get(accountId)) {
        emitBotEvent(accountId, 'discovery-status', { discoveryStatus: 'scanning', detail: 'No supported targets in the currently loaded area' });
      }
      return;
    }

    discoveryErrorSignatures.delete(accountId);
    if (!isCurrentScan()) return;
    const persisted = await targetStore.upsertWithChanges(found, { isCurrent: isCurrentScan });
    if (persisted.cancelled || !isCurrentScan()) return;
    const updated = persisted.targets;
    const newlyFound = persisted.newlyAdded;
    if (newlyFound.length) {
      const activeServer = normalizeServer(account.host + ':' + account.port);
      for (const region of analyzeRegions(updated).filter(item => item.server === activeServer && item.score >= 65)) {
        const key = [region.server, region.dimension, region.id].join('|');
        if (alertedRegions.has(key)) continue;
        alertedRegions.add(key);
        recordEvent({ type: 'region-alert', level: 'warning', accountId, title: 'High-priority region identified', detail: `${region.score}/100 at ${region.x}, ${region.y}, ${region.z} — ${region.reasons.join('; ')}` });
      }
    }
    emitBotEvent(accountId, 'discovery-targets', { targets: found, newCount: newlyFound.length, total: updated.length });
    if (newlyFound.length) recordEvent({
      type: 'target-found', level: 'info', accountId,
      title: `${newlyFound.length} new discovery target(s)`,
      detail: newlyFound.map(target => `${target.type} at ${target.x}, ${target.y}, ${target.z}`).slice(0, 8).join(' · ')
    });
    emitBotEvent(accountId, 'discovery-status', { discoveryStatus: 'scanning', detail: newlyFound.length ? `Found ${newlyFound.length} new target(s)` : `Area checked; ${found.length} known target(s) refreshed` });
  } catch (error) {
    if (isCurrentScan()) {
      const detail = error.message || String(error);
      const signature = detail.slice(0, 300);
      const previous = discoveryErrorSignatures.get(accountId);
      if (!previous || previous.signature !== signature || Date.now() - previous.at > 60000) {
        recordEvent({ type: 'discovery-error', level: 'error', accountId, title: 'Discovery scan failed', detail });
        discoveryErrorSignatures.set(accountId, { signature, at: Date.now() });
      }
      emitBotEvent(accountId, 'discovery-status', { discoveryStatus: 'error', detail });
    }
    if (options.throwOnError) {
      if (isCurrentScan()) stopDiscovery(accountId, 'Discovery scan failed; repeated RTP discovery stopped');
      throw error;
    }
  } finally {
    discoveryBusy.delete(accountId);
  }
}

function stopDiscovery(accountId, detail = 'Discovery stopped') {
  const session = sessions.get(accountId);
  if (session) session.resumeDiscoveryAfterRespawn = false;
  const timer = discoveryTimers.get(accountId);
  if (timer) clearInterval(timer);
  discoveryTimers.delete(accountId);
  discoveryGeneration.set(accountId, (discoveryGeneration.get(accountId) || 0) + 1);
  // An in-flight scan clears its own busy flag in finally; keep it set here to prevent overlap.
  emitBotEvent(accountId, 'discovery-status', { discoveryStatus: 'stopped', detail });
}

async function startDiscovery(accountId, options = {}) {
  sessionLifecycle.assertCanStart();
  if (discoveryTimers.has(accountId)) return { started: true, alreadyRunning: true };
  const session = sessions.get(accountId);
  if (!session || session.status !== 'online') throw new Error('Connect this bot and wait until it is online before starting discovery.');
  const generation = (discoveryGeneration.get(accountId) || 0) + 1;
  discoveryGeneration.set(accountId, generation);
  const timer = setInterval(() => scanAccountTargets(accountId, generation), 8000);
  if (typeof timer.unref === 'function') timer.unref();
  discoveryTimers.set(accountId, timer);
  emitBotEvent(accountId, 'discovery-status', { discoveryStatus: 'scanning', detail: 'Inspecting only blocks in the client-loaded area (48-block radius)' });
  await scanAccountTargets(accountId, generation, options);
  return { started: true, alreadyRunning: false };
}

function stopControls(bot) {
  for (const control of ['forward', 'back', 'left', 'right', 'jump', 'sprint', 'sneak']) {
    try { bot.setControlState(control, false); } catch {}
  }
}

function stopExploration(accountId, detail = 'Exploration stopped') {
  const cancelledStart = explorationStartManager.cancel(accountId);
  const task = explorationTasks.get(accountId);
  if (!task && explorationStartingDiscovery.has(accountId)) {
    stopDiscovery(accountId, 'Exploration startup cancelled; its discovery scan was stopped');
  }
  if (task) {
    recordEvent({ type: 'exploration', level: 'info', accountId, title: 'Automatic exploration stopped', detail });
    clearInterval(task.timer);
    stopControls(task.bot);
    if (task.cellKey) explorationCoordinator.release(task.serverKey, task.dimensionKey, task.cellKey, accountId);
    explorationTasks.delete(accountId);
    if (task.ownsDiscovery) stopDiscovery(accountId, 'Exploration ended; its automatic discovery scan was stopped');
  }
  emitBotEvent(accountId, 'exploration-status', { explorationStatus: 'stopped', detail });
  return Boolean(task || cancelledStart);
}

function getExplorationSnapshot(accountId) {
  const task = explorationTasks.get(accountId);
  const session = sessions.get(accountId);
  if (!task) {
    const position = session && session.bot.entity && session.bot.entity.position;
    return {
      explorationStatus: 'stopped',
      detail: 'Exploration is stopped.',
      position: position ? { x: position.x, y: position.y, z: position.z } : null,
      goal: null,
      visitedCells: 0,
      route: [],
      dimension: session && session.bot.game && session.bot.game.dimension ? String(session.bot.game.dimension) : null
    };
  }
  const position = task.bot.entity && task.bot.entity.position;
  return {
    explorationStatus: 'moving',
    detail: 'Exploration is active.',
    position: position ? { x: position.x, y: position.y, z: position.z } : null,
    goal: task.goal,
    visitedCells: task.visited.size,
    route: task.route ? task.route.slice(task.routeIndex, task.routeIndex + 200) : [],
    dimension: task.bot.game && task.bot.game.dimension ? String(task.bot.game.dimension) : 'unknown'
  };
}

function readLoadedBlock(bot, x, y, z) {
  try {
    const position = new bot.entity.position.constructor(x, y, z);
    return bot.blockAt(position);
  } catch {
    return null;
  }
}

async function startRtpDiscovery(accountId) {
  sessionLifecycle.assertCanStart();
  if (rtpTasks.has(accountId)) throw new Error('RTP discovery is already running for this bot.');
  const initialSession = sessions.get(accountId);
  if (!initialSession || initialSession.status !== 'online' || !initialSession.bot.entity) {
    throw new Error('Connect this bot and wait until it is online before requesting RTP.');
  }
  initialSession.automation?.stopMovement();
  const task = { cancelled: false, loop: null, failure: null };
  rtpTasks.set(accountId, task);
  let command;
  try {
    const accounts = await readAccounts();
    sessionLifecycle.assertCanStart();
    if (task.cancelled) throw new Error('RTP request cancelled.');
    if (sessions.get(accountId) !== initialSession || initialSession.status !== 'online' || !initialSession.bot.entity) {
      throw new Error('Bot session changed before RTP discovery could start.');
    }
    const account = accounts.find(item => item.id === accountId);
    if (!account) throw new Error('Saved server profile was not found.');
    command = validateRtpCommand(account.rtpCommand);
    stopExploration(accountId, 'RTP discovery started; automatic movement paused');
  } catch (error) {
    if (rtpTasks.get(accountId) === task) rtpTasks.delete(accountId);
    throw error;
  }

  const performHop = async () => {
    if (task.cancelled) throw new Error('RTP request cancelled.');
    sessionLifecycle.assertCanStart();
    const session = initialSession;
    if (sessions.get(accountId) !== session || session.status !== 'online' || !session.bot.entity) {
      throw new Error('Bot session changed; repeated RTP discovery stopped.');
    }
    const waitForIdleScan = async () => {
      const deadline = Date.now() + 30000;
      while (discoveryBusy.has(accountId)) {
        if (task.cancelled) throw new Error('RTP request cancelled.');
        if (sessions.get(accountId) !== session || session.status !== 'online') {
          throw new Error('Bot disconnected while waiting for the previous scan.');
        }
        if (Date.now() >= deadline) {
          stopDiscovery(accountId, 'Previous discovery scan timed out; repeated RTP discovery stopped');
          throw new Error('The previous discovery scan did not finish within 30 seconds; repeated RTP discovery stopped.');
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    };
    await waitForIdleScan();
    if (task.cancelled) throw new Error('RTP request cancelled.');
    emitBotEvent(accountId, 'rtp-status', {
      rtpStatus: 'waiting',
      detail: 'Waiting for the previous scan to finish, then sending the configured RTP command.'
    });
    const result = await rtpManager.start(accountId, session.bot, command);
    if (task.cancelled) throw new Error('RTP request cancelled.');
    await waitForLoadedArea(session.bot, { timeoutMs: 12000, isCancelled: () => task.cancelled });
    if (task.cancelled) throw new Error('RTP request cancelled.');
    if (sessions.get(accountId) !== session || session.status !== 'online') {
      throw new Error('Bot disconnected after teleport.');
    }

    if (!discoveryTimers.has(accountId)) {
      await startDiscovery(accountId, { throwOnError: true });
    } else {
      await waitForIdleScan();
      if (task.cancelled) throw new Error('RTP request cancelled.');
      await scanAccountTargets(accountId, undefined, { throwOnError: true });
    }
    if (task.cancelled) throw new Error('RTP request cancelled.');
    return result;
  };

  const loop = createRtpDiscoveryLoop({
    intervalMs: 30000,
    performHop,
    onHop: (result, hopCount) => {
      recordEvent({
        type: 'rtp',
        level: 'success',
        accountId,
        title: hopCount === 1 ? 'RTP teleport confirmed' : 'Next RTP location discovered',
        detail: `Hop ${hopCount}: ${Math.floor(result.position.x)}, ${Math.floor(result.position.y)}, ${Math.floor(result.position.z)} (${result.dimension})`
      });
      emitBotEvent(accountId, 'rtp-status', {
        rtpStatus: 'running',
        detail: `Hop ${hopCount} confirmed at ${Math.floor(result.position.x)}, ${Math.floor(result.position.y)}, ${Math.floor(result.position.z)}. The area was scanned; the next RTP is scheduled in 30 seconds.`
      });
    },
    onError: error => {
      task.failure = error;
      recordEvent({ type: 'rtp', level: 'warning', accountId, title: 'Repeated RTP discovery stopped', detail: error.message || String(error) });
      emitBotEvent(accountId, 'rtp-status', { rtpStatus: 'error', detail: error.message || String(error) });
    },
    onStop: () => {
      if (rtpTasks.get(accountId) === task) rtpTasks.delete(accountId);
      if (task.cancelled) {
        emitBotEvent(accountId, 'rtp-status', { rtpStatus: 'idle', detail: 'Repeated RTP discovery cancelled.' });
      } else if (task.failure) {
        emitBotEvent(accountId, 'rtp-status', { rtpStatus: 'error', detail: task.failure.message || String(task.failure) });
      }
    }
  });
  task.loop = loop;
  const run = loop.start();
  task.run = run;

  try {
    const first = await run.firstHop;
    return { started: true, position: first.position, dimension: first.dimension };
  } catch (error) {
    if (rtpTasks.get(accountId) === task && !loop.isRunning()) rtpTasks.delete(accountId);
    throw error;
  }
}

function cancelRtpDiscovery(accountId) {
  const task = rtpTasks.get(accountId);
  if (!task) return false;
  task.cancelled = true;
  rtpManager.cancelAccount(accountId);
  if (task.loop) task.loop.cancel();
  return true;
}

function startExploration(accountId, options = {}) {
  explorationMovementBlocks.add(accountId);
  return explorationStartManager.start(accountId, async isCancelled => {
    sessionLifecycle.assertCanStart();
    if (isCancelled()) throw new Error('Exploration start was cancelled.');
    if (explorationTasks.has(accountId)) return { started: true, alreadyRunning: true };
    const session = sessions.get(accountId);
    if (!session || session.status !== 'online' || !session.bot.entity) {
      throw new Error('Connect this bot and wait until it is online before starting exploration.');
    }
    const bot = session.bot;
    session.automation?.stopMovement();
    const ensureActive = () => {
      sessionLifecycle.assertCanStart();
      if (isCancelled()) throw new Error('Exploration start was cancelled.');
      if (sessions.get(accountId) !== session || session.status !== 'online' || !bot.entity) {
        throw new Error('Bot disconnected while exploration was starting.');
      }
    };
    let ownsDiscovery = false;
    try {
      const accounts = await readAccounts();
      ensureActive();
      const account = accounts.find(item => item.id === accountId);
      if (!account) throw new Error('Saved server profile was not found.');
      const serverKey = normalizeServer(account.host + ':' + account.port);
      const dimensionKey = bot.game && bot.game.dimension ? String(bot.game.dimension) : 'unknown';
      const persistedVisited = await explorationStore.getVisited(serverKey, dimensionKey);
      ensureActive();
      if (!discoveryTimers.has(accountId)) {
        explorationStartingDiscovery.add(accountId);
        try {
          await startDiscovery(accountId);
          ownsDiscovery = true;
        } finally {
          explorationStartingDiscovery.delete(accountId);
        }
        ensureActive();
      }
      const currentDimension = bot.game && bot.game.dimension ? String(bot.game.dimension) : 'unknown';
      if (currentDimension !== dimensionKey) throw new Error('Dimension changed while exploration was starting.');
      const origin = { x: bot.entity.position.x, y: standY(bot.entity.position.y), z: bot.entity.position.z };
      const task = {
    bot, origin, route: null, routeIndex: 1, goal: null, cellKey: null, ownsDiscovery,
    serverKey, dimensionKey,
    visited: persistedVisited, ring: 0, lastDistance: Infinity, lastProgressAt: Date.now(),
    stuckAttempts: 0, maxDistance: Math.max(32, Math.min(Number(options.maxDistance) || 128, 256)),
    radius: Math.max(6, Math.min(Number(options.radius) || 8, 16)), timer: null
  };

  function planNext() {
    if (task.cellKey) explorationCoordinator.release(serverKey, dimensionKey, task.cellKey, accountId);
    task.cellKey = null;
    const current = bot.entity && bot.entity.position;
    if (!current) return false;
    const travelled = Math.hypot(current.x - origin.x, current.z - origin.z);
    if (travelled >= task.maxDistance) {
      stopExploration(accountId, 'Exploration boundary reached; stopped safely');
      return false;
    }
    const blockedCells = new Set([
      ...task.visited,
      ...explorationCoordinator.getCompleted(serverKey, dimensionKey),
      ...explorationCoordinator.getReserved(serverKey, dimensionKey, accountId)
    ]);
    const route = chooseExplorationRoute(current, (x, y, z) => readLoadedBlock(bot, x, y, z), {
      radius: task.radius, visited: blockedCells, maxNodes: 1800,
      boundaryOrigin: origin, maxDistance: Math.max(1, task.maxDistance - 1.5)
    });
    if (!route) {
      stopExploration(accountId, 'No safe route found in the currently loaded area; exploration paused');
      return false;
    }
    if (!explorationCoordinator.reserve(serverKey, dimensionKey, route.cellKey, accountId)) return false;
    task.route = route.path;
    task.routeIndex = 1;
    task.goal = route.goal;
    task.cellKey = route.cellKey;
    task.lastDistance = Infinity;
    task.lastProgressAt = Date.now();
    task.stuckAttempts = 0;
    emitBotEvent(accountId, 'exploration-status', {
      explorationStatus: 'moving',
      detail: 'Following a safe route through already loaded terrain',
      goal: route.goal
    });
    return true;
  }

  function tick() {
    if (explorationTasks.get(accountId) !== task) return;
    if (!bot.entity || session.status !== 'online') {
      stopExploration(accountId, 'Bot is no longer online');
      return;
    }
    const current = bot.entity.position;
    if (bot.entity.onGround && !isSafeStand((x, y, z) => readLoadedBlock(bot, x, y, z), Math.floor(current.x), standY(current.y), Math.floor(current.z))) {
      stopExploration(accountId, 'Current position is no longer safe; movement stopped');
      return;
    }
    if ((bot.game && bot.game.dimension ? String(bot.game.dimension) : 'unknown') !== dimensionKey) {
      stopExploration(accountId, 'Dimension changed; exploration stopped safely');
      return;
    }
    if (task.cellKey && !explorationCoordinator.reserve(serverKey, dimensionKey, task.cellKey, accountId)) {
      stopControls(bot);
      task.route = null;
      if (!planNext()) return;
      return;
    }
    if (Math.hypot(current.x - origin.x, current.z - origin.z) >= task.maxDistance - 0.75) {
      stopExploration(accountId, 'Exploration boundary reached; stopped safely');
      return;
    }
    if (!task.route || task.routeIndex >= task.route.length) {
      if (task.cellKey) {
        task.visited.add(task.cellKey);
        explorationCoordinator.markCompleted(serverKey, dimensionKey, task.cellKey);
        explorationCoordinator.release(serverKey, dimensionKey, task.cellKey, accountId);
        explorationStore.markVisited(serverKey, dimensionKey, task.cellKey).catch(error => emitBotEvent(accountId, 'exploration-status', { explorationStatus: 'moving', detail: 'Progress save warning: ' + (error.message || String(error)) }));
        task.cellKey = null;
      }
      if (!planNext()) return;
    }

    const next = task.route[task.routeIndex];
    const currentStand = { x: Math.floor(current.x), y: standY(current.y), z: Math.floor(current.z) };
    if (!isSafeTransition((x, y, z) => readLoadedBlock(bot, x, y, z), currentStand, next)) {
      stopControls(bot);
      task.route = null;
      task.goal = null;
      if (!planNext()) return;
      return;
    }
    const dx = next.x + 0.5 - current.x;
    const dz = next.z + 0.5 - current.z;
    const dy = Math.abs(next.y - current.y);
    const distance = Math.hypot(dx, dz);
    if (distance < 0.42 && dy < 0.8) {
      task.routeIndex += 1;
      task.lastDistance = Infinity;
      task.lastProgressAt = Date.now();
      stopControls(bot);
      return;
    }

    if (distance < task.lastDistance - 0.12) {
      task.lastDistance = distance;
      task.lastProgressAt = Date.now();
    } else if (Date.now() - task.lastProgressAt > 8000) {
      stopControls(bot);
      task.stuckAttempts += 1;
      if (task.stuckAttempts >= 2) {
        if (task.cellKey) task.visited.add(task.cellKey);
        task.route = null;
        task.goal = null;
        task.stuckAttempts = 0;
        if (!planNext()) return;
      } else {
        const replanned = findPath(current, task.goal, (x, y, z) => readLoadedBlock(bot, x, y, z), {
          maxNodes: 1800, boundaryOrigin: origin, maxDistance: Math.max(1, task.maxDistance - 1.5)
        });
        if (replanned && replanned.length > 1) {
          task.route = replanned;
          task.routeIndex = 1;
          task.lastProgressAt = Date.now();
          task.lastDistance = Infinity;
        } else {
          task.route = null;
          if (!planNext()) return;
        }
      }
      emitBotEvent(accountId, 'exploration-status', { explorationStatus: 'moving', detail: 'Route recalculated after stalled movement' });
      return;
    }

    try {
      const target = new bot.entity.position.constructor(next.x + 0.5, next.y, next.z + 0.5);
      bot.lookAt(target, true).catch(() => {});
      bot.setControlState('forward', true);
      bot.setControlState('back', false);
      bot.setControlState('left', false);
      bot.setControlState('right', false);
      bot.setControlState('jump', next.y > standY(current.y));
      bot.setControlState('sprint', false);
    } catch (error) {
      stopExploration(accountId, 'Movement control failed: ' + (error.message || String(error)));
    }
    emitBotEvent(accountId, 'exploration-position', {
      position: { x: current.x, y: current.y, z: current.z },
      goal: task.goal,
      visitedCells: task.visited.size,
      dimension: dimensionKey,
      route: task.route.slice(task.routeIndex, task.routeIndex + 200)
    });
  }

  explorationTasks.set(accountId, task);
  task.timer = setInterval(tick, 150);
  if (typeof task.timer.unref === 'function') task.timer.unref();
  emitBotEvent(accountId, 'exploration-status', {
    explorationStatus: 'moving',
    detail: 'Planning a bounded route; only loaded blocks are considered',
    origin,
    maxDistance: task.maxDistance
  });
  tick();
          return { started: explorationTasks.has(accountId), alreadyRunning: false };
    } catch (error) {
      if (ownsDiscovery && !explorationTasks.has(accountId)) {
        stopDiscovery(accountId, 'Exploration startup failed or was cancelled');
      }
      throw error;
    }
  }).finally(() => explorationMovementBlocks.delete(accountId));
}

// --- Microsoft token protection -------------------------------------------
// Tokens are stored through safeStorage (Windows DPAPI) via a prismarine-auth cache
// factory. States: 'encrypted', 'memory-only' (OS encryption unavailable; nothing is
// written), 'plaintext-fallback' (installed auth library lacks cache-factory support)
// or 'disabled' (MCF_DISABLE_TOKEN_ENCRYPTION=1 escape hatch).
const tokenVault = createTokenVault({ safeStorage, logger: message => console.warn('[token-vault] ' + message) });
let tokenProtection = 'unknown';
let cacheFactorySupported = null;
let tokenWarningRecorded = false;

function warnTokenProtection(detail) {
  if (tokenWarningRecorded) return;
  tokenWarningRecorded = true;
  recordEvent({ type: 'app-error', level: 'warning', title: 'Microsoft tokens are not stored encrypted', detail });
}

async function prepareAuthCache(directory) {
  if (process.env.MCF_DISABLE_TOKEN_ENCRYPTION === '1') {
    tokenProtection = 'disabled';
    warnTokenProtection('Token encryption was disabled by MCF_DISABLE_TOKEN_ENCRYPTION.');
    return directory;
  }
  if (!tokenVault.isAvailable()) {
    tokenProtection = 'memory-only';
    warnTokenProtection('Windows secure storage is unavailable, so tokens are kept in memory only and you must sign in again after restarting.');
    return tokenVault.createCacheFactory(directory);
  }
  if (cacheFactorySupported === null) cacheFactorySupported = probeCacheFactorySupport();
  if (!cacheFactorySupported) {
    tokenProtection = 'plaintext-fallback';
    warnTokenProtection('The installed Minecraft authentication library does not support an encrypted cache; tokens use the legacy plaintext cache.');
    return directory;
  }
  await tokenVault.migrateLegacyCache(directory);
  tokenProtection = 'encrypted';
  return tokenVault.createCacheFactory(directory);
}

function authCacheDir(accountId) {
  return resolveAuthCacheDirectory(app.getPath('userData'), accountId);
}

async function readAccounts() {
  return accountStore.read();
}

async function writeAccounts(accounts) {
  return accountStore.write(accounts);
}

async function sendDiscordNotification(event) {
  if (!event.accountId || !safeStorage.isEncryptionAvailable()) return;
  try {
    const accounts = await readAccounts();
    const account = accounts.find(item => item.id === event.accountId);
    if (!account || !account.discordWebhookEncrypted) return;
    const webhook = safeStorage.decryptString(Buffer.from(account.discordWebhookEncrypted, 'base64'));
    await sendDiscordWebhook(webhook, event);
  } catch (error) {
    try {
      const failure = await eventStore.append({ type: 'app-error', level: 'warning', accountId: event.accountId, title: 'Discord notification delivery failed', detail: error.message || String(error) });
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:event', failure);
    } catch {}
  }
}

const desktopNotify = createDesktopNotifier({
  NotificationClass: Notification,
  onClick: () => { if (mainWindow && !mainWindow.isDestroyed()) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); } }
});

function recordEvent(event) {
  eventStore.append(event).then(saved => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:event', saved);
    sendDiscordNotification(saved).catch(() => {});
    desktopNotify(saved);
  }).catch(() => {});
}

function emitBotEvent(accountId, type, data = {}) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('bot:event', { accountId, type, ...data, at: new Date().toISOString() });
  }
}

function setAccountStatus(accountId, status, detail = '', phase) {
  const previous = accountStatuses.get(accountId);
  accountStatuses.set(accountId, status);
  const nextPhase = phase || (status === 'connecting' ? 'connecting' : status === 'online' ? 'ready' : null);
  if (nextPhase) accountPhases.set(accountId, nextPhase); else accountPhases.delete(accountId);
  if (status !== previous && ['online', 'offline', 'recovering', 'error'].includes(status)) {
    recordEvent({ type: 'bot-status', level: status === 'online' ? 'success' : status === 'error' ? 'error' : status === 'recovering' ? 'warning' : 'info', accountId, title: status === 'online' ? 'Bot connected' : status === 'offline' ? 'Bot disconnected' : status === 'recovering' ? 'Bot recovering after death' : 'Bot connection error', detail });
  }
  emitBotEvent(accountId, 'status', { status, detail, phase: nextPhase });
}

function redactSensitiveChatMessage(message) {
  const value = String(message).slice(0, 2000);
  if (/^\/(?:login|l|log)\s+/i.test(value)) return '/login ********';
  if (/^\/(?:register|reg)\s+/i.test(value)) return '/register ******** ********';
  return value;
}

function pushChat(accountId, direction, message) {
  const entry = { direction, message: redactSensitiveChatMessage(message), at: new Date().toISOString() };
  const history = chatHistory.get(accountId) || [];
  history.push(entry);
  if (history.length > MAX_CHAT_MESSAGES) history.splice(0, history.length - MAX_CHAT_MESSAGES);
  chatHistory.set(accountId, history);
  emitBotEvent(accountId, 'chat', entry);
}

function clearOfflineNotification(accountId) {
  const timer = offlineNotificationTimers.get(accountId);
  if (timer) clearTimeout(timer);
  offlineNotificationTimers.delete(accountId);
}

async function scheduleOfflineNotification(accountId) {
  clearOfflineNotification(accountId);
  let enabled = false;
  try { enabled = (await profileSettingsStore.get(accountId)).notifications.offlineAfter60Seconds; } catch {}
  if (!enabled || sessions.has(accountId)) return;
  const timer = setTimeout(() => {
    offlineNotificationTimers.delete(accountId);
    if (sessions.has(accountId)) return;
    const status = accountStatuses.get(accountId);
    if (status === 'offline' || status === 'connecting' || status === 'error') {
      recordEvent({ type: 'automation', level: 'warning', accountId, title: 'Character offline for 60 seconds', detail: 'This character has not reconnected within 60 seconds.' });
    }
  }, 60000);
  if (typeof timer.unref === 'function') timer.unref();
  offlineNotificationTimers.set(accountId, timer);
}

function clearReconnect(accountId, resetAttempts = false) {
  const timer = reconnectTimers.get(accountId);
  if (timer) clearTimeout(timer);
  reconnectTimers.delete(accountId);
  if (resetAttempts) reconnectAttempts.delete(accountId);
}

async function scheduleReconnect(accountId) {
  if (!sessionLifecycle.canStart() || reconnectTimers.has(accountId) || sessions.has(accountId)) return;
  let connection;
  try { connection = (await profileSettingsStore.get(accountId)).connection; }
  catch { connection = { autoReconnect: true, reconnectDelaySeconds: 5, maxReconnectAttempts: MAX_RECONNECT_ATTEMPTS }; }
  if (connection.autoReconnect === false) {
    reconnectAttempts.delete(accountId);
    setAccountStatus(accountId, 'offline', 'Disconnected; automatic reconnect is disabled for this character.');
    return;
  }
  const maxAttempts = Math.max(0, Math.min(20, Number(connection.maxReconnectAttempts ?? MAX_RECONNECT_ATTEMPTS)));
  const attempts = reconnectAttempts.get(accountId) || 0;
  if (attempts >= maxAttempts) {
    setAccountStatus(accountId, 'error', 'Reconnect limit reached. Start the bot manually to try again.');
    reconnectAttempts.delete(accountId);
    return;
  }
  const nextAttempt = attempts + 1;
  const baseDelay = Math.max(1, Math.min(300, Number(connection.reconnectDelaySeconds) || 5)) * 1000;
  const delay = Math.min(baseDelay * (2 ** (nextAttempt - 1)), RECONNECT_MAX_DELAY_MS);
  reconnectAttempts.set(accountId, nextAttempt);
  setAccountStatus(accountId, 'connecting', `Connection lost. Retry ${nextAttempt}/${maxAttempts} in ${Math.ceil(delay / 1000)}s`);
  const timer = setTimeout(() => {
    reconnectTimers.delete(accountId);
    startBot(accountId).catch(error => setAccountStatus(accountId, 'error', error.message || String(error)));
  }, delay);
  reconnectTimers.set(accountId, timer);
}

function startBot(accountId) {
  if (accountRemovalManager.isRemoving(accountId)) {
    return Promise.reject(new Error('This profile is being removed.'));
  }
  return sessionStartManager.start(accountId, isCancelled => startBotInternal(accountId, isCancelled));
}

async function startBotInternal(accountId, isCancelled) {
  sessionLifecycle.assertCanStart();
  clearReconnect(accountId);
  clearOfflineNotification(accountId);
  const accounts = await readAccounts();
  sessionLifecycle.assertCanStart();
  if (isCancelled()) throw new Error('Bot startup was cancelled.');
  const account = accounts.find(item => item.id === accountId);
  if (!account) throw new Error('Saved account profile was not found.');
  if (sessions.has(accountId)) return { started: true, alreadyRunning: true };

  const offlineAccount = accountAuthType(account) === 'offline';
  // Offline accounts have no tokens, so they never touch the auth cache directory.
  const authDirectory = offlineAccount ? null : authCacheDir(accountId);
  if (authDirectory) await fs.mkdir(authDirectory, { recursive: true });
  sessionLifecycle.assertCanStart();
  if (isCancelled()) throw new Error('Bot startup was cancelled.');
  if (sessions.has(accountId)) return { started: true, alreadyRunning: true };
  if (!hasBotCapacity(sessions.size)) {
    const detail = `Maximum of ${MAX_ACTIVE_BOTS} active bot sessions reached. Stop a bot before starting another.`;
    setAccountStatus(accountId, 'error', detail);
    throw new Error(detail);
  }
  const profilesFolder = offlineAccount ? null : await prepareAuthCache(authDirectory);
  sessionLifecycle.assertCanStart();
  if (isCancelled()) throw new Error('Bot startup was cancelled.');
  if (sessions.has(accountId)) return { started: true, alreadyRunning: true };
  setAccountStatus(accountId, 'connecting', offlineAccount ? 'Connecting with offline player name ' + account.username : 'Starting Microsoft device-code authentication');

  const characterSettings = await profileSettingsStore.get(accountId);
  let bot;
  try {
    bot = mineflayer.createBot(buildBotOptions(account, {
      profilesFolder,
      onMsaCode: data => {
        const activeSession = sessions.get(accountId);
        if (activeSession?.bot !== bot || !canHandleSessionEvent(sessions, accountId, activeSession)) return;
        emitBotEvent(accountId, 'auth-code', {
          userCode: data.user_code,
          verificationUri: data.verification_uri,
          expiresIn: data.expires_in
        });
      }
    }));
  } catch (error) {
    setAccountStatus(accountId, 'error', error.message || String(error));
    throw error;
  }

  const automation = createAutomationRuntime({
    bot,
    settings: characterSettings,
    getPassword: () => profileSecretStore.get(accountId),
    notify: (type, detail, level = 'info') => recordEvent({ type: 'automation', level, accountId, title: type, detail }),
    isMovementSafe: () => !explorationTasks.has(accountId) && !explorationMovementBlocks.has(accountId) && !rtpTasks.has(accountId),
    onNearbyPlayer: username => {
      if (characterSettings.notifications?.stopWhenPlayerNearby) {
        stopExploration(accountId, 'Nearby player detected: ' + username);
      }
    },
    onAuthCommand: command => {
      // Never forward the command or its password to logs, events, or renderer history.
      try { bot.chat(command); pushChat(accountId, 'outgoing', command); } catch { /* session may be closing */ }
    }
  });
  const session = { bot, automation, status: 'connecting', loggedIn: false, stopRequested: false, kicked: false, connectionFailed: false, dead: false, resumeDiscoveryAfterRespawn: false };
  sessions.set(accountId, session);
  const isCurrentSession = () => sessions.get(accountId) === session;
  const canHandleEvent = options => canHandleSessionEvent(sessions, accountId, session, options);
  bot.on('login', () => {
    if (!canHandleEvent()) return;
    session.status = 'connecting';
    session.loggedIn = true;
    const phase = accountPhases.get(accountId) === 'login-required' ? 'login-required' : 'joined';
    setAccountStatus(accountId, 'connecting', phase === 'login-required'
      ? 'The server is asking you to log in or register. Type the required command in Chat.'
      : 'Connected to the server; waiting to enter the game. If the server asks for /login or /register, type it in Chat.', phase);
  });
  bot.on('spawn', () => {
    if (!canHandleEvent()) return;
    clearReconnect(accountId, true);
    clearOfflineNotification(accountId);
    session.status = 'online';
    setAccountStatus(accountId, 'online', 'Connected and spawned');
    automation.start();
    const position = bot.entity && bot.entity.position;
    if (position) emitBotEvent(accountId, 'bot-position', {
      position: { x: position.x, y: position.y, z: position.z },
      dimension: bot.game && bot.game.dimension ? String(bot.game.dimension) : 'unknown'
    });
  });
  bot.on('death', () => {
    if (!canHandleEvent() || session.dead) return;
    session.dead = true;
    automation.pause();
    const resumeDiscovery = discoveryTimers.has(accountId);
    cancelRtpDiscovery(accountId);
    stopExploration(accountId, 'Bot died; movement stopped until respawn');
    stopDiscovery(accountId, 'Bot died; discovery paused until respawn');
    session.resumeDiscoveryAfterRespawn = resumeDiscovery;
    session.status = 'recovering';
    setAccountStatus(accountId, 'recovering', 'Bot died. Waiting for the server to respawn this client.');
  });
  bot.on('respawn', () => {
    if (!canHandleEvent({ allowDead: true }) || !session.dead) return;
    session.dead = false;
    automation.start();
    session.status = 'online';
    setAccountStatus(accountId, 'online', 'Bot respawned successfully.');
    if (session.resumeDiscoveryAfterRespawn) {
      session.resumeDiscoveryAfterRespawn = false;
      const timer = setTimeout(() => {
        if (sessions.get(accountId) === session && session.status === 'online' && sessionLifecycle.canStart()) {
          startDiscovery(accountId).catch(error => emitBotEvent(accountId, 'discovery-status', { discoveryStatus: 'error', detail: error.message || String(error) }));
        }
      }, 1500);
      if (typeof timer.unref === 'function') timer.unref();
    }
  });
  bot.on('message', message => {
    if (!canHandleEvent()) return;
    const text = message.toString();
    pushChat(accountId, 'incoming', text);
    automation.handleMessage(text).catch(() => {});
    if (session.status === 'connecting' && looksLikeAuthPrompt(text)) {
      // Mineflayer can deliver the server's first play-state auth prompt before its
      // public "login" event is observed by the UI. Receiving a server chat packet
      // proves that the play connection is active, so unlock only this bot's chat.
      session.loggedIn = true;
      setAccountStatus(accountId, 'connecting', 'The server is asking you to log in or register. Type /login <password> or /register <password> <password> in Chat.', 'login-required');
    }
  });
  bot.on('kicked', reason => {
    if (!isCurrentSession()) return;
    session.kicked = true;
    automation.dispose();
    session.connectionFailed = true;
    session.status = 'error';
    cancelRtpDiscovery(accountId);
    stopDiscovery(accountId, 'Server kicked this bot; discovery stopped');
    stopExploration(accountId, 'Server kicked this bot; movement stopped');
    setAccountStatus(accountId, 'error', explainConnectionFailure(account, typeof reason === 'string' ? reason : JSON.stringify(reason)));
  });
  bot.on('error', error => {
    if (!isCurrentSession()) return;
    automation.dispose();
    session.connectionFailed = true;
    session.status = 'error';
    cancelRtpDiscovery(accountId);
    stopDiscovery(accountId, 'Bot connection error; discovery stopped');
    stopExploration(accountId, 'Bot connection error; movement stopped');
    setAccountStatus(accountId, 'error', explainConnectionFailure(account, error.message || String(error)));
  });
  bot.on('end', () => {
    if (!isCurrentSession()) return;
    cancelRtpDiscovery(accountId);
    session.automation.dispose();
    stopDiscovery(accountId, 'Bot disconnected; discovery paused');
    stopExploration(accountId, 'Bot disconnected; exploration paused');
    sessions.delete(accountId);
    if (session.stopRequested) {
      clearOfflineNotification(accountId);
      setAccountStatus(accountId, 'offline', 'Stopped by user');
      return;
    }
    if (session.kicked) {
      clearOfflineNotification(accountId);
      setAccountStatus(accountId, 'error', 'The server disconnected this bot. Automatic reconnect is paused.');
      reconnectAttempts.delete(accountId);
      return;
    }
    scheduleReconnect(accountId);
    scheduleOfflineNotification(accountId).catch(() => {});
  });
  return { started: true, alreadyRunning: false };
}

async function stopBot(accountId) {
  sessionStartManager.cancel(accountId);
  cancelRtpDiscovery(accountId);
  stopExploration(accountId, 'Stopped by user');
  stopDiscovery(accountId, 'Stopped by user');
  clearReconnect(accountId, true);
  clearOfflineNotification(accountId);
  const session = sessions.get(accountId);
  if (!session) {
    setAccountStatus(accountId, 'offline', 'Not connected');
    return true;
  }
  session.stopRequested = true;
  session.automation?.dispose();
  sessions.delete(accountId);
  await waitForBotEnd(session.bot, 1500, 'Stopped from MC Auto Base Finder');
  if (canPublishStoppedStatus(accountId, sessions, sessionStartManager)) {
    setAccountStatus(accountId, 'offline', 'Stopped by user');
  }
  return true;
}

const ACCOUNT_ID_IPC_CHANNELS = new Set([
  'accounts:set-rtp-command', 'accounts:set-discord-webhook', 'accounts:remove', 'accounts:settings:get', 'accounts:settings:set', 'accounts:secret:set', 'accounts:secret:status', 'accounts:duplicate', 'accounts:update',
  'exploration:start', 'exploration:state', 'exploration:stop',
  'rtp:start-discovery', 'rtp:cancel', 'rtp:state',
  'discovery:start', 'discovery:stop',
  'bot:start', 'bot:stop', 'bot:send', 'bot:history'
]);

function handleIpc(channel, listener) {
  ipcMain.handle(channel, (event, ...args) => {
    const packagedRendererUrl = pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href;
    if (!isTrustedIpcSender(event, mainWindow && mainWindow.webContents, packagedRendererUrl, isDev)) {
      throw new Error('Unauthorized IPC request.');
    }
    if (ACCOUNT_ID_IPC_CHANNELS.has(channel) && !isValidAccountId(args[0])) {
      throw new Error('Invalid account identifier.');
    }
    return listener(event, ...args);
  });
}

function registerIpc() {
  handleIpc('accounts:list', async () => {
    const accounts = await readAccounts();
    return accounts.map(account => toPublicAccount(account, accountStatuses.get(account.id) || 'offline', accountPhases.get(account.id)));
  });
  handleIpc('accounts:add', async (_event, input) => {
    const fields = parseNewAccountInput(input);
    const account = { id: crypto.randomUUID(), ...fields, rtpCommand: '', status: 'offline', createdAt: new Date().toISOString() };
    await accountStore.update(accounts => {
      if (hasDuplicateOfflineAccount(accounts, account)) throw new Error('An offline account named ' + account.username + ' already exists for this server.');
      return [...accounts, account];
    });
    return toPublicAccount(account, 'offline');
  });
  handleIpc('accounts:settings:get', async (_event, id) => {
    const accounts = await readAccounts();
    if (!accounts.some(account => account.id === id)) throw new Error('Saved character was not found.');
    return profileSettingsStore.get(id);
  });
  handleIpc('accounts:settings:set', async (_event, id, settings) => {
    const accounts = await readAccounts();
    if (!accounts.some(account => account.id === id)) throw new Error('Saved character was not found.');
    return profileSettingsStore.set(id, settings);
  });
  handleIpc('accounts:secret:set', async (_event, id, password) => {
    const accounts = await readAccounts();
    if (!accounts.some(account => account.id === id)) throw new Error('Saved character was not found.');
    return profileSecretStore.set(id, password);
  });
  handleIpc('accounts:secret:status', async (_event, id) => {
    const accounts = await readAccounts();
    if (!accounts.some(account => account.id === id)) throw new Error('Saved character was not found.');
    return { configured: await profileSecretStore.has(id), encryptionAvailable: profileSecretStore.isAvailable() };
  });
  handleIpc('accounts:duplicate', async (_event, id) => {
    const source = (await readAccounts()).find(account => account.id === id);
    if (!source) throw new Error('Saved character was not found.');
    const copy = { ...source, id: crypto.randomUUID(), name: (source.name + ' copy').slice(0, 40), status: 'offline', createdAt: new Date().toISOString() };
    if (copy.authType === 'offline') {
      const base = String(copy.username || 'Bot').slice(0, 13);
      let suffix = 2;
      const accounts = await readAccounts();
      while (accounts.some(item => item.authType === 'offline' && item.host.toLowerCase() === copy.host.toLowerCase() && item.port === copy.port && item.username.toLowerCase() === (base + '_' + suffix).toLowerCase())) suffix += 1;
      copy.username = (base + '_' + suffix).slice(0, 16);
      copy.name = copy.username;
    }
    await accountStore.update(accounts => [...accounts, copy]);
    await profileSettingsStore.copy(id, copy.id);
    await profileSecretStore.copy(id, copy.id);
    return toPublicAccount(copy, 'offline');
  });
  handleIpc('accounts:update', async (_event, id, input) => {
    if (sessions.has(id) || reconnectTimers.has(id)) throw new Error('Stop this character before editing its connection details.');
    const fields = parseNewAccountInput(input);
    const updated = await accountStore.update(accounts => {
      const current = accounts.find(account => account.id === id);
      if (!current) throw new Error('Saved character was not found.');
      const candidate = { ...current, ...fields };
      if (hasDuplicateOfflineAccount(accounts.filter(account => account.id !== id), candidate)) throw new Error('Another offline character already uses this name on this server.');
      return accounts.map(account => account.id === id ? candidate : account);
    });
    return toPublicAccount(updated.find(account => account.id === id), 'offline');
  });
  handleIpc('accounts:set-rtp-command', async (_event, id, rawCommand) => {
    const accountId = String(id || '');
    const command = String(rawCommand || '').trim();
    if (command) validateRtpCommand(command);
    if (rtpTasks.has(accountId)) cancelRtpDiscovery(accountId);
    const updated = await accountStore.update(accounts => {
      let found = false;
      const next = accounts.map(account => {
        if (account.id !== accountId) return account;
        found = true;
        return { ...account, rtpCommand: command };
      });
      if (!found) throw new Error('Saved server profile was not found.');
      return next;
    });
    const saved = updated.find(account => account.id === accountId);
    return toPublicAccount(saved, accountStatuses.get(accountId) || 'offline', accountPhases.get(accountId));
  });
  handleIpc('accounts:set-discord-webhook', async (_event, id, rawWebhook) => {
    const accountId = String(id || '');
    const value = String(rawWebhook || '').trim();
    let encrypted = '';
    if (value) {
      const webhook = validateDiscordWebhookUrl(value);
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable; the webhook was not saved.');
      encrypted = safeStorage.encryptString(webhook).toString('base64');
    }
    const updated = await accountStore.update(accounts => {
      let found = false;
      const next = accounts.map(account => {
        if (account.id !== accountId) return account;
        found = true;
        return { ...account, discordWebhookEncrypted: encrypted };
      });
      if (!found) throw new Error('Saved server profile was not found.');
      return next;
    });
    return { accountId, configured: Boolean(updated.find(account => account.id === accountId)?.discordWebhookEncrypted) };
  });
  handleIpc('accounts:remove', async (_event, id) => {
    const accountId = String(id || '');
    return accountRemovalManager.run(accountId, async () => {
      const existing = await readAccounts();
      if (!existing.some(account => account.id === accountId)) throw new Error('Saved server profile was not found.');
      await stopBot(accountId);
      await accountStore.update(accounts => accounts.filter(account => account.id !== accountId));
      accountStatuses.delete(accountId);
      accountPhases.delete(accountId);
      chatHistory.delete(accountId);
      await Promise.all([profileSettingsStore.remove(accountId), profileSecretStore.remove(accountId)]);
      await fs.rm(authCacheDir(accountId), { recursive: true, force: true });
      return true;
    });
  });
  handleIpc('targets:list', async () => readTargets());
  handleIpc('targets:search', async (_event, filters) => targetStore.search(filters));
  handleIpc('regions:list', async () => analyzeRegions(await readTargets()));
  handleIpc('events:list', (_event, filters) => eventStore.list(filters));
  handleIpc('exploration:start', (_event, id, options) => startExploration(id, options));
  handleIpc('exploration:state', (_event, id) => getExplorationSnapshot(id));
  handleIpc('exploration:stop', (_event, id) => { stopExploration(id, 'Stopped by user'); return true; });
  handleIpc('rtp:start-discovery', (_event, id) => startRtpDiscovery(id));
  handleIpc('rtp:cancel', (_event, id) => cancelRtpDiscovery(id));
  handleIpc('rtp:state', (_event, id) => {
    const task = rtpTasks.get(String(id || ''));
    return task ? { active: true, status: task.loop ? 'running' : 'waiting' } : { active: false, status: 'idle' };
  });
  handleIpc('discovery:start', (_event, id) => startDiscovery(id));
  handleIpc('discovery:stop', (_event, id) => { cancelRtpDiscovery(id); stopDiscovery(id, 'Stopped by user'); return true; });
  handleIpc('bot:start', (_event, id) => startBot(id));
  handleIpc('bot:stop', (_event, id) => stopBot(id));
  handleIpc('bot:send', (_event, id, rawMessage) => {
    const message = String(rawMessage || '').trim();
    if (!message || message.length > 256 || /[\r\n]/.test(message)) throw new Error('Chat message must be 1–256 characters on one line.');
    const session = sessions.get(id);
    if (!session || !['online', 'connecting', 'recovering'].includes(session.status)) throw new Error('This bot is not connected.');
    if (!canChatInPhase(session.status, accountPhases.get(id))) throw new Error('The server has not accepted this connection yet. Try again in a moment.');
    // Login/auth plugins (/login, /register) are answered before the world spawn, so chat
    // is allowed as soon as the server accepted the connection, not only once spawned.
    if (!session.loggedIn) throw new Error('The server has not accepted this connection yet. Try again in a moment.');
    session.bot.chat(message);
    pushChat(id, 'outgoing', message);
    return true;
  });
  handleIpc('bot:history', (_event, id) => chatHistory.get(id) || []);
  handleIpc('auth:open-microsoft', () => shell.openExternal('https://www.microsoft.com/link'));
  handleIpc('clipboard:write', (_event, value) => {
    const text = String(value || '').slice(0, 64);
    clipboard.writeText(text);
    return true;
  });
  handleIpc('app:info', () => ({ version: app.getVersion(), platform: process.platform, packaged: app.isPackaged, tokenProtection: tokenProtection !== 'unknown' ? tokenProtection : (process.env.MCF_DISABLE_TOKEN_ENCRYPTION === '1' ? 'disabled' : tokenVault.isAvailable() ? 'encrypted' : 'memory-only') }));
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
  const packagedRendererUrl = pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href;
  const guardNavigation = (event, navigationUrl) => {
    if (!isTrustedNavigationUrl(navigationUrl, packagedRendererUrl, isDev)) event.preventDefault();
  };
  mainWindow.webContents.on('will-navigate', guardNavigation);
  mainWindow.webContents.on('will-redirect', guardNavigation);
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

app.whenReady().then(() => {
  readTargets().then(targets => {
    for (const region of analyzeRegions(targets).filter(item => item.score >= 65)) {
      alertedRegions.add([region.server, region.dimension, region.id].join('|'));
    }
  }).catch(() => {});
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

async function waitForDiscoveryScans(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (discoveryBusy.size > 0 && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  return discoveryBusy.size === 0;
}

app.on('before-quit', event => {
  if (shutdownExitAllowed) return;
  event.preventDefault();
  if (!sessionLifecycle.beginShutdown()) return;
  explorationStartManager.cancelAll();
  for (const accountId of rtpTasks.keys()) cancelRtpDiscovery(accountId);
  rtpManager.cancelAll();
  for (const accountId of reconnectTimers.keys()) clearReconnect(accountId, true);
  for (const accountId of discoveryTimers.keys()) stopDiscovery(accountId, 'Application closing');
  for (const accountId of explorationTasks.keys()) stopExploration(accountId, 'Application closing');
  const closingAccounts = Array.from(sessions.keys());
  Promise.resolve(sessions.size ? shutdownSessions(sessions, 1500) : [])
    .catch(() => [])
    .then(() => {
      for (const accountId of closingAccounts) setAccountStatus(accountId, 'offline', 'Application closing');
    })
    .then(async () => {
      const scansFinished = await waitForDiscoveryScans(30000);
      if (!scansFinished) recordEvent({ type: 'app-error', level: 'warning', title: 'Discovery shutdown timeout', detail: 'Some in-flight scans did not finish before the shutdown timeout.' });
      await Promise.all([accountStore.flush(), eventStore.flush(), targetStore.flush(), explorationStore.flush()]);
    })
    .catch(() => {})
    .finally(() => {
      shutdownExitAllowed = true;
      app.quit();
    });
});
