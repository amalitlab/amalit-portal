/**
 * portal#3340 — the task board asks the server for its order (hadron-server#603), so page 1 is the true first
 * page of the whole list, not the first page of the server's order re-sorted in the browser.
 *
 * Red on main: the board sent no `sort`, the server answered newest CREATED first, and the browser re-sorted
 * that page by Updated.
 */
import { buildSchema, parse, validate } from 'graphql';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_TASKS_APP_QUERY, AGENT_TASKS_BOARD_QUERY } from '$lib/server/queries';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
const app = { id: 'app-1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null };

beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (q: string) => (q === AGENT_TASKS_APP_QUERY ? { app } : { agentTasksPage: { items: [], total: 0, hasMore: false } }));
});

async function load(search = '') {
  const { load: run } = await import('./+page.server');
  return (await run({
    params: { appId: 'app-1' }, parent: async () => ({}),
    locals: { token: 'tok', user: { id: 'u1' }, impersonation: null },
    url: new URL(`http://localhost/app/apps/app-1/tasks${search}`),
  } as never)) as Record<string, unknown>;
}
const boardVars = () => request.mock.calls.filter((c) => c[0] === AGENT_TASKS_BOARD_QUERY).at(-1)![1] as Record<string, unknown>;

describe('task board sort (portal#3340)', () => {
  it('sends its default, updated newest first, explicitly', async () => {
    await load();
    expect(boardVars().sort).toEqual([{ field: 'updatedAt', direction: 'desc' }]);
  });

  it.each([
    ['status', 'asc', 'status'], ['title', 'desc', 'title'], ['startBy', 'asc', 'startBy'],
    ['finishBy', 'desc', 'finishBy'], ['updated', 'asc', 'updatedAt'], ['created', 'desc', 'createdAt'],
  ])('column %s (%s) is the server field %s', async (column, dir, field) => {
    await load(`?sort=${column}&dir=${dir}`);
    expect(boardVars().sort).toEqual([{ field, direction: dir }]);
  });

  it('keeps the filters and the page offset next to the sort', async () => {
    // 120 tasks: page 3 exists (a page past the last redirects to the last one).
    request.mockImplementation(async (q: string) => (q === AGENT_TASKS_APP_QUERY ? { app } : { agentTasksPage: { items: [], total: 120, hasMore: false } }));
    await load('?status=all&sort=title&dir=asc&page=3');
    expect(boardVars()).toMatchObject({ offset: 100, sort: [{ field: 'title', direction: 'asc' }] });
  });

  it('a column the server cannot sort is not sent: the default stands and the browser sorts the page', async () => {
    for (const column of ['priority', 'blocked', 'project', 'owner', 'assignee', 'tags', 'id', 'nonsense']) {
      await load(`?sort=${column}&dir=asc`);
      expect(boardVars().sort).toEqual([{ field: 'updatedAt', direction: 'desc' }]);
    }
  });

  it('hands the page the sort it served, so the header shows it', async () => {
    expect(await load('?sort=title&dir=asc')).toMatchObject({ sort: { id: 'title', desc: false } });
    expect(await load()).toMatchObject({ sort: { id: 'updated', desc: true } });
  });

  it('declares $sort and validates against the committed schema snapshot', () => {
    expect(AGENT_TASKS_BOARD_QUERY).toMatch(/\$sort:\s*\[AgentTaskSortInput!\]/);
    expect(AGENT_TASKS_BOARD_QUERY).toMatch(/sort:\s*\$sort/);
    expect(validate(buildSchema(readFileSync('schema/schema.graphql', 'utf8')), parse(AGENT_TASKS_BOARD_QUERY))).toEqual([]);
  });
});
