import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { standY, isSafeStand, isSafeTransition, findPath, explorationCandidates, chooseExplorationRoute, isHazardName } = require('./exploration.cjs');

function flatWorld({ min = -30, max = 30, hazards = [] } = {}) {
  const hazardSet = new Set(hazards.map(([x, y, z]) => [x, y, z].join(',')));
  return (x, y, z) => {
    if (x < min || x > max || z < min || z > max || y < 0 || y > 3) return null;
    if (hazardSet.has([x, y, z].join(','))) return { name: 'lava', boundingBox: 'block' };
    if (y === 0) return { name: 'stone', boundingBox: 'block' };
    return { name: 'air', boundingBox: 'empty' };
  };
}

describe('safe loaded-world exploration planner', () => {
  it('normalizes full-block and half-block standing heights', () => {
    expect(standY(65)).toBe(65);
    expect(standY(64.5)).toBe(65);
    expect(standY(64.999)).toBe(65);
  });
  it('requires a solid floor and two clear blocks above it', () => {
    const world = flatWorld();
    expect(isSafeStand(world, 0, 1, 0)).toBe(true);
    expect(isSafeStand(() => null, 0, 1, 0)).toBe(false);
    expect(isSafeStand(flatWorld({ hazards: [[0, 1, 0]] }), 0, 1, 0)).toBe(false);
  });

  it('finds a route across loaded, walkable ground', () => {
    const path = findPath({ x: 0, y: 1, z: 0 }, { x: 4, y: 1, z: 0 }, flatWorld());
    expect(path).not.toBeNull();
    expect(path[0]).toEqual({ x: 0, y: 1, z: 0 });
    expect(path.at(-1)).toEqual({ x: 4, y: 1, z: 0 });
    expect(path.length).toBe(5);
  });

  it('rejects an ascent without jump headroom and finds a safe detour', () => {
    const base = flatWorld();
    const world = (x, y, z) => {
      if (x === 0 && y === 3 && z === 0) return { name: 'stone', boundingBox: 'block' };
      // A real one-block-high platform: its top is at standing Y=2.
      if (x === 1 && (z === 0 || z === 1) && y === 1) return { name: 'stone', boundingBox: 'block' };
      return base(x, y, z);
    };

    expect(isSafeTransition(world, { x: 0, y: 1, z: 0 }, { x: 1, y: 2, z: 0 })).toBe(false);
    expect(isSafeTransition(world, { x: 1, y: 2, z: 0 }, { x: 0, y: 1, z: 0 })).toBe(true);
    expect(isSafeStand(world, 1, 2, 0)).toBe(true);

    const path = findPath({ x: 0, y: 1, z: 0 }, { x: 1, y: 2, z: 0 }, world);
    expect(path).not.toBeNull();
    expect(path[1]).not.toEqual({ x: 1, y: 2, z: 0 });
    expect(path.at(-1)).toEqual({ x: 1, y: 2, z: 0 });
    expect(path.some(point => point.z === 1)).toBe(true);
    for (let index = 1; index < path.length; index += 1) {
      expect(isSafeTransition(world, path[index - 1], path[index])).toBe(true);
    }
  });

  it('keeps every planned node inside the exact exploration radius', () => {
    const origin = { x: 0.75, z: 0.25 };
    expect(findPath({ x: 0.75, y: 1, z: 0.25 }, { x: -128.5, y: 1, z: 0 }, flatWorld({ min: -140 }), {
      boundaryOrigin: origin, maxDistance: 128
    })).toBeNull();
    const path = findPath({ x: 0, y: 1, z: 0 }, { x: 4, y: 1, z: 0 }, flatWorld(), {
      boundaryOrigin: { x: 0.5, z: 0.5 }, maxDistance: 4
    });
    expect(path).not.toBeNull();
    expect(path.every(point => Math.hypot(point.x - 0.5, point.z - 0.5) <= 4)).toBe(true);
  });

  it('does not plan through an unloaded gap or unsafe destination', () => {
    const gapWorld = (x, y, z) => {
      if (x === 2 && y === 0) return null;
      return flatWorld()(x, y, z);
    };
    expect(findPath({ x: 0, y: 1, z: 0 }, { x: 4, y: 1, z: 0 }, gapWorld)).toBeNull();
    expect(findPath({ x: 0, y: 1, z: 0 }, { x: 4, y: 1, z: 0 }, flatWorld({ hazards: [[4, 1, 0]] }))).toBeNull();
  });

  it('generates deterministic outward candidates and skips visited cells', () => {
    const candidates = explorationCandidates({ x: 0, y: 1, z: 0 }, { radius: 12 });
    expect(candidates).toHaveLength(8);
    expect(candidates[0]).toMatchObject({ x: 12, z: 0 });
    const visited = new Set([Math.floor(12 / 8) + ',0']);
    expect(explorationCandidates({ x: 0, y: 1, z: 0 }, { radius: 12, visited })).toHaveLength(7);
  });

  it('chooses a route only when a candidate lies in loaded safe terrain', () => {
    const route = chooseExplorationRoute({ x: 0, y: 1, z: 0 }, flatWorld(), { radius: 8 });
    expect(route).not.toBeNull();
    expect(route.path.at(-1)).toEqual(route.goal);
    expect(route.path.length).toBeGreaterThan(1);
    expect(chooseExplorationRoute({ x: 0, y: 1, z: 0 }, () => null)).toBeNull();
  });
});

function withBlocks(base, overrides) {
  const map = new Map(overrides.map(([x, y, z, block]) => [[x, y, z].join(','), block]));
  return (x, y, z) => map.get([x, y, z].join(',')) ?? base(x, y, z);
}
const plate = name => ({ name, boundingBox: 'empty' });

describe('player-trap and portal hazards', () => {
  it('recognizes trigger blocks, portals and webs but not ordinary terrain', () => {
    for (const name of ['stone_pressure_plate', 'oak_pressure_plate', 'heavy_weighted_pressure_plate', 'light_weighted_pressure_plate', 'tripwire', 'tripwire_hook', 'cobweb', 'nether_portal', 'end_portal', 'end_gateway', 'sculk_sensor', 'sculk_shrieker', 'lava']) {
      expect(isHazardName(name)).toBe(true);
    }
    for (const name of ['stone', 'air', 'grass_block', 'oak_stairs', 'short_grass', 'redstone_wire', undefined, null, 5]) {
      expect(isHazardName(name)).toBe(false);
    }
  });

  it('refuses to stand on, or inside, a pressure plate, tripwire, web or portal', () => {
    const base = flatWorld();
    expect(isSafeStand(withBlocks(base, [[0, 1, 0, plate('stone_pressure_plate')]]), 0, 1, 0)).toBe(false);
    expect(isSafeStand(withBlocks(base, [[0, 1, 0, plate('tripwire')]]), 0, 1, 0)).toBe(false);
    expect(isSafeStand(withBlocks(base, [[0, 1, 0, plate('cobweb')]]), 0, 1, 0)).toBe(false);
    expect(isSafeStand(withBlocks(base, [[0, 2, 0, plate('nether_portal')]]), 0, 1, 0)).toBe(false);
    expect(isSafeStand(withBlocks(base, [[0, 0, 0, { name: 'sculk_sensor', boundingBox: 'block' }]]), 0, 1, 0)).toBe(false);
  });

  it('routes around a pressure-plate line instead of stepping on it', () => {
    const base = flatWorld();
    const trap = [-1, 0, 1].map(z => [2, 1, z, plate('oak_pressure_plate')]);
    const world = withBlocks(base, trap);
    const path = findPath({ x: 0, y: 1, z: 0 }, { x: 4, y: 1, z: 0 }, world);
    expect(path).not.toBeNull();
    expect(path.every(node => !(node.x === 2 && Math.abs(node.z) <= 1 && node.y === 1))).toBe(true);
    expect(path.length).toBeGreaterThan(5);
  });
});

describe('A* correctness and bounded cost', () => {
  // Reference: plain Dijkstra over exactly the same transitions and costs.
  function dijkstraCost(start, goal, world) {
    const key = node => node.x + ',' + node.y + ',' + node.z;
    const best = new Map([[key(start), 0]]);
    const queue = [{ ...start, g: 0 }];
    while (queue.length) {
      queue.sort((a, b) => a.g - b.g);
      const current = queue.shift();
      if (current.g > best.get(key(current))) continue;
      if (key(current) === key(goal)) return current.g;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (const dy of [0, 1, -1]) {
          const next = { x: current.x + dx, y: current.y + dy, z: current.z + dz };
          if (!isSafeTransition(world, current, next)) continue;
          const cost = current.g + 1 + (dy === 1 ? 0.65 : dy === -1 ? 0.8 : 0);
          if (cost < (best.get(key(next)) ?? Infinity)) { best.set(key(next), cost); queue.push({ ...next, g: cost }); }
        }
      }
    }
    return null;
  }
  function pathCost(path) {
    let total = 0;
    for (let index = 1; index < path.length; index += 1) {
      const dy = path[index].y - path[index - 1].y;
      total += 1 + (dy === 1 ? 0.65 : dy === -1 ? 0.8 : 0);
    }
    return total;
  }
  function terrain(seed) {
    // Deterministic hilly terrain: floor height 0..2 per column, small pillars removed from reach.
    const height = (x, z) => { const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233 + seed) * 43758.5453) % 1; return h < 0.45 ? 0 : h < 0.8 ? 1 : 2; };
    return (x, y, z) => {
      if (x < -12 || x > 12 || z < -12 || z > 12 || y < -1 || y > 6) return null;
      return y <= height(x, z) ? { name: 'stone', boundingBox: 'block' } : { name: 'air', boundingBox: 'empty' };
    };
  }

  it('finds a route as cheap as an exhaustive search on uneven terrain', () => {
    let compared = 0;
    for (let seed = 1; seed <= 12; seed += 1) {
      const world = terrain(seed);
      const stand = (x, z) => { for (let y = 5; y >= 0; y -= 1) if (isSafeStand(world, x, y, z)) return { x, y, z }; return null; };
      const start = stand(-8, -8);
      const goal = stand(9, 7);
      if (!start || !goal) continue;
      const reference = dijkstraCost(start, goal, world);
      const found = findPath(start, goal, world, { maxNodes: 10000 });
      if (reference === null) { expect(found).toBeNull(); continue; }
      expect(found).not.toBeNull();
      compared += 1;
      expect(Math.abs(pathCost(found) - reference) < 1e-9).toBe(true);
      for (let index = 1; index < found.length; index += 1) expect(isSafeTransition(world, found[index - 1], found[index])).toBe(true);
    }
    expect(compared).toBeGreaterThan(2);
  });

  it('is deterministic for identical input', () => {
    const world = terrain(3);
    const a = findPath({ x: -8, y: 3, z: -8 }, { x: 9, y: 3, z: 7 }, world, { maxNodes: 10000 });
    const b = findPath({ x: -8, y: 3, z: -8 }, { x: 9, y: 3, z: 7 }, world, { maxNodes: 10000 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('gives up quickly when the bot is walled in instead of searching every candidate in full', () => {
    const solid = { name: 'stone', boundingBox: 'block' };
    const air = { name: 'air', boundingBox: 'empty' };
    let calls = 0;
    const world = (x, y, z) => {
      calls += 1;
      if (Math.abs(x) > 150 || Math.abs(z) > 150) return null;
      if (y <= 63) return solid;
      const r = Math.hypot(x, z);
      return (y === 64 || y === 65) && r > 29.5 && r < 31.5 ? solid : air;
    };
    const started = Date.now();
    const route = chooseExplorationRoute({ x: 0.5, y: 64, z: 0.5 }, world, { radius: 40, maxNodes: 2400 });
    expect(route).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(calls).toBeLessThan(400000);
  });

  it('honours an explicit total node budget and still plans normal routes', () => {
    const solid = { name: 'stone', boundingBox: 'block' };
    const air = { name: 'air', boundingBox: 'empty' };
    function walledWorld(counter) {
      return (x, y, z) => {
        counter.calls += 1;
        if (Math.abs(x) > 150 || Math.abs(z) > 150) return null;
        if (y <= 63) return solid;
        const r = Math.hypot(x, z);
        return (y === 64 || y === 65) && r > 29.5 && r < 31.5 ? solid : air;
      };
    }
    const tinyCounter = { calls: 0 };
    const normalCounter = { calls: 0 };
    const start = { x: 0.5, y: 64, z: 0.5 };
    expect(chooseExplorationRoute(start, walledWorld(tinyCounter), { radius: 40, maxNodes: 2400, totalMaxNodes: 200 })).toBeNull();
    expect(chooseExplorationRoute(start, walledWorld(normalCounter), { radius: 40, maxNodes: 2400 })).toBeNull();
    expect(tinyCounter.calls).toBeLessThan(normalCounter.calls / 5);
    expect(chooseExplorationRoute({ x: 0.5, y: 1, z: 0.5 }, flatWorld({ min: -200, max: 200 }), { radius: 8, maxNodes: 2400 })).not.toBeNull();
  });
});
