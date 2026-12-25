/**
 * portal#3340 — the memory Assets tab asks the server for its order (hadron-server#603), so the 500-row window is
 * the true first 500 of the memory's files in the reader's order.
 *
 * Red on main: `sort` was never sent.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
beforeEach(() => { request.mockReset(); request.mockResolvedValue({ memoryAssets: { assets: [], total: 0, hasMore: false } }); });

async function load(search = '') {
  const { load: run } = await import('./+page.server');
  return (await run({ params: { id: 'mem-1' }, locals: { token: 't' }, depends: vi.fn(), url: new URL(`http://x/app/memories/mem-1/assets${search}`) } as never)) as Record<string, unknown>;
}
const vars = () => request.mock.calls.at(-1)![1] as Record<string, unknown>;

describe('memory Assets sort (portal#3340)', () => {
  it('sends no sort when the reader chose none', async () => {
    await load();
    expect(vars()).not.toHaveProperty('sort');
  });
  it.each([['filename', 'asc', 'filename'], ['size', 'desc', 'sizeBytes'], ['uploaded', 'asc', 'uploadedAt']])('column %s (%s) is the server field %s', async (column, dir, field) => {
    await load(`?sort=${column}&dir=${dir}`);
    expect(vars()).toMatchObject({ memoryRef: 'mem-1', skip: 0, count: 500, sort: [{ field, direction: dir }] });
  });
  it('a column the server cannot sort (Uploader) is not sent', async () => {
    await load('?sort=uploader&dir=asc');
    expect(vars()).not.toHaveProperty('sort');
  });
  it('hands the page the sort it served', async () => {
    expect(await load('?sort=filename&dir=desc')).toMatchObject({ sort: { id: 'filename', desc: true } });
  });
});
