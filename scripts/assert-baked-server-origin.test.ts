import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bakedServerOriginProblem } from './assert-baked-server-origin.mjs';

/**
 * The image built for another hadron-server bakes that server's origin into the
 * CSP `connect-src` (svelte.config.js), so a build that did NOT take the origin
 * must fail loudly instead of shipping a portal whose browser cannot reach its
 * own server. These pin the check the Dockerfile runs right after `vite build`.
 */

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

/** A build/server tree whose chunk carries the given connect-src directive. */
function buildWith(connectSrc: string): string {
  const root = mkdtempSync(join(tmpdir(), 'baked-origin-'));
  dirs.push(root);
  mkdirSync(join(root, 'chunks'), { recursive: true });
  writeFileSync(
    join(root, 'chunks', 'index-abc.js'),
    `const csp = {"script-src": ["self"], "connect-src": [${connectSrc}], "font-src": ["self"]};`,
  );
  return root;
}

describe('bakedServerOriginProblem', () => {
  it('accepts a build whose connect-src carries the origin', () => {
    const dir = buildWith('"self", "https://api.example.test"');
    expect(bakedServerOriginProblem('https://api.example.test', dir)).toBeNull();
  });

  it('compares the bare origin: a trailing slash or a path on the input does not matter', () => {
    const dir = buildWith('"self", "https://api.example.test"');
    expect(bakedServerOriginProblem('https://api.example.test/', dir)).toBeNull();
    expect(bakedServerOriginProblem('https://api.example.test/graphql?x=1', dir)).toBeNull();
  });

  it('refuses a build that baked a different origin (the default build, say)', () => {
    const dir = buildWith('"self", "https://srv.other.test"');
    expect(bakedServerOriginProblem('https://api.example.test', dir)).toMatch(/api\.example\.test/);
  });

  it('refuses a build that baked the localhost fallback', () => {
    const dir = buildWith('"self", "http://localhost:4000"');
    expect(bakedServerOriginProblem('https://api.example.test', dir)).not.toBeNull();
  });

  it('refuses a prefix match: https://api.example.test must not satisfy https://api.example.test.evil', () => {
    const dir = buildWith('"self", "https://api.example.test.evil"');
    expect(bakedServerOriginProblem('https://api.example.test', dir)).not.toBeNull();
  });

  it('refuses when the origin only appears outside connect-src', () => {
    const root = mkdtempSync(join(tmpdir(), 'baked-origin-'));
    dirs.push(root);
    writeFileSync(join(root, 'a.js'), 'const x = "https://api.example.test"; const csp = {"connect-src": ["self"]};');
    expect(bakedServerOriginProblem('https://api.example.test', root)).not.toBeNull();
  });

  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['not a URL', 'api.example.test'],
  ])('refuses an address that is %s', (_what, value) => {
    const dir = buildWith('"self", "https://api.example.test"');
    expect(bakedServerOriginProblem(value, dir)).toMatch(/PUBLIC_SERVER_URL/);
  });

  it('refuses a build directory with no server output', () => {
    expect(bakedServerOriginProblem('https://api.example.test', join(tmpdir(), 'no-such-dir-xyz'))).toMatch(/build/i);
  });
});
