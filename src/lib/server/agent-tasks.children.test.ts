/** portal#3826 — the Sub tasks table's read: direct children, paged and filtered by the server over the whole set. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphQLClient } from 'graphql-request';
import { loadChildrenPage } from './agent-tasks';
import { AGENT_TASK_CHILDREN_QUERY } from './queries';

const request = vi.fn();
const client = { request } as unknown as GraphQLClient;
const gqlError = (code: string) => ({ response: { errors: [{ message: code, extensions: { code } }] } });
const child = (n: number, parent = 'T') => ({ id: `c${n}`, handle: `AT48.${n}`, parentTaskId: parent });
const pageOf = (items: unknown[], total = items.length, hasMore = false) => ({ agentTasksPage: { items, total, hasMore } });

beforeEach(() => { request.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

describe('loadChildrenPage', () => {
  it('reads the direct children of the task, 10 at a time, oldest first, with no roots-only narrowing', async () => {
    request.mockResolvedValueOnce(pageOf([child(1)], 18, true));
    await loadChildrenPage(client, 'app-1', 'T');
    expect(request).toHaveBeenCalledWith(AGENT_TASK_CHILDREN_QUERY, { appRef: 'app-1', parentTaskRef: 'T', limit: 10, offset: 0 });
    expect(AGENT_TASK_CHILDREN_QUERY).toContain('parentTaskRef: $parentTaskRef');
    expect(AGENT_TASK_CHILDREN_QUERY).toContain('rootsOnly: false');
    expect(AGENT_TASK_CHILDREN_QUERY).toContain('{ field: createdAt, direction: asc }');
  });

  it('reports the server’s total and hasMore, never a guess from the row count', async () => {
    request.mockResolvedValueOnce(pageOf([child(1), child(2)], 18, true));
    expect(await loadChildrenPage(client, 'app-1', 'T')).toMatchObject({ kind: 'ok', value: { total: 18, hasMore: true, offset: 0, pageSize: 10 } });
  });

  it('sends the trimmed search and the offset, and leaves text out when blank', async () => {
    request.mockResolvedValueOnce(pageOf([]));
    await loadChildrenPage(client, 'app-1', 'T', { text: '  merge ', offset: 10 });
    expect(request.mock.calls[0][1]).toMatchObject({ text: 'merge', offset: 10 });
    request.mockResolvedValueOnce(pageOf([]));
    await loadChildrenPage(client, 'app-1', 'T', { text: '   ' });
    expect(request.mock.calls[1][1]).not.toHaveProperty('text');
  });

  it('a row that is not a child of this task fails the read, never shows', async () => {
    request.mockResolvedValueOnce(pageOf([child(1), child(2, 'OTHER')], 2));
    expect(await loadChildrenPage(client, 'app-1', 'T')).toEqual({ kind: 'failed' });
  });

  it('a page longer than the page size fails the read', async () => {
    request.mockResolvedValueOnce(pageOf(Array.from({ length: 11 }, (_, i) => child(i)), 11));
    expect(await loadChildrenPage(client, 'app-1', 'T')).toEqual({ kind: 'failed' });
  });

  it('a refused search says so; a refused App is not-participant; any other failure is failed', async () => {
    request.mockRejectedValueOnce(gqlError('BAD_USER_INPUT'));
    expect(await loadChildrenPage(client, 'app-1', 'T', { text: 'x' })).toEqual({ kind: 'invalid-search' });
    request.mockRejectedValueOnce(gqlError('APP_NOT_FOUND'));
    expect(await loadChildrenPage(client, 'app-1', 'T')).toEqual({ kind: 'not-participant' });
    request.mockRejectedValueOnce(new Error('boom'));
    expect(await loadChildrenPage(client, 'app-1', 'T')).toEqual({ kind: 'failed' });
  });
});
