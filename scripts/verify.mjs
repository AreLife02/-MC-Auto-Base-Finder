// One-command local verification that needs no GitHub Actions minutes:
//   npm run verify            -> install check, typecheck, tests, renderer build
//   npm run verify -- --dist  -> additionally builds the Windows installer
// Writes verify-report.txt (git-ignored) and exits non-zero on the first failure.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const withDist = process.argv.includes('--dist');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const steps = [
  ['Install dependencies from lockfile', [npm, ['ci', '--no-audit', '--no-fund']], process.argv.includes('--skip-install')],
  ['Type-check and main-process syntax', [npm, ['run', 'typecheck']]],
  ['Unit tests (Vitest)', [npm, ['test']]],
  ['Renderer build (Vite)', [npm, ['run', 'build']]],
  ['Windows NSIS installer', [npm, ['run', 'dist:win']], !withDist]
];
const lines = ['MC Auto Base Finder verification — ' + new Date().toISOString(), 'Node ' + process.version + ' on ' + process.platform, ''];
let ok = true;
for (const [label, [command, args], skip] of steps) {
  if (skip) { lines.push('SKIPPED  ' + label); continue; }
  console.log('\n=== ' + label + ' ===');
  const started = Date.now();
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const passed = result.status === 0;
  lines.push((passed ? 'PASSED   ' : 'FAILED   ') + label + ' (' + seconds + ' s)');
  if (!passed) { ok = false; break; }
}
lines.push('', ok ? 'RESULT: ALL REQUESTED STEPS PASSED' : 'RESULT: FAILED');
writeFileSync('verify-report.txt', lines.join('\n') + '\n');
console.log('\n' + lines.join('\n'));
process.exit(ok ? 0 : 1);
