import { describe, expect, it, vi } from 'vitest';
import { createAutomationRuntime, renderSecretCommand } from './automation-runtime.cjs';

function fakeBot() {
  return {
    entity: {}, food: 20,
    inventory: { items: () => [] },
    chat: vi.fn(), swingArm: vi.fn(), equip: vi.fn(), consume: vi.fn(),
    setControlState: vi.fn(), on: vi.fn()
  };
}

describe('per-character bot automation runtime', () => {
  it('renders only bounded slash commands and substitutes the secret', () => {
    expect(renderSecretCommand('/login {password}', 's3cret')).toBe('/login s3cret');
    expect(renderSecretCommand('login {password}', 's3cret')).toBe('');
    expect(renderSecretCommand('/login {password}', 'bad\ncommand')).toBe('');
    expect(renderSecretCommand('/login {password}', 'x'.repeat(257))).toBe('');
  });

  it('sends one configured login command and never logs the secret', async () => {
    const bot = fakeBot(), notify = vi.fn(), send = vi.fn();
    const runtime = createAutomationRuntime({
      bot, settings: { login: { autoLogin: true, loginCommand: '/login {password}' } },
      getPassword: async () => 'private-pass', notify, onAuthCommand: send
    });
    expect(await runtime.handleMessage('Please /login to continue')).toBe(true);
    expect(send).toHaveBeenCalledWith('/login private-pass');
    expect(notify.mock.calls.flat().join(' ')).not.toContain('private-pass');
    expect(notify).toHaveBeenCalledWith('Login command sent', 'The configured command was sent once; waiting for the server to confirm the result.', 'info');
    await runtime.handleMessage('You have successfully logged in');
    expect(notify).toHaveBeenCalledWith('Login confirmed', 'The server sent a message indicating that authentication succeeded.', 'success');
    expect(await runtime.handleMessage('Please /login to continue')).toBe(false);
    runtime.dispose();
  });

  it('reports rejected credentials without repeating the authentication command', async () => {
    const bot = fakeBot(), notify = vi.fn(), send = vi.fn();
    const runtime = createAutomationRuntime({
      bot, settings: { login: { autoLogin: true, loginCommand: '/login {password}' } },
      getPassword: async () => 'wrong-pass', notify, onAuthCommand: send
    });
    await runtime.handleMessage('Please /login to continue');
    await runtime.handleMessage('Incorrect password');
    expect(notify).toHaveBeenCalledWith('Login failed', 'The server rejected the authentication attempt. Check the character password and command template.', 'error');
    expect(send).toHaveBeenCalledTimes(1);
    runtime.dispose();
  });

  it('does not automate verification and pauses an active runtime', async () => {
    vi.useFakeTimers();
    const bot = fakeBot();
    const runtime = createAutomationRuntime({
      bot, settings: { automation: { autoClicker: true }, notifications: { pauseOnVerification: true } },
      getPassword: async () => 'x'
    });
    runtime.start();
    expect(runtime.active).toBe(true);
    await runtime.handleMessage('Please complete CAPTCHA verification');
    expect(runtime.active).toBe(false);
    runtime.dispose();
    vi.useRealTimers();
  });

  it('uses supported food only when hungry and stops timers on dispose', async () => {
    vi.useFakeTimers();
    const bot = fakeBot();
    bot.food = 8;
    bot.inventory.items = () => [{ name: 'bread' }];
    bot.equip.mockResolvedValue();
    bot.consume.mockResolvedValue();
    const runtime = createAutomationRuntime({
      bot, settings: { automation: { autoEat: true } }, getPassword: async () => ''
    });
    runtime.start();
    await Promise.resolve();
    expect(bot.equip).toHaveBeenCalled();
    expect(bot.consume).toHaveBeenCalled();
    runtime.dispose();
    expect(runtime.active).toBe(false);
    vi.useRealTimers();
  });

  it('clicker only swings the arm and stops after pause', () => {
    vi.useFakeTimers();
    const bot = fakeBot();
    const runtime = createAutomationRuntime({
      bot, settings: { automation: { autoClicker: true } }, getPassword: async () => ''
    });
    runtime.start();
    vi.advanceTimersByTime(1100);
    expect(bot.swingArm).toHaveBeenCalled();
    runtime.pause();
    const calls = bot.swingArm.mock.calls.length;
    vi.advanceTimersByTime(3000);
    expect(bot.swingArm).toHaveBeenCalledTimes(calls);
    runtime.dispose();
    vi.useRealTimers();
  });

  it('emits low-health and private-message notifications with safe details', async () => {
    vi.useFakeTimers();
    const bot = fakeBot(), notify = vi.fn();
    bot.health = 4;
    const runtime = createAutomationRuntime({
      bot,
      settings: { notifications: { lowHealth: true, lowHealthThreshold: 6, privateMessage: true } },
      getPassword: async () => '', notify
    });
    runtime.start();
    await runtime.handleMessage('Alice whispers to you: hello');
    expect(notify).toHaveBeenCalledWith('Bot health is low', 'Current health: 4 / 20.', 'warning');
    expect(notify).toHaveBeenCalledWith('Private message received', 'A server chat message appears to be a private message.', 'info');
    runtime.dispose();
    vi.useRealTimers();
  });

  it('does not suppress the first alert when the clock starts at zero', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(0));
    const bot = fakeBot(), notify = vi.fn();
    bot.health = 4;
    const runtime = createAutomationRuntime({
      bot, settings: { notifications: { lowHealth: true, lowHealthThreshold: 6 } },
      getPassword: async () => '', notify
    });
    runtime.start();
    expect(notify).toHaveBeenCalledWith('Bot health is low', 'Current health: 4 / 20.', 'warning');
    runtime.dispose();
    vi.useRealTimers();
  });

  it('detects a nearby player once on approach and invokes the optional stop callback', () => {
    vi.useFakeTimers();
    const bot = fakeBot(), notify = vi.fn(), onNearbyPlayer = vi.fn();
    bot.username = 'Scout';
    bot.entity.position = { x: 0, y: 0, z: 0 };
    bot.players = { friend: { username: 'Friend', entity: { position: { x: 3, y: 0, z: 0 } } } };
    const runtime = createAutomationRuntime({
      bot,
      settings: { notifications: { nearbyPlayer: true, stopWhenPlayerNearby: true } },
      getPassword: async () => '', notify, onNearbyPlayer
    });
    runtime.start();
    expect(onNearbyPlayer).toHaveBeenCalledWith('Friend');
    expect(notify).toHaveBeenCalledWith('Player nearby', 'Friend is within 8 blocks.', 'warning');
    runtime.dispose();
    vi.useRealTimers();
  });
  it('performs brief random movement only after the configured idle interval and clears controls', () => {
    vi.useFakeTimers();
    const bot = fakeBot();
    bot.entity.position = { x: 0, y: 64, z: 0 };
    const runtime = createAutomationRuntime({
      bot,
      settings: { automation: { movementAntiAfk: true, movementAntiAfkIntervalSeconds: 15, movementAntiAfkDurationMs: 700 } },
      getPassword: async () => ''
    });
    runtime.start();
    expect(bot.setControlState).not.toHaveBeenCalledWith(expect.any(String), true);
    vi.advanceTimersByTime(15000);
    expect(['forward', 'back', 'left', 'right']).toContain(runtime.activeMovement);
    expect(bot.setControlState).toHaveBeenCalledWith(runtime.activeMovement, true);
    vi.advanceTimersByTime(700);
    expect(runtime.activeMovement).toBe('');
    for (const control of ['forward', 'back', 'left', 'right']) {
      expect(bot.setControlState).toHaveBeenCalledWith(control, false);
    }
    runtime.dispose();
    vi.useRealTimers();
  });

  it('does not move while exploration owns movement and stops movement on pause', () => {
    vi.useFakeTimers();
    const bot = fakeBot();
    bot.entity.position = { x: 0, y: 64, z: 0 };
    const runtime = createAutomationRuntime({
      bot,
      settings: { automation: { movementAntiAfk: true, movementAntiAfkIntervalSeconds: 15, movementAntiAfkDurationMs: 700 } },
      getPassword: async () => '',
      isMovementSafe: () => false
    });
    runtime.start();
    vi.advanceTimersByTime(20000);
    expect(runtime.activeMovement).toBe('');
    expect(bot.setControlState).not.toHaveBeenCalledWith(expect.any(String), true);
    runtime.dispose();
    vi.useRealTimers();
  });

  it('immediately releases directional controls when movement automation is paused', () => {
    vi.useFakeTimers();
    const bot = fakeBot();
    bot.entity.position = { x: 0, y: 64, z: 0 };
    const runtime = createAutomationRuntime({
      bot,
      settings: { automation: { movementAntiAfk: true, movementAntiAfkIntervalSeconds: 15, movementAntiAfkDurationMs: 1200 } },
      getPassword: async () => ''
    });
    runtime.start();
    vi.advanceTimersByTime(15000);
    const direction = runtime.activeMovement;
    expect(direction).not.toBe('');
    runtime.pause();
    expect(runtime.activeMovement).toBe('');
    expect(bot.setControlState).toHaveBeenCalledWith(direction, false);
    vi.advanceTimersByTime(3000);
    expect(runtime.activeMovement).toBe('');
    runtime.dispose();
    vi.useRealTimers();
  });

});
