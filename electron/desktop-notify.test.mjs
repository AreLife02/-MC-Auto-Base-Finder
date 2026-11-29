import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { shouldNotify, createDesktopNotifier } = require('./desktop-notify.cjs');

function fakeNotification(supported = true) {
  const shown = [];
  class N {
    constructor(options) { this.options = options; this.handlers = {}; }
    on(name, fn) { this.handlers[name] = fn; }
    show() { shown.push(this); }
    static isSupported() { return supported; }
  }
  return { N, shown };
}

describe('desktop notifications', () => {
  it('only notifies for targets, region alerts and errors', () => {
    expect(shouldNotify({ type: 'target-found' })).toBe(true);
    expect(shouldNotify({ type: 'region-alert' })).toBe(true);
    expect(shouldNotify({ type: 'app-error', level: 'error' })).toBe(true);
    expect(shouldNotify({ type: 'bot-status', level: 'info' })).toBe(false);
    expect(shouldNotify(null)).toBe(false);
  });

  it('shows a toast with title and detail and wires click', () => {
    const { N, shown } = fakeNotification();
    const onClick = vi.fn();
    const notify = createDesktopNotifier({ NotificationClass: N, onClick });
    expect(notify({ id: 'a', type: 'target-found', title: 'Spawner found', detail: 'x 1 z 2' })).toBe(true);
    expect(shown[0].options).toEqual({ title: 'Spawner found', body: 'x 1 z 2' });
    shown[0].handlers.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('never repeats the same event and rate-limits bursts', () => {
    const { N, shown } = fakeNotification();
    let t = 0;
    const notify = createDesktopNotifier({ NotificationClass: N, now: () => t });
    expect(notify({ id: '1', type: 'target-found', title: 'A' })).toBe(true);
    t = 100;
    expect(notify({ id: '2', type: 'target-found', title: 'B' })).toBe(false);
    t = 6000;
    expect(notify({ id: '1', type: 'target-found', title: 'A' })).toBe(false);
    expect(notify({ id: '3', type: 'target-found', title: 'C' })).toBe(true);
    expect(shown).toHaveLength(2);
  });

  it('does nothing when unsupported and never throws', () => {
    const { N } = fakeNotification(false);
    expect(createDesktopNotifier({ NotificationClass: N })({ id: 'z', type: 'target-found' })).toBe(false);
    class Boom { static isSupported() { return true; } constructor() { throw new Error('x'); } }
    expect(createDesktopNotifier({ NotificationClass: Boom })({ id: 'y', type: 'target-found' })).toBe(false);
  });
});
