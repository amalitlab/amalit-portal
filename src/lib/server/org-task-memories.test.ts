/**
 * portal#3343 — the Task Nodes list and download leave out an Agent system
 * memory the caller cannot read. The server's answer decides.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError } from 'graphql-request';
import { ORG_SYSTEM_MEMORY_IDS_QUERY, SELF_CAN_READ_QUERY } from '$lib/server/queries';
import { orgTaskMemoryIds } from './org-task-memories';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/org-detail', () => ({
  loadOrgDetail: async () => ({ id: 'org-1', memories: [{ id: 'mem-1' }] }),
}));

beforeEach(() => {
  mockRequest.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const refusal = (extensions: Record<string, unknown>) =>
  new ClientError({ status: 200, errors: [{ message: 'no', extensions }] } as never, { query: 'q' });

type Answer = boolean | Error;

/** `effectiveAccess` as the server dispatches it: only a `hrn:mem:` URN names a
 *  memory; a bare id is read as an AI service config and is NOT_FOUND. */
function server(system: Record<string, Answer>) {
  mockRequest.mockImplementation(async (query: string, vars: Record<string, string>) => {
    if (query === ORG_SYSTEM_MEMORY_IDS_QUERY) {
      const items = Object.keys(system).map((id) => ({ id, appId: null, urn: `hrn:mem:acme.com:${id}` }));
      return { memories: { items, total: items.length } };
    }
    if (query === SELF_CAN_READ_QUERY) {
      const id = vars.resource.startsWith('hrn:mem:') ? vars.resource.split(':').at(-1)! : '';
      const answer = system[id] ?? refusal({ code: 'NOT_FOUND', subject: 'resource' });
      if (vars.user !== 'user-1') throw refusal({ code: 'NOT_FOUND', subject: 'user' });
      if (answer instanceof Error) throw answer;
      return { effectiveAccess: { canRead: answer } };
    }
    throw new Error('unexpected query');
  });
}

const run = (userId: string | null = 'user-1') => orgTaskMemoryIds('tok', userId, 'org-1', 'query Org { x }');

describe('orgTaskMemoryIds, readability of system memories (#3343)', () => {
  it('keeps the system memories the caller can read, asking by URN', async () => {
    server({ 'sys-a': true, 'sys-b': true });
    expect(await run()).toMatchObject({ ids: ['mem-1', 'sys-a', 'sys-b'], systemFailed: false });
    expect(mockRequest).toHaveBeenCalledWith(SELF_CAN_READ_QUERY, { user: 'user-1', resource: 'hrn:mem:acme.com:sys-a' });
  });

  it('leaves out canRead false, and that is not a failure', async () => {
    server({ 'sys-a': false, 'sys-b': true });
    expect(await run()).toMatchObject({ ids: ['mem-1', 'sys-b'], systemFailed: false });
  });

  it('leaves out NOT_FOUND about the resource, and that is not a failure', async () => {
    server({ 'sys-a': refusal({ code: 'NOT_FOUND', subject: 'resource' }), 'sys-b': true });
    expect(await run()).toMatchObject({ ids: ['mem-1', 'sys-b'], systemFailed: false });
  });

  it.each([
    ['NOT_FOUND about the user', refusal({ code: 'NOT_FOUND', subject: 'user' })],
    ['NOT_FOUND with no subject', refusal({ code: 'NOT_FOUND' })],
    ['FORBIDDEN', refusal({ code: 'FORBIDDEN', subject: 'resource' })],
    ['a transport error', new Error('socket hang up')],
  ])('reports %s as a failed check and keeps the others', async (_, error) => {
    server({ 'sys-a': error, 'sys-b': true });
    expect(await run()).toMatchObject({ ids: ['mem-1', 'sys-b'], systemFailed: true });
  });

  it('with no user id, keeps no system memory and reports a failed check', async () => {
    server({ 'sys-a': true });
    expect(await run(null)).toMatchObject({ ids: ['mem-1'], systemFailed: true });
  });

  // #3365: page overlap can repeat a row in the system list.
  it('checks an id listed twice once, and scopes it once', async () => {
    const row = { id: 'sys-a', appId: null, urn: 'hrn:mem:acme.com:sys-a' };
    mockRequest.mockImplementation(async (query: string) => {
      if (query === ORG_SYSTEM_MEMORY_IDS_QUERY) return { memories: { items: [row, row], total: 2 } };
      return { effectiveAccess: { canRead: true } };
    });
    expect((await run()).ids).toEqual(['mem-1', 'sys-a']);
    expect(mockRequest.mock.calls.filter(([q]) => q === SELF_CAN_READ_QUERY)).toHaveLength(1);
  });
});
