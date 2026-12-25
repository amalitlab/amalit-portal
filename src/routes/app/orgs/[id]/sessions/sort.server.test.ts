/**
 * portal#3340 — the org Sessions list asks the server for its order (hadron-server#603, #7322), so the 200 rows of a
 * page are the true rows of the whole list in the reader's order, and page 2 continues page 1 in that order.
 *
 * Red on main: the loader sent no `sort`; the grid sorted the newest 200 sessions in the browser.
 */
import { buildSchema, parse, validate } from 'graphql';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_CHROME_QUERY, SESSIONS_QUERY } from '$lib/server/queries';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: async () => {} }));
beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (q: string) => (q === ORG_CHROME_QUERY ? { organization: { id: 'org-1', name: 'Acme' } } : { sessions: [] }));
});

async function load(search = '') {
  const { load: run } = await import('./+page.server');
  return (await run({ params: { id: 'org-1' }, parent: async () => ({}), locals: { token: 'tok' }, url: new URL(`http://localhost/app/orgs/org-1/sessions${search}`) } as never)) as Record<string, unknown>;
}
const vars = () => request.mock.calls.filter((c) => c[0] === SESSIONS_QUERY).at(-1)![1] as Record<string, unknown>;

describe('Sessions sort (portal#3340)', () => {
  it('sends no sort when the reader chose none, so the server keeps newest first', async () => {
    await load();
    expect(vars()).not.toHaveProperty('sort');
  });

  it.each([['startedAt', 'asc', 'startedAt'], ['type', 'desc', 'type'], ['turnCount', 'desc', 'turnCount'], ['errorCount', 'asc', 'errorCount']])('column %s (%s) is the server field %s', async (column, dir, field) => {
    await load(`?sort=${column}&dir=${dir}`);
    expect(vars().sort).toEqual([{ field, direction: dir }]);
  });

  it('page 2 asks for the next 200 in the same order', async () => {
    await load('?sort=type&dir=asc&page=2');
    expect(vars()).toMatchObject({ offset: 200, sort: [{ field: 'type', direction: 'asc' }] });
  });

  it('a computed or joined column (Summary, Worker, Model, Duration, Tokens) is not sent', async () => {
    for (const column of ['summary', 'worker', 'llmModel', 'duration', 'tokens', 'nonsense']) {
      await load(`?sort=${column}&dir=asc`);
      expect(vars()).not.toHaveProperty('sort');
    }
  });

  it('hands the page the sort it served', async () => {
    expect(await load('?sort=type&dir=desc')).toMatchObject({ sort: { id: 'type', desc: true } });
    expect(await load()).toMatchObject({ sort: null });
  });

  it('declares $sort and validates against the committed schema snapshot', () => {
    expect(SESSIONS_QUERY).toMatch(/\$sort:\s*\[SessionSortInput!\]/);
    expect(validate(buildSchema(readFileSync('schema/schema.graphql', 'utf8')), parse(SESSIONS_QUERY))).toEqual([]);
  });
});
