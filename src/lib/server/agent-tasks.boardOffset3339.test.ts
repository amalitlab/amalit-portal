/**
 * portal#3339 — the task board keeps numbered pages on offset against the hadron-server#2753 schema.
 *
 * #2753 added a cursor (`after`, `nextCursor`) to `agentTasksPage` and says it is "never with offset". The board opens
 * "page N" from a link, which a cursor cannot do, so it stays on `limit` + `offset` and sends no cursor. These pins hold
 * that: the query is valid against the committed schema snapshot, it carries no cursor, and every page sends an offset.
 *
 * This slice does NOT deliver "no skip or repeat across pages": offset pages still shift when a task is created.
 */
import { readFileSync } from 'node:fs';
import { buildSchema, parse, validate } from 'graphql';
import type { GraphQLClient } from 'graphql-request';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_TASKS_BOARD_QUERY } from '$lib/server/queries';
import { BOARD_PAGE_SIZE, loadBoard } from './agent-tasks';

const sdl = readFileSync(new URL('../../../schema/schema.graphql', import.meta.url), 'utf8');
const schema = buildSchema(sdl);

const request = vi.fn();
const client = { request } as unknown as GraphQLClient;

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue({ agentTasksPage: { items: [], total: 0, hasMore: false } });
});

describe('the board query against the #2753 schema snapshot', () => {
  it('is a valid operation on the committed schema', () => {
    expect(validate(schema, parse(AGENT_TASKS_BOARD_QUERY))).toEqual([]);
  });

  it('the schema still offers limit and offset on agentTasksPage, and the server still says a cursor is never with offset', () => {
    const field = schema.getQueryType()!.getFields().agentTasksPage;
    const args = new Map(field.args.map((a) => [a.name, a]));
    expect(args.has('limit')).toBe(true);
    expect(args.has('offset')).toBe(true);
    expect(args.has('after')).toBe(true);
    expect(args.get('after')!.description).toMatch(/Never with offset/);
  });

  it('declares and passes limit and offset, and no cursor', () => {
    expect(AGENT_TASKS_BOARD_QUERY).toMatch(/\$limit: Int/);
    expect(AGENT_TASKS_BOARD_QUERY).toMatch(/\$offset: Int/);
    expect(AGENT_TASKS_BOARD_QUERY).toMatch(/limit: \$limit, offset: \$offset/);
    expect(AGENT_TASKS_BOARD_QUERY).not.toMatch(/\bafter\b/);
    expect(AGENT_TASKS_BOARD_QUERY).not.toMatch(/nextCursor/);
  });
});

describe('loadBoard pages by offset only', () => {
  it.each([1, 2, 3, 7])('page %i sends offset (page - 1) * the page size and never a cursor', async (page) => {
    await loadBoard(client, 'app-1', 'all', '', undefined, page);
    const vars = request.mock.calls[0][1] as Record<string, unknown>;
    expect(vars.offset).toBe((page - 1) * BOARD_PAGE_SIZE);
    expect(vars.limit).toBe(BOARD_PAGE_SIZE);
    expect(vars).not.toHaveProperty('after');
  });

  it('sends offset 0 on page 1 rather than leaving it out', async () => {
    await loadBoard(client, 'app-1', 'all');
    expect(request.mock.calls[0][1]).toHaveProperty('offset', 0);
  });

  it('sends no cursor under any filter, search or narrowing', async () => {
    await loadBoard(client, 'app-1', 'ended', ' q ', { overdue: true, tags: ['a'], unresolved: true, owner: 'worker:w1', assignee: 'user:u1' }, 3);
    const vars = request.mock.calls[0][1] as Record<string, unknown>;
    expect(vars).not.toHaveProperty('after');
    expect(vars.offset).toBe(2 * BOARD_PAGE_SIZE);
  });

  it('ignores a nextCursor the server hands back: the result carries the page, the total and hasMore only', async () => {
    request.mockResolvedValueOnce({ agentTasksPage: { items: [], total: 120, hasMore: true, nextCursor: 'opaque' } });
    const r = await loadBoard(client, 'app-1', 'all', '', undefined, 2);
    expect(r).toEqual({ kind: 'ok', value: { tasks: [], total: 120, hasMore: true, page: 2, pageSize: BOARD_PAGE_SIZE } });
  });
});
