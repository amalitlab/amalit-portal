/**
 * portal#3513 — the CLI binary is `amalit` from v2.0.0 (hadron-cli#4130), a hard
 * cut with no alias. Every command, hint and copy-paste value in src/ names
 * `amalit`; a `hadron <command>` left behind tells a person to run a binary
 * that is not installed.
 *
 * What stays is not a CLI command: the `hadron_*` MCP tool names, `hrn:` URNs,
 * `hadronmemory.com`, `hadron-server`/`hadron-cli` repo names, and the Claude
 * plugin and marketplace `name: 'hadron'`. None of them is `hadron` + space +
 * a lowercase word, which is the shape searched for here.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
// The browser scripts assert the strings the pages print, so they follow the pages.
const SCRIPTS = join(ROOT, 'scripts');
const SELF = join(SRC, 'lib', 'cli-binary-name.test.ts');

// `hadron` as its own word (not hadron_, hadron-, hrn:…:hadron, a path or a package),
// then a command word, or the phrase "hadron CLI".
const COMMAND = /(^|[^A-Za-z0-9_./:@-])hadron( +[a-z][a-z-]*| +CLI| +cli)\b/;

// Prose that names the MCP server entry, not the CLI.
const KEEP = ['Merge the hadron entry from the `global-configs/` folder'];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|svelte|md|js|mjs|json)$/.test(name) ? [p] : [];
  });
}

describe('the CLI binary name in src/, scripts/ and CLAUDE.md', () => {
  it('leaves no `hadron <command>` behind', () => {
    const left: string[] = [];
    // CLAUDE.md is what agents copy commands from; AGENTS.md is a symlink to it.
    for (const f of [...files(SRC), ...files(SCRIPTS), join(ROOT, 'CLAUDE.md')]) {
      if (f === SELF) continue;
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (COMMAND.test(line) && !KEEP.some((k) => line.includes(k))) left.push(`${relative(ROOT, f)}:${i + 1}: ${line.trim().slice(0, 120)}`);
        });
    }
    expect(left).toEqual([]);
  });

  it('the search shape finds a command and ignores the keep-names', () => {
    expect(COMMAND.test('run `hadron team task get 1`')).toBe(true);
    expect(COMMAND.test('use the hadron CLI to change it')).toBe(true);
    expect(COMMAND.test('hadron_find_nodes')).toBe(false);
    expect(COMMAND.test('hrn:node:hadronmemory.com:x')).toBe(false);
    expect(COMMAND.test("name: 'hadron',")).toBe(false);
    expect(COMMAND.test('hadron-server and hadron-cli#4130')).toBe(false);
  });
});
