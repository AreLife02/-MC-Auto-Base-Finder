const DEFAULT_CELL_SIZE = 48;
const DEFAULT_CLUSTER_DISTANCE = DEFAULT_CELL_SIZE;
const VALID_TYPES = new Set(['spawner', 'shulker', 'container']);
const { normalizeServer } = require('./discovery.cjs');

function safeNumber(value) {
  try {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  } catch {
    return null;
  }
}

function targetIdentity(target) {
  return [target.server, target.dimension, target.x, target.y, target.z].join('|');
}

function normalizeTargets(targets) {
  const uniqueTargets = new Map();
  for (const target of Array.isArray(targets) ? targets : []) {
    try {
      if (!target || typeof target !== 'object' || !target.server || !target.dimension || !VALID_TYPES.has(target.type)) continue;
      const rawX = safeNumber(target.x);
      const rawY = safeNumber(target.y);
      const rawZ = safeNumber(target.z);
      if (rawX === null || rawY === null || rawZ === null) continue;
      const server = normalizeServer(target.server);
      const dimension = String(target.dimension);
      if (!server || !dimension) continue;
      const normalized = {
        ...target,
        server,
        dimension,
        x: Math.floor(rawX),
        y: Math.floor(rawY),
        z: Math.floor(rawZ)
      };
      const key = targetIdentity(normalized);
      const previous = uniqueTargets.get(key);
      if (!previous || String(normalized.lastSeen || '') > String(previous.lastSeen || '')) {
        uniqueTargets.set(key, normalized);
      }
    } catch {
      // Malformed persisted records must not prevent valid targets from being analyzed.
    }
  }
  return Array.from(uniqueTargets.values());
}

function clusterTargets(targets, distance) {
  if (targets.length <= 1) return targets.length ? [targets] : [];

  const ordered = targets.slice().sort((a, b) =>
    a.x - b.x || a.z - b.z || a.y - b.y ||
    a.type.localeCompare(b.type) ||
    String(a.lastSeen || '').localeCompare(String(b.lastSeen || ''))
  );
  const parent = ordered.map((_target, index) => index);
  const rank = new Uint8Array(ordered.length);
  const bounds = ordered.map(target => ({
    minX: target.x, maxX: target.x, minZ: target.z, maxZ: target.z
  }));
  const find = index => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    while (parent[index] !== index) {
      const next = parent[index];
      parent[index] = root;
      index = next;
    }
    return root;
  };
  const bucketSize = distance;
  const buckets = new Map();
  const maxSpan = distance * 2;
  const distanceSquared = distance * distance;

  for (let index = 0; index < ordered.length; index += 1) {
    const target = ordered[index];
    const bucketX = Math.floor(target.x / bucketSize);
    const bucketZ = Math.floor(target.z / bucketSize);

    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      for (let offsetZ = -1; offsetZ <= 1; offsetZ += 1) {
        const nearby = buckets.get((bucketX + offsetX) + ',' + (bucketZ + offsetZ)) || [];
        for (const otherIndex of nearby) {
          const other = ordered[otherIndex];
          const dx = target.x - other.x;
          const dz = target.z - other.z;
          if (dx * dx + dz * dz > distanceSquared) continue;

          let left = find(index);
          let right = find(otherIndex);
          if (left === right) continue;
          const leftBounds = bounds[left];
          const rightBounds = bounds[right];
          const minX = Math.min(leftBounds.minX, rightBounds.minX);
          const maxX = Math.max(leftBounds.maxX, rightBounds.maxX);
          const minZ = Math.min(leftBounds.minZ, rightBounds.minZ);
          const maxZ = Math.max(leftBounds.maxZ, rightBounds.maxZ);
          // Prevent long chains of individually-nearby targets from merging an
          // unbounded stretch of terrain into one misleading candidate region.
          if (maxX - minX > maxSpan || maxZ - minZ > maxSpan) continue;

          if (rank[left] < rank[right]) [left, right] = [right, left];
          parent[right] = left;
          if (rank[left] === rank[right]) rank[left] += 1;
          bounds[left] = { minX, maxX, minZ, maxZ };
        }
      }
    }

    const key = bucketX + ',' + bucketZ;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(index);
  }

  const clusters = new Map();
  for (let index = 0; index < ordered.length; index += 1) {
    const root = find(index);
    if (!clusters.has(root)) clusters.set(root, []);
    clusters.get(root).push(ordered[index]);
  }
  return Array.from(clusters.values());
}

function scoreCluster(targets) {
  const counts = { spawner: 0, shulker: 0, container: 0 };
  for (const target of targets) counts[target.type] += 1;
  const categories = Object.values(counts).filter(count => count > 0).length;
  const scoreBreakdown = {
    spawners: Math.min(counts.spawner, 2) * 35,
    shulkers: Math.min(counts.shulker, 3) * 15,
    containers: Math.min(counts.container, 8) * 4,
    mixedCategories: categories >= 2 ? 10 : 0,
    allCategories: categories === 3 ? 10 : 0
  };
  const rawScore = Object.values(scoreBreakdown).reduce((sum, value) => sum + value, 0);
  const score = Math.min(100, rawScore);
  const reasons = [];
  if (scoreBreakdown.spawners) reasons.push(`${counts.spawner} spawner(s): +${scoreBreakdown.spawners}`);
  if (scoreBreakdown.shulkers) reasons.push(`${counts.shulker} shulker box(es): +${scoreBreakdown.shulkers}`);
  if (scoreBreakdown.containers) reasons.push(`${counts.container} container(s): +${scoreBreakdown.containers}`);
  if (scoreBreakdown.mixedCategories) reasons.push('Multiple target categories: +10');
  if (scoreBreakdown.allCategories) reasons.push('All three target categories: +10');
  if (rawScore > 100) reasons.push(`Raw score ${rawScore} capped at 100`);
  if (!reasons.length) reasons.push('No weighted target category matched');
  const level = score >= 85 ? 'very-high' : score >= 65 ? 'high' : score >= 35 ? 'medium' : 'low';
  const xs = targets.map(target => target.x);
  const ys = targets.map(target => target.y);
  const zs = targets.map(target => target.z);
  const minX = Math.min(...xs);
  const minZ = Math.min(...zs);
  return {
    id: [targets[0].server, targets[0].dimension, minX, minZ].join(':'),
    server: targets[0].server,
    dimension: targets[0].dimension,
    x: Math.round(xs.reduce((sum, value) => sum + value, 0) / xs.length),
    y: Math.round(ys.reduce((sum, value) => sum + value, 0) / ys.length),
    z: Math.round(zs.reduce((sum, value) => sum + value, 0) / zs.length),
    score,
    reasons,
    level,
    confidence: score >= 65 ? 'elevated' : score >= 35 ? 'possible' : 'weak',
    counts,
    targetCount: targets.length,
    categories
  };
}

function analyzeRegions(targets, options = {}) {
  const distance = Math.max(16, Math.min(256, Math.floor(safeNumber(options.clusterDistance ?? options.cellSize) || DEFAULT_CLUSTER_DISTANCE)));
  const uniqueTargets = normalizeTargets(targets);
  const serverGroups = new Map();

  for (const target of uniqueTargets) {
    const key = [target.server, target.dimension].join('|');
    if (!serverGroups.has(key)) serverGroups.set(key, []);
    serverGroups.get(key).push(target);
  }

  const regions = [];
  for (const groupTargets of serverGroups.values()) {
    for (const cluster of clusterTargets(groupTargets, distance)) {
      regions.push(scoreCluster(cluster));
    }
  }

  return regions.sort((a, b) => b.score - a.score || b.targetCount - a.targetCount ||
    a.server.localeCompare(b.server) || a.dimension.localeCompare(b.dimension) || a.id.localeCompare(b.id));
}

module.exports = {
  DEFAULT_CELL_SIZE,
  DEFAULT_CLUSTER_DISTANCE,
  normalizeTargets,
  clusterTargets,
  analyzeRegions
};
