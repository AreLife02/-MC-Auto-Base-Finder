import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createSessionLifecycle } = require('./session-lifecycle.cjs');

describe('session lifecycle shutdown gate', () => {
  it('rejects a bot startup that resumes after shutdown begins', async () => {
    const lifecycle = createSessionLifecycle();
    let releasePreparation;
    const preparation = new Promise(resolve => { releasePreparation = resolve; });
    const startup = (async () => {
      lifecycle.assertCanStart();
      await preparation;
      lifecycle.assertCanStart();
      return 'created';
    })();

    expect(lifecycle.beginShutdown()).toBe(true);
    expect(lifecycle.canStart()).toBe(false);
    releasePreparation();
    await expect(startup).rejects.toThrow('Application is closing');
  });

  it('allows only the first shutdown transition', () => {
    const lifecycle = createSessionLifecycle();
    expect(lifecycle.beginShutdown()).toBe(true);
    expect(lifecycle.beginShutdown()).toBe(false);
    expect(lifecycle.isClosing()).toBe(true);
    expect(() => lifecycle.assertCanStart()).toThrow('Application is closing');
  });
});
