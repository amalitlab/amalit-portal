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
  symlinkSync(join(root, 'node_modules'), join(temp, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const guard = join(guardDir, 'amber-guard.ts');
  const source = readFileSync(guard, 'utf8');
  if (source.split(clause).length !== 2) throw new Error('Defensive clause changed or is not unique; inspect the scanner before comparing.');
  const run = (label, expectControlFailure = false) => {
    console.log(`\n${label}:`);
    const result = spawnSync(process.execPath, [join(root, 'node_modules', 'vitest', 'vitest.mjs'), 'run', '--root', temp, '--config', join(root, 'vitest.config.ts'), '--project', 'node', '--reporter', 'verbose', '--no-color', '--no-cache', test], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    if (result.error) throw result.error;
    if (expectControlFailure) {
      const output = result.stdout + result.stderr;
      if (result.status !== 1 || !/FAIL[^\n]*fenced code followed by nested live/.test(output) || !output.includes('AssertionError')) {
        process.stdout.write(result.stdout);
        process.stderr.write(result.stderr);
        throw new Error('The broad-range positive control did not fail its fixture; the modified copy may not have run.');
      }
      console.log('Expected assertion failure observed for fenced code followed by nested live.');
      return;
    }
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr);
    if (result.status !== 0) throw new Error(`${label} failed (status ${result.status ?? result.signal}); compare findings before drawing a conclusion.`);
  };
  run('Current scanner');
  // A deliberately wrong condition must change the nested-live result. This
  // proves Vitest executes the copied scanner and reaches the excluded check.
  writeFileSync(guard, source.replace(clause, ' || excluded.length > 0'));
  run('Broad-range positive control (failure expected)', true);
  writeFileSync(guard, source.replace(clause, ''));
  run('Defensive excluded-range clause removed');
  console.log('\nBoth runs match the same complete expected findings. This finite corpus is not a proof of unreachability.');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
