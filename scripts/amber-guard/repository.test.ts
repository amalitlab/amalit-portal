import { mkdtempSync, mkdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectRepository } from './repository';
import { validateFindings } from './amber-guard';
import { fixtureCss } from './test-palette';

let root = '';
afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }); root = ''; });
function fixture(): string {
  root = mkdtempSync(join(tmpdir(), 'amber-guard-'));
  mkdirSync(join(root, 'src', 'nested'), { recursive: true });
  writeFileSync(join(root, 'src', 'app.css'), fixtureCss);
  return join(root, 'src', 'nested');
}

describe('repository discovery', () => {
  it('finds untracked production Svelte and script files, but not test fixtures', () => {
    const dir = fixture();
    writeFileSync(join(dir, 'new.svelte'), '<p class="text-sm text-amber-600">new</p>');
    writeFileSync(join(dir, 'color.ts'), "export const c = 'text-amber-700';");
    writeFileSync(join(dir, 'sample.test.ts'), "const example = 'text-amber-500';");
    writeFileSync(join(dir, 'types.d.ts'), "declare const x: 'text-amber-500';");
    mkdirSync(join(root, 'src', 'lib', 'test'), { recursive: true });
    writeFileSync(join(root, 'src', 'lib', 'test', 'helper.ts'), "const x = 'text-amber-500';");
    mkdirSync(join(root, 'static'));
    writeFileSync(join(root, 'static', 'page.html'), '<p class="text-amber-600">static</p>');
    const found = inspectRepository(root);
    expect(found.filter((x) => x.kind === 'weak').map((x) => x.file).sort()).toEqual(['src/nested/color.ts', 'src/nested/new.svelte', 'static/page.html']);
  });

  it('carries real source-occurrence evidence into anchored repository validation', () => {
    const dir = fixture();
    const path = join(dir, 'support.svelte');
    const opening = '<div class="bg-amber-50">';
    const text = '<span class="text-amber-700">A</span>';
    writeFileSync(path, `${opening}\n${text}\n</div>`);
    const first = inspectRepository(root);
    const finding = first.find((item) => item.file === 'src/nested/support.svelte' && item.kind === 'weak')!;
    expect(finding).toBeDefined();
    const exception = { ...finding, reason: 'Existing fixture', support: { theme: 'light' as const, ancestorStartTag: opening, backgroundClass: 'bg-amber-50' } };
    expect(validateFindings(first, [exception])).toEqual([]);
    writeFileSync(path, `${opening}</div>\n${text}`);
    expect(validateFindings(inspectRepository(root), [exception])).not.toEqual([]);
  });

  it('refuses symlinks in source instead of silently omitting their contents', () => {
    const dir = fixture();
    symlinkSync(tmpdir(), join(dir, 'link'));
    expect(() => inspectRepository(root)).toThrow('Unreviewed source symlink');
  });
  it('fails closed on missing or malformed palette and uses a retuned stop', () => {
    const dir = fixture();
    writeFileSync(join(dir, 'new.css'), '.x { color: #123456; }');
    writeFileSync(join(root, 'src', 'app.css'), fixtureCss.replace('#ffd166', '#123456'));
    expect(inspectRepository(root).some((x) => x.file === 'src/nested/new.css' && x.kind === 'weak')).toBe(true);
    writeFileSync(join(root, 'src', 'app.css'), '@theme { --color-amber-300: invalid; }');
    expect(() => inspectRepository(root)).toThrow(/malformed/i);
    unlinkSync(join(root, 'src', 'app.css'));
    expect(() => inspectRepository(root)).toThrow();
  });
});
