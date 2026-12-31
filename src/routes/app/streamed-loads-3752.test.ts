/**
 * portal#3752: a /app page whose load returns a streamed promise is answered without the status kit rendered, so a suspended
 * person got HTTP 200 on it. What decides it is whether that load can reach its return with a refused credential. This list
 * is every page that consumes a streamed load (`{#await data.…}`), with how each one answers 403; a page that streams and is
 * not listed fails here, so its author has to decide.
 *   'parent'   the load awaits the app layout (`parent()`), which re-throws the layout's 403 before anything streams.
 *   'own-read' an awaited read of the credential comes first and its refusal is not swallowed, so the load throws before it streams.
 * Not seen here: a stream consumed inside a child component rather than the page file. Known: `apps/[appId]/tasks/new` (its first
 * awaited read is the credential's, 'own-read'), and `memories/[id]/nodes/[nodeId]/revisions/[revisionId]` (same).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const APP = join(process.cwd(), 'src/routes/app');

const STREAMING_PAGES: Record<string, 'parent' | 'own-read'> = {
  'account': 'parent',
  'dashboard': 'parent',
  'memories/[id]/nodes/[nodeId]': 'parent',
  'apps/[appId]/grants': 'own-read',
};

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

describe('pages that stream from their load answer the same status for a suspended person (#3752)', () => {
  const found = walk(APP)
    .filter((f) => f.endsWith('/+page.svelte') && /\{#await\s+data\./.test(readFileSync(f, 'utf8')))
    .map((f) => relative(APP, join(f, '..')))
    .sort();

  it('lists every page that streams, and nothing else', () => {
    expect(found).toEqual(Object.keys(STREAMING_PAGES).sort());
  });

  it.each(Object.entries(STREAMING_PAGES).filter(([, how]) => how === 'parent'))('%s awaits the layout', (dir) => {
    const src = readFileSync(join(APP, dir, '+page.server.ts'), 'utf8');
    expect(src).toMatch(/\bawait parent\(\)|parent\(\),\s*\n/);
  });
});
