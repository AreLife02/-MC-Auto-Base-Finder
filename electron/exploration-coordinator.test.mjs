import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createExplorationCoordinator, DEFAULT_RESERVATION_TTL_MS } = require('./exploration-coordinator.cjs');

describe('shared multi-bot exploration coordination', () => {
  it('prevents two accounts from reserving the same world cell', () => {
    const coordinator = createExplorationCoordinator();
    expect(coordinator.reserve('play.example:25565', 'minecraft:overworld', '2,3', 'bot-a', 1000)).toBe(true);
    expect(coordinator.reserve('play.example:25565', 'minecraft:overworld', '2,3', 'bot-b', 1001)).toBe(false);
    expect(coordinator.getReserved('play.example:25565', 'minecraft:overworld', 'bot-b', 1002).has('2,3')).toBe(true);
  });

  it('allows the owning account to renew its reservation and release it', () => {
    const coordinator = createExplorationCoordinator();
    expect(coordinator.reserve('server', 'overworld', '0,0', 'bot-a', 1000)).toBe(true);
    expect(coordinator.reserve('server', 'overworld', '0,0', 'bot-a', 2000)).toBe(true);
    expect(coordinator.release('server', 'overworld', '0,0', 'bot-b')).toBe(false);
    expect(coordinator.release('server', 'overworld', '0,0', 'bot-a')).toBe(true);
    expect(coordinator.getReserved('server', 'overworld', 'bot-b', 2001).size).toBe(0);
  });

  it('expires abandoned reservations so another bot can continue', () => {
    const coordinator = createExplorationCoordinator({ reservationTtlMs: 1000 });
    expect(coordinator.reserve('server', 'nether', '1,1', 'bot-a', 1000)).toBe(true);
    expect(coordinator.getReserved('server', 'nether', 'bot-b', 1999).has('1,1')).toBe(true);
    expect(coordinator.getReserved('server', 'nether', 'bot-b', 2000).has('1,1')).toBe(false);
    expect(coordinator.reserve('server', 'nether', '1,1', 'bot-b', 2000)).toBe(true);
  });

  it('keeps completed cells scoped to the same server and dimension', () => {
    const coordinator = createExplorationCoordinator();
    coordinator.markCompleted('server-a', 'overworld', '4,5');
    expect(coordinator.getCompleted('server-a', 'overworld').has('4,5')).toBe(true);
    expect(coordinator.getCompleted('server-a', 'nether').has('4,5')).toBe(false);
    expect(coordinator.getCompleted('server-b', 'overworld').has('4,5')).toBe(false);
  });

  it('uses a bounded default reservation lease', () => {
    expect(DEFAULT_RESERVATION_TTL_MS).toBe(60000);
  });
});
