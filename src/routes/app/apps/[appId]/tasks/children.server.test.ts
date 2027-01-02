/** portal#3826 — the Sub tasks table's page endpoint: the real query against the schema, the guards, and failures that stay failures. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { graphql, buildSchema } from 'graphql';
import { readFileSync } from 'node:fs';
import { AGENT_TASKS_APP_QUERY, AGENT_TASK_CHILDREN_QUERY, AGENT_TASK_REF_QUERY } from '$lib/server/queries';
import { GET } from './[taskId]/children/+server';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
const app = { id: 'app', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null };
const schema = buildSchema(readFileSync('schema/schema.graphql', 'utf8'));
const child = (i: number) => ({ id: `c${i}`, handle: `AT1.${i}`, parentTaskId: 'canonical', title: `Child ${i}`, status: 'PENDING', isProject: false, queued: false, waitingOnChildren: false, priority: 1, blocked: false, overdue: false, tags: [], createdAt: '2027-01-01T09:00:00Z', updatedAt: null, owner: { id: 'u1', kind: 'USER', name: 'Holger', urn: null }, assignee: null, source: null, startBy: null, finishBy: null });
const event = (query = 'offset=0&q=') => ({ locals: { token: 'viewer' }, params: { appId: 'app', taskId: 'AT1' }, url: new URL(`http://localhost/children?${query}`) }) as never;

beforeEach(() => {
  request.mockReset().mockImplementation(async (doc: string) => {
    if (doc === AGENT_TASKS_APP_QUERY) return { app };
    if (doc === AGENT_TASK_REF_QUERY) return { agentTask: { id: 'canonical', appId: app.id } };
    throw new Error('unexpected query');
  });
});

describe('children page endpoint (portal#3826)', () => {
  it('sends a query the real schema accepts, with the parent, the search, 10 rows and the offset', async () => {
    const seen: Record<string, unknown>[] = [];
    request.mockImplementation(async (doc: string, vars: Record<string, unknown>) => {
      if (doc === AGENT_TASKS_APP_QUERY) return { app };
      if (doc === AGENT_TASK_REF_QUERY) return { agentTask: { id: 'canonical', appId: app.id } };
      const result = await graphql({ schema, source: doc, variableValues: vars, rootValue: {
        agentTasksPage: (args: Record<string, unknown>) => { seen.push(args); return { items: [child(11)], total: 18, hasMore: false }; },
      } });
      expect(result.errors).toBeUndefined();
      return result.data;
    });
    const response = await GET(event('offset=10&q=merge'));
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({ kind: 'ok', value: { total: 18, offset: 10, pageSize: 10, text: 'merge', items: [{ id: 'c11' }] } });
    expect(seen).toEqual([expect.objectContaining({ appRef: 'app', parentTaskRef: 'canonical', text: 'merge', limit: 10, offset: 10, rootsOnly: false })]);
  });

  it.each(['offset=-1', 'offset=1.5', 'offset=2147483648', `offset=0&q=${'x'.repeat(201)}`])('refuses %s before any read of the children', async (query) => {
    await expect(GET(event(query))).rejects.toMatchObject({ status: 400 });
    expect(request).not.toHaveBeenCalled();
  });

  it('a failed read is a failed answer, with no diagnostic', async () => {
    request.mockImplementation(async (doc: string) => {
      if (doc === AGENT_TASKS_APP_QUERY) return { app };
      if (doc === AGENT_TASK_REF_QUERY) return { agentTask: { id: 'canonical', appId: app.id } };
      throw new Error('private fault');
    });
    expect(await (await GET(event())).json()).toEqual({ kind: 'failed' });
  });

  it('an App the viewer cannot read is a 404 before any task read', async () => {
    request.mockImplementation(async (doc: string) => (doc === AGENT_TASKS_APP_QUERY ? { app: null } : { agentTask: null }));
    await expect(GET(event())).rejects.toMatchObject({ status: 404 });
    expect(request.mock.calls.some(([doc]) => doc === AGENT_TASK_CHILDREN_QUERY)).toBe(false);
  });
});
