import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MAX_ACTIVE_BOTS, hasBotCapacity, remainingBotSlots } = require('./bot-capacity.cjs');

describe('multi-bot session capacity', () => {
  it('allows a session while below the hard cap', () => {
    expect(MAX_ACTIVE_BOTS).toBe(30);
    expect(hasBotCapacity(0)).toBe(true);
    expect(hasBotCapacity(29)).toBe(true);
    expect(remainingBotSlots(29)).toBe(1);
  });

  it('rejects additional sessions at the cap', () => {
    expect(hasBotCapacity(30)).toBe(false);
    expect(hasBotCapacity(31)).toBe(false);
    expect(remainingBotSlots(30)).toBe(0);
  });

  it('treats invalid counts as unavailable rather than allowing an unsafe start', () => {
    expect(hasBotCapacity(-1)).toBe(false);
    expect(hasBotCapacity(1.5)).toBe(false);
    expect(hasBotCapacity(Number.NaN)).toBe(false);
    expect(remainingBotSlots(-1)).toBe(30);
  });
});
