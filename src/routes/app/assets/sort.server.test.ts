/**
 * portal#3340 — Files asks the server for its order (hadron-server#603), so the 500-row window is the true first
 * 500 of the whole list in the reader's order, not the 500 newest re-sorted in the browser.
 *
 * Red on main: `sort` was never sent.
 */
import { buildSchema, parse, validate } from 'graphql';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ASSETS_QUERY, MEMORY_ASSETS_QUERY } from '$lib/server/assetQueries';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
beforeEach(() => { request.mockReset(); request.mockResolvedValue({ assets: { items: [], total: 0 } }); });

async function load(search = '') {
  const { load: run } = await import('./+page.server');
  return (await run({ url: new URL(`http://x/app/assets${search}`), locals: { token: 't' }, parent: async () => ({ activeOrgId: 'org-1' }), depends: vi.fn() } as never)) as Record<string, unknown>;
}
const vars = () => request.mock.calls.filter((c) => c[0] === ASSETS_QUERY).at(-1)![1] as Record<string, unknown>;

describe('Files sort (portal#3340)', () => {
  it('sends no sort when the reader chose none', async () => {
    await load();
    expect(vars()).not.toHaveProperty('sort');
  });
  it.each([['filename', 'asc', 'filename'], ['mimeType', 'desc', 'mimeType'], ['size', 'desc', 'sizeBytes'], ['scanStatus', 'asc', 'scanStatus'], ['uploaded', 'asc', 'uploadedAt']])('column %s (%s) is the server field %s', async (column, dir, field) => {
    await load(`?sort=${column}&dir=${dir}`);
    expect(vars()).toMatchObject({ sort: [{ field, direction: dir }] });
  });
  it('a column the server cannot sort (Memory, Uploader) is not sent', async () => {
    for (const column of ['memory', 'uploader', 'nonsense']) {
      await load(`?sort=${column}&dir=asc`);
      expect(vars()).not.toHaveProperty('sort');
    }
  });
  it('every page of the window is read in the same order', async () => {
    request.mockImplementation(async (_q: string, v: Record<string, unknown>) => ({ assets: { items: Array.from({ length: 200 }, (_, i) => ({ id: `a${v.offset}-${i}`, uploadedBy: null })), total: 450 } }));
    await load('?sort=filename&dir=asc');
    const reads = request.mock.calls.filter((c) => c[0] === ASSETS_QUERY).map((c) => c[1]);
    expect(reads.length).toBeGreaterThan(1);
    for (const r of reads) expect(r).toMatchObject({ sort: [{ field: 'filename', direction: 'asc' }] });
  });
  it('hands the page the sort it served', async () => {
    expect(await load('?sort=size&dir=desc')).toMatchObject({ sort: { id: 'size', desc: true } });
    expect(await load()).toMatchObject({ sort: null });
  });
  it('declares $sort on both reads and validates against the committed schema snapshot', () => {
    const schema = buildSchema(readFileSync('schema/schema.graphql', 'utf8'));
    for (const q of [ASSETS_QUERY, MEMORY_ASSETS_QUERY]) {
      expect(q).toMatch(/\$sort:\s*\[AssetSortInput!\]/);
      expect(validate(schema, parse(q))).toEqual([]);
    }
  });
});
