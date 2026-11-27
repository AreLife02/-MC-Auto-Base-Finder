import { describe, expect, it, vi } from 'vitest';
import { createAutomationRuntime, renderSecretCommand } from './automation-runtime.cjs';

function fakeBot() {
  return {
    entity: {}, food: 20,
    inventory: { items: () => [] },
    chat: vi.fn(), swingArm: vi.fn(), equip: vi.fn(), consume: vi.fn(),
    setControlState: vi.fn()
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
    expect(await runtime.handleMessage('Please /login to continue')).toBe(false);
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

  it('sends an explicitly configured command transfer once after the configured delay', () => {
    vi.useFakeTimers();
    const bot = fakeBot(), notify = vi.fn();
    const runtime = createAutomationRuntime({
      bot, settings: { login: { transferMode: 'command', transferCommand: '/lobby', commandDelayMs: 500 } },
      getPassword: async () => '', notify
    });
    runtime.start();
    expect(bot.chat).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(bot.chat).toHaveBeenCalledWith('/lobby');
    runtime.pause();
    runtime.start();
    vi.advanceTimersByTime(1000);
    expect(bot.chat).toHaveBeenCalledTimes(1);
    runtime.dispose();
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
});
