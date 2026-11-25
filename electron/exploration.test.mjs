import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { standY, isSafeStand, isSafeTransition, findPath, explorationCandidates, chooseExplorationRoute } = require('./exploration.cjs');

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
