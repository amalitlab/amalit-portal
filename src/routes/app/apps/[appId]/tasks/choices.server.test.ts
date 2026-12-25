/** portal#1392 (Rook's optional §10 pin on #1388): the task picker's offset is validated before any task read. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_TASKS_APP_QUERY } from '$lib/server/queries';
import { GET } from './choices/+server';

const app = { id: 'app', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null };
const request = vi.fn(async (q: string) => (q === AGENT_TASKS_APP_QUERY ? { app } : { agentTasks: [] }));
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
beforeEach(() => { request.mockClear(); });
const get = (query: string) => GET({ locals: { token: 't' }, params: { appId: 'app' }, url: new URL(`http://localhost/choices?${query}`) } as never);
const taskReads = () => request.mock.calls.filter(([q]) => q !== AGENT_TASKS_APP_QUERY);

describe('task picker offset validation', () => {
  it.each(['-1', '1.5', 'abc', '9007199254740992'])('refuses offset=%s with 400 before reading tasks', async (offset) => {
    await expect(get(`offset=${offset}`)).rejects.toMatchObject({ status: 400 });
    expect(taskReads()).toEqual([]);
  });
  it.each([['offset=0', 0], ['offset=200', 200], ['', 0]] as const)('control: %s reads the page at that offset', async (query, offset) => {
    expect(await (await get(query)).json()).toEqual({ kind: 'ok', value: { items: [], hasMore: false } });
    expect(taskReads()).toEqual([[expect.any(String), { appRef: 'app', offset }]]);
  });
});

// portal#3340 (hadron-server#603): the picker's header sort goes to the server, so "Load more" continues the
// whole list in the reader's order. Red on main: `sort` was never read or sent, and the picker sorted what it held.
describe('task picker sort (portal#3340)', () => {
  const readVars = () => (taskReads()[0] as unknown[])[1] as Record<string, unknown>;
  it('sends no sort when the reader chose none', async () => {
    await get('offset=0');
    expect(readVars()).not.toHaveProperty('sort');
  });
  it.each([['title', 'asc', 'title'], ['status', 'desc', 'status']])('column %s (%s) is the server field %s', async (column, dir, field) => {
    await get(`offset=200&sort=${column}&dir=${dir}`);
    expect(readVars()).toMatchObject({ appRef: 'app', offset: 200, sort: [{ field, direction: dir }] });
  });
  it('Handle is computed in the portal, so it is not sent', async () => {
    await get('sort=handle&dir=asc');
    expect(readVars()).not.toHaveProperty('sort');
  });
  it('the reference picker reads in the same order', async () => {
    await get('ended=1&sort=title&dir=desc');
    expect(readVars()).toMatchObject({ sort: [{ field: 'title', direction: 'desc' }] });
  });
});
