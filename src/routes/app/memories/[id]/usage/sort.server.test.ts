/**
 * portal#3340 — the memory Usage tab asks the server for its order (hadron-server#603, #7485), so the 200 rows it
 * loads are the true first 200 of the whole list in the reader's order.
 *
 * Red on main: the loader sent no `sort`; the grid sorted the 200 newest rows in the browser.
 */
import { buildSchema, parse, validate } from 'graphql';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { USAGE_EVENTS_QUERY } from '$lib/server/queries';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
beforeEach(() => { request.mockReset(); request.mockResolvedValue({ usageEvents: [] }); });

async function load(search = '') {
  const { load: run } = await import('./+page.server');
  return (await run({ params: { id: 'mem-1' }, locals: { token: 'tok' }, url: new URL(`http://localhost/app/memories/mem-1/usage${search}`) } as never)) as Record<string, unknown>;
}
const vars = () => request.mock.calls.at(-1)![1] as Record<string, unknown>;

describe('Usage tab sort (portal#3340)', () => {
  it('sends no sort when the reader chose none, so the server keeps newest first', async () => {
    await load();
    expect(vars()).not.toHaveProperty('sort');
  });

  it.each([['createdAt', 'desc', 'createdAt'], ['type', 'asc', 'type'], ['model', 'desc', 'model']])('column %s (%s) is the server field %s', async (column, dir, field) => {
    await load(`?sort=${column}&dir=${dir}`);
    expect(vars()).toMatchObject({ memoryRef: 'mem-1', sort: [{ field, direction: dir }] });
  });

  it('a computed or joined column (Node, Tokens) is not sent', async () => {
    for (const column of ['nodeLoc', 'tokens', 'nonsense']) {
      await load(`?sort=${column}&dir=asc`);
      expect(vars()).not.toHaveProperty('sort');
    }
  });

  it('hands the page the sort it served', async () => {
    expect(await load('?sort=model&dir=asc')).toMatchObject({ sort: { id: 'model', desc: false } });
    expect(await load()).toMatchObject({ sort: null });
  });

  it('declares $sort and validates against the committed schema snapshot', () => {
    expect(USAGE_EVENTS_QUERY).toMatch(/\$sort:\s*\[UsageEventSortInput!\]/);
    expect(validate(buildSchema(readFileSync('schema/schema.graphql', 'utf8')), parse(USAGE_EVENTS_QUERY))).toEqual([]);
  });
});
