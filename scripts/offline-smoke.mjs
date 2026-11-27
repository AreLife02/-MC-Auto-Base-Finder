// Real offline-mode connection smoke test (needs `npm ci` first and a server with online-mode=false).
//   node scripts/offline-smoke.mjs --host 127.0.0.1 --port 25565 --version 1.21.11 --bots 5 --hold 60
//   add --duplicate to test same-name collision, --reconnect to test drop + re-join
// It uses mineflayer directly with the same option shape as electron/account-auth.cjs
// (via buildBotOptions), so it exercises the real library, not the unit-test fakes.
// Writes offline-smoke-report.json. Nothing here proves behaviour on a third-party server.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const mineflayer = require('mineflayer');
const { buildBotOptions, OFFLINE_START_SPACING_MS } = require('../electron/account-auth.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => a.startsWith('--') ? [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true] : []).filter(Boolean));
const host = args.host || '127.0.0.1', port = Number(args.port || 25565), version = args.version || '1.21.11';
const count = Math.min(30, Number(args.bots || 1)), holdMs = Number(args.hold || 30) * 1000;
const prefix = args.prefix || 'Smoke';
const report = { startedAt: new Date().toISOString(), node: process.version, mineflayer: require('mineflayer/package.json').version, host, port, version, results: [], samples: [] };
const bots = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));

function connect(username) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const account = { id: username, authType: 'offline', username, host, port, version };
    const bot = mineflayer.createBot(buildBotOptions(account, { profilesFolder: null, onMsaCode: () => {} }));
    const entry = { username, outcome: 'timeout', ms: null, detail: '' };
    const done = (outcome, detail = '') => { if (entry.outcome === 'timeout' || outcome === 'kicked') { entry.outcome = outcome; entry.detail = String(detail).slice(0, 300); } entry.ms = Date.now() - t0; resolve({ bot, entry }); };
    bot.once('spawn', () => done('spawned'));
    bot.once('kicked', reason => done('kicked', JSON.stringify(reason)));
    bot.once('error', error => done('error', error.message));
    setTimeout(() => done('timeout', 'no spawn within 30 s'), 30000);
  });
}

const sampler = setInterval(() => { const m = process.memoryUsage(); const c = process.cpuUsage(); report.samples.push({ t: Date.now(), rssMB: Math.round(m.rss / 1048576), heapMB: Math.round(m.heapUsed / 1048576), cpuUserMs: Math.round(c.user / 1000), cpuSysMs: Math.round(c.system / 1000) }); }, 5000);

for (let i = 0; i < count; i += 1) {
  const { bot, entry } = await connect(prefix + (i + 1));
  report.results.push(entry); bots.push(bot);
  console.log(entry.username, entry.outcome, entry.ms + ' ms', entry.detail);
  if (i < count - 1) await sleep(OFFLINE_START_SPACING_MS);
}
if (args.duplicate && bots[0]) {
  const { bot, entry } = await connect(prefix + '1');
  entry.username += ' (duplicate)'; report.results.push(entry); bots.push(bot);
  console.log('duplicate-name attempt:', entry.outcome, entry.detail);
}
if (args.reconnect && bots[0]) {
  const name = bots[0].username; bots[0].end();
  await sleep(6000);
  const { bot, entry } = await connect(name);
  entry.username += ' (re-join)'; report.results.push(entry); bots.push(bot);
  console.log('re-join after drop:', entry.outcome, entry.detail);
}
await sleep(holdMs);
const alive = bots.filter(b => b.entity).length;
report.finishedAt = new Date().toISOString(); report.aliveAtEnd = alive;
clearInterval(sampler);
for (const bot of bots) try { bot.end(); } catch {}
writeFileSync('offline-smoke-report.json', JSON.stringify(report, null, 2));
console.log('alive at end:', alive + '/' + bots.length, '— report: offline-smoke-report.json');
process.exit(report.results.every(r => r.outcome === 'spawned' || /duplicate/.test(r.username)) ? 0 : 1);
