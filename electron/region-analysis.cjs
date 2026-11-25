const DEFAULT_CELL_SIZE = 48;
const { normalizeServer } = require('./discovery.cjs');

function analyzeRegions(targets, options = {}) {
  const cellSize = Math.max(16, Math.min(256, Math.floor(Number(options.cellSize) || DEFAULT_CELL_SIZE)));
  const groups = new Map();
  for (const target of Array.isArray(targets) ? targets : []) {
    if (!target || !target.server || !target.dimension || !Number.isFinite(Number(target.x)) || !Number.isFinite(Number(target.z))) continue;
    const cellX = Math.floor(Number(target.x) / cellSize);
    const cellZ = Math.floor(Number(target.z) / cellSize);
    const server = normalizeServer(target.server);
    const key = [server, target.dimension, cellX, cellZ].join('|');
    if (!groups.has(key)) groups.set(key, { server, dimension: target.dimension, cellX, cellZ, targets: [] });
    groups.get(key).targets.push(target);
  }

  return Array.from(groups.values()).map(group => {
    const counts = { spawner: 0, shulker: 0, container: 0 };
    for (const target of group.targets) if (Object.hasOwn(counts, target.type)) counts[target.type] += 1;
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
    const xs = group.targets.map(target => Number(target.x));
    const ys = group.targets.map(target => Number(target.y));
    const zs = group.targets.map(target => Number(target.z));
    return {
      id: [group.server, group.dimension, group.cellX, group.cellZ].join(':'),
      server: group.server,
      dimension: group.dimension,
      x: Math.round(xs.reduce((sum, value) => sum + value, 0) / xs.length),
      y: Math.round(ys.reduce((sum, value) => sum + value, 0) / ys.length),
      z: Math.round(zs.reduce((sum, value) => sum + value, 0) / zs.length),
      score,
      reasons,
      level,
      confidence: score >= 65 ? 'elevated' : score >= 35 ? 'possible' : 'weak',
      counts,
      targetCount: group.targets.length,
      categories
    };
  }).sort((a, b) => b.score - a.score || b.targetCount - a.targetCount);
}

module.exports = { DEFAULT_CELL_SIZE, analyzeRegions };
