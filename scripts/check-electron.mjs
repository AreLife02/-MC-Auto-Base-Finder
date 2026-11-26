// Syntax-checks every CommonJS main-process module (not only main/preload) so a
// broken helper module is caught by `npm run typecheck` instead of at app start.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const directory = new URL('../electron/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const files = readdirSync(directory).filter(name => name.endsWith('.cjs')).sort();
let failed = 0;
for (const name of files) {
  const result = spawnSync(process.execPath, ['--check', join(directory, name)], { encoding: 'utf8' });
  if (result.status !== 0) {
    failed += 1;
    console.error('Syntax error in electron/' + name + '\n' + (result.stderr || result.stdout));
  }
}
if (failed) {
  console.error(failed + ' of ' + files.length + ' main-process modules failed the syntax check.');
  process.exit(1);
}
console.log('Checked ' + files.length + ' main-process modules: OK');
