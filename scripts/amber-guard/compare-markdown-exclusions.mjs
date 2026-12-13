// Run the same independent expectations with and without the defensive check,
// in a temporary copy. Never edit the caller's checkout.
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const temp = mkdtempSync(join(tmpdir(), 'amber-markdown-corpus-'));
const guardDir = join(temp, 'scripts', 'amber-guard');
const test = 'scripts/amber-guard/markdown-exclusion-corpus.test.ts';
const clause = ' || excluded.some(([left, right]) => first >= left && first < right)';
try {
  mkdirSync(dirname(guardDir), { recursive: true });
  cpSync(join(root, 'scripts', 'amber-guard'), guardDir, { recursive: true });
  symlinkSync(join(root, 'node_modules'), join(temp, 'node_modules'), 'dir');
  const guard = join(guardDir, 'amber-guard.ts');
  const source = readFileSync(guard, 'utf8');
  if (source.split(clause).length !== 2) throw new Error('Defensive clause changed or is not unique; inspect the scanner before comparing.');
  const run = (label) => {
    console.log(`\n${label}:`);
    const result = spawnSync(process.execPath, [join(root, 'node_modules', 'vitest', 'vitest.mjs'), 'run', '--root', temp, '--config', join(root, 'vitest.config.ts'), '--project', 'node', test], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`${label} failed (status ${result.status ?? result.signal}); compare findings before drawing a conclusion.`);
  };
  run('Current scanner');
  writeFileSync(guard, source.replace(clause, ''));
  run('Defensive excluded-range clause removed');
  console.log('\nBoth runs match the same complete expected findings. This finite corpus is not a proof of unreachability.');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
