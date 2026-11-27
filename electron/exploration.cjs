const DIRECTIONS = [
  [1, 0], [1, 1], [0, 1], [-1, 1],
  [-1, 0], [-1, -1], [0, -1], [1, -1]
];
const HAZARDS = new Set([
  'lava', 'fire', 'soul_fire', 'cactus', 'magma_block', 'campfire', 'soul_campfire', 'sweet_berry_bush', 'powder_snow',
  // Walking into these changes dimension, traps the bot, or hurts it.
  'cobweb', 'nether_portal', 'end_portal', 'end_gateway', 'wither_rose', 'turtle_egg',
  // Player-built traps are common around bases: never step on or through triggers.
  'tripwire', 'tripwire_hook', 'sculk_sensor', 'calibrated_sculk_sensor', 'sculk_shrieker'
]);
const HAZARD_SUFFIXES = ['_pressure_plate'];

function isHazardName(name) {
  if (typeof name !== 'string') return false;
  if (HAZARDS.has(name)) return true;
  for (const suffix of HAZARD_SUFFIXES) if (name.endsWith(suffix)) return true;
  return false;
}
const PASSABLE = new Set(['air', 'cave_air', 'void_air', 'short_grass', 'tall_grass', 'fern', 'large_fern', 'snow', 'torch', 'wall_torch', 'redstone_torch', 'dead_bush', 'vine', 'ladder', 'water', 'bubble_column']);
const MAX_SEARCH_NODES = 2400;

function standY(value) { return Math.ceil(Number(value) - 1e-3); }
function nodeKey(node) { return node.x + ',' + node.y + ',' + node.z; }
// A step changes one horizontal axis by 1 and y by at most 1 and costs at least 1.65
// when it changes height, so the vertical weight must stay <= 0.65 for the
// heuristic to be consistent (otherwise the closed set can discard better routes).
function heuristic(a, b) { return Math.abs(a.x - b.x) + Math.abs(a.z - b.z) + Math.abs(a.y - b.y) * 0.65; }

// Binary min-heap ordered by f, then insertion order, so ties stay deterministic.
function createOpenHeap() {
  const items = [];
  let sequence = 0;
  const before = (a, b) => a.f < b.f || (a.f === b.f && a.seq < b.seq);
  return {
    get size() { return items.length; },
    push(node) {
      node.seq = sequence++;
      items.push(node);
      let index = items.length - 1;
      while (index > 0) {
        const parent = (index - 1) >> 1;
        if (!before(items[index], items[parent])) break;
        [items[index], items[parent]] = [items[parent], items[index]];
        index = parent;
      }
    },
    pop() {
      if (!items.length) return null;
      const top = items[0];
      const last = items.pop();
      if (items.length) {
        items[0] = last;
        let index = 0;
        for (;;) {
          const left = index * 2 + 1;
          const right = left + 1;
          let smallest = index;
          if (left < items.length && before(items[left], items[smallest])) smallest = left;
          if (right < items.length && before(items[right], items[smallest])) smallest = right;
          if (smallest === index) break;
          [items[index], items[smallest]] = [items[smallest], items[index]];
          index = smallest;
        }
      }
      return top;
    }
  };
}

function isPassable(block) {
  if (!block || isHazardName(block.name)) return false;
  return block.boundingBox === 'empty' || PASSABLE.has(block.name);
}

function isSafeStand(getBlock, x, y, z) {
  const floor = getBlock(x, y - 1, z);
  const feet = getBlock(x, y, z);
  const head = getBlock(x, y + 1, z);
  if (!floor || floor.boundingBox !== 'block' || isHazardName(floor.name)) return false;
  if (!isPassable(feet) || !isPassable(head)) return false;
  if (feet.name === 'water' || head.name === 'water' || feet.name === 'bubble_column') return false;
  return true;
}

function isSafeTransition(getBlock, from, to) {
  const dx = Math.abs(to.x - from.x);
  const dz = Math.abs(to.z - from.z);
  const dy = to.y - from.y;
  if (dx + dz === 0 && dy === 0) return isSafeStand(getBlock, to.x, to.y, to.z);
  if (dx + dz !== 1 || Math.abs(dy) > 1) return false;
  if (!isSafeStand(getBlock, to.x, to.y, to.z)) return false;
  // A one-block ascent needs extra headroom above the lower standing column.
  if (dy === 1 && !isPassable(getBlock(from.x, from.y + 2, from.z))) return false;
  return true;
}

function isWithinBoundary(position, origin, maxDistance) {
  if (!origin || !Number.isFinite(maxDistance)) return true;
  return Math.hypot(position.x - origin.x, position.z - origin.z) <= maxDistance;
}

function findPath(start, goal, getBlock, options = {}) {
  if (!start || !goal || typeof getBlock !== 'function') return null;
  const origin = { x: Math.floor(start.x), y: standY(start.y), z: Math.floor(start.z) };
  const destination = { x: Math.floor(goal.x), y: standY(goal.y), z: Math.floor(goal.z) };
  const maxNodes = Math.max(100, Math.min(Number(options.maxNodes) || MAX_SEARCH_NODES, 10000));
  const boundaryOrigin = options.boundaryOrigin;
  const maxDistance = Number(options.maxDistance);
  if (!isWithinBoundary(origin, boundaryOrigin, maxDistance) || !isWithinBoundary(destination, boundaryOrigin, maxDistance)) return null;
  if (!isSafeStand(getBlock, origin.x, origin.y, origin.z) || !isSafeStand(getBlock, destination.x, destination.y, destination.z)) return null;
  if (nodeKey(origin) === nodeKey(destination)) return [origin];

  const open = createOpenHeap();
  const startNode = { ...origin, g: 0, f: heuristic(origin, destination) };
  open.push(startNode);
  const cameFrom = new Map();
  const costs = new Map([[nodeKey(origin), 0]]);
  const closed = new Set();
  const budget = options.budget && Number.isFinite(options.budget.nodes) ? options.budget : null;
  const destinationKey = nodeKey(destination);
  let visited = 0;

  while (open.size && visited < maxNodes && (!budget || budget.nodes > 0)) {
    const current = open.pop();
    const currentKey = nodeKey(current);
    // Stale heap entries (a cheaper route to the same node was found later) are skipped.
    if (closed.has(currentKey) || current.g > (costs.get(currentKey) ?? Infinity)) continue;
    if (currentKey === destinationKey) {
      const path = [destination];
      let cursor = currentKey;
      while (cameFrom.has(cursor)) {
        cursor = cameFrom.get(cursor);
        const [x, y, z] = cursor.split(',').map(Number);
        path.push({ x, y, z });
      }
      return path.reverse();
    }
    closed.add(currentKey);
    visited += 1;
    if (budget) budget.nodes -= 1;

    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (const dy of [0, 1, -1]) {
        const next = { x: current.x + dx, y: current.y + dy, z: current.z + dz };
        const key = nodeKey(next);
        if (closed.has(key) || !isWithinBoundary(next, boundaryOrigin, maxDistance) || !isSafeTransition(getBlock, current, next)) continue;
        const stepCost = 1 + (dy === 1 ? 0.65 : dy === -1 ? 0.8 : 0);
        const tentative = current.g + stepCost;
        if (tentative >= (costs.get(key) ?? Infinity)) continue;
        costs.set(key, tentative);
        cameFrom.set(key, currentKey);
        open.push({ ...next, g: tentative, f: tentative + heuristic(next, destination) });
      }
    }
  }
  return null;
}

function explorationCandidates(position, options = {}) {
  const radius = Math.max(6, Math.min(Math.floor(Number(options.radius) || 12), 32));
  const ring = Math.max(0, Math.floor(Number(options.ring) || 0));
  const distance = radius + ring * radius;
  const visited = options.visited instanceof Set ? options.visited : new Set();
  const candidates = [];
  for (let direction = 0; direction < DIRECTIONS.length; direction += 1) {
    const [dx, dz] = DIRECTIONS[direction];
    const x = Math.floor(position.x + dx * distance);
    const z = Math.floor(position.z + dz * distance);
    const key = Math.floor(x / 8) + ',' + Math.floor(z / 8);
    if (!visited.has(key)) candidates.push({ x, y: standY(position.y), z, direction, key });
  }
  return candidates;
}

function chooseExplorationRoute(position, getBlock, options = {}) {
  const visited = options.visited instanceof Set ? options.visited : new Set();
  const candidates = explorationCandidates(position, options);
  // All candidate searches share one node budget so a fully walled-in position
  // cannot keep the Electron main process busy for long.
  const perSearch = Math.max(100, Math.min(Number(options.maxNodes) || MAX_SEARCH_NODES, 10000));
  const budget = { nodes: Math.max(200, Math.min(Number(options.totalMaxNodes) || perSearch * 4, 50000)) };
  const searchOptions = { ...options, budget };
  for (const candidate of candidates) {
    if (budget.nodes <= 0) break;
    for (const offset of [0, 1, -1, 2, -2, 3, -3]) {
      const goal = { x: candidate.x, y: candidate.y + offset, z: candidate.z };
      if (!isSafeStand(getBlock, goal.x, goal.y, goal.z)) continue;
      const path = findPath(position, goal, getBlock, searchOptions);
      if (path && path.length > 1) return { goal, path, cellKey: candidate.key, direction: candidate.direction };
    }
  }
  return null;
}

module.exports = { HAZARDS, isHazardName, DIRECTIONS, MAX_SEARCH_NODES, standY, isSafeStand, isSafeTransition, isWithinBoundary, findPath, explorationCandidates, chooseExplorationRoute };
