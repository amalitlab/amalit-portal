/**
 * portal#1961 (amalit-server#3951, hrn:node:hadronmemory.com:specs:cor:dmo:050:09): an Agent's manager chooses which attached memories
 * the chatbot answers from. The mark is `AgentMemoryItem.retrieval`; the row toggle sends `updateAgentMemoryRole(retrieval:)` with no
 * `role` (omitted keeps the role), and the existing role form still sends `role`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'graphql';
import { AGENT_MEMORY_ITEMS_PAGE_QUERY } from '$lib/server/access-list-pages';
import { UPDATE_AGENT_MEMORY_ROLE_MUTATION } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));
beforeEach(() => { mockRequest.mockReset(); });

function ev(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return { params: { id: 'agent-1' }, locals: { token: 't' }, request: { formData: async () => fd } } as never;
}
const run = async (fields: Record<string, string>) => {
  const { actions } = await import('./+page.server');
  return (actions as Record<string, (e: never) => Promise<unknown>>).setMemoryRetrieval!(ev(fields));
};
const gqlError = (message: string, code: string) => Object.assign(new Error(message), { response: { errors: [{ message, extensions: { code } }] } });

describe('the documents carry the mark (#1961)', () => {
  it('reads retrieval on each memory item, on the items page and on the Agent a write answers with', () => {
    expect(AGENT_MEMORY_ITEMS_PAGE_QUERY).toMatch(/items\s*\{[^}]*\bretrieval\b/);
    expect(UPDATE_AGENT_MEMORY_ROLE_MUTATION).toMatch(/memoryItems\s*\{[^}]*\bretrieval\b/);
  });
  it('makes role optional on updateAgentMemoryRole and sends retrieval', () => {
    const op = parse(UPDATE_AGENT_MEMORY_ROLE_MUTATION).definitions.find((d) => d.kind === 'OperationDefinition') as never as {
      variableDefinitions: { variable: { name: { value: string } }; type: { kind: string } }[];
    };
    const vars = Object.fromEntries(op.variableDefinitions.map((v) => [v.variable.name.value, v.type.kind]));
    expect(vars.role).toBe('NamedType');
    expect(vars.retrieval).toBe('NamedType');
    expect(UPDATE_AGENT_MEMORY_ROLE_MUTATION).toMatch(/updateAgentMemoryRole\(agentRef: \$agentRef, memoryRef: \$memoryRef, role: \$role, retrieval: \$retrieval\)/);
  });
});

describe('?/setMemoryRetrieval (#1961)', () => {
  it('sets the mark: retrieval true and no role at all', async () => {
    mockRequest.mockResolvedValue({ updateAgentMemoryRole: { id: 'agent-1' } });
    const r = await run({ memoryId: 'mem-1', retrieval: 'true' });
    expect(mockRequest).toHaveBeenCalledTimes(1);
    const [doc, vars] = mockRequest.mock.calls[0]!;
    expect(doc).toBe(UPDATE_AGENT_MEMORY_ROLE_MUTATION);
    expect(vars).toEqual({ agentRef: 'agent-1', memoryRef: 'mem-1', retrieval: true });
    expect(vars).not.toHaveProperty('role');
    expect(r).toMatchObject({ retrievalSaved: { memoryId: 'mem-1', retrieval: true } });
  });
  it('clears the mark: retrieval false, still no role', async () => {
    mockRequest.mockResolvedValue({ updateAgentMemoryRole: { id: 'agent-1' } });
    const r = await run({ memoryId: 'mem-1', retrieval: 'false' });
    expect(mockRequest.mock.calls[0]![1]).toEqual({ agentRef: 'agent-1', memoryRef: 'mem-1', retrieval: false });
    expect(r).toMatchObject({ retrievalSaved: { memoryId: 'mem-1', retrieval: false } });
  });
  it('shows a refusal as the server sent it, for that memory', async () => {
    mockRequest.mockRejectedValue(gqlError('You cannot change this Agent’s memories.', 'FORBIDDEN'));
    const r = await run({ memoryId: 'mem-1', retrieval: 'true' });
    expect(r).toMatchObject({ status: 403, data: { retrievalError: 'You cannot change this Agent’s memories.', retrievalMemoryId: 'mem-1' } });
  });
  it.each([
    ['no memory', { retrieval: 'true' }],
    ['no value', { memoryId: 'mem-1' }],
    ['a value that is neither true nor false', { memoryId: 'mem-1', retrieval: 'maybe' }],
  ])('sends nothing for %s', async (_n, fields) => {
    const r = await run(fields as Record<string, string>);
    expect(r).toMatchObject({ status: 400 });
    expect(mockRequest).not.toHaveBeenCalled();
  });
  it('the role action still sends the role it was given', async () => {
    mockRequest.mockResolvedValue({ updateAgentMemoryRole: { id: 'agent-1' } });
    const { actions } = await import('./+page.server');
    await (actions as Record<string, (e: never) => Promise<unknown>>).updateMemoryRole!(ev({ _kind: 'updateMemoryRole', memoryId: 'mem-1', role: 'read-write' }));
    expect(mockRequest.mock.calls[0]![1]).toEqual({ agentRef: 'agent-1', memoryRef: 'mem-1', role: 'read-write' });
  });
});
