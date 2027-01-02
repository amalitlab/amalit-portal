/**
 * portal#3310 (items 5, 6, 8, 9): every other portal writer that reaches the server's reverse-link advice hands it to
 * the page: the edge detail page's rename, the flow page's create and rename, the conversations page's add and rename,
 * and both merges (in the merge result). A failed action shows none, and the action's own result is unchanged (the node editor's partly saved edge save is the exception: it carries the advice of the edges that committed, portal#3810, pinned in `reverse-link-advice-3310.test.ts`).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { answered, EXISTING_EDGE, inRequest, reverseExists, reverseMore, unwrapAnswer } from '$lib/test/link-advice-harness';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: async (doc: string, vars?: unknown) => unwrapAnswer(await mockRequest(doc, vars)) }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));
vi.mock('$lib/server/editor-agent', () => ({ readEditorAgent: async () => ({ kind: 'ok', agent: { id: 'agent-1', organizationId: null }, systemMemoryId: 'mem-1' }) }));

beforeEach(() => {
  mockRequest.mockReset();
});

type Advice = Array<{ code: string; edgeUrn: string | null }>;
const messageOf = (r: unknown) => ((r as { data?: { form?: { message?: unknown } }; form?: { message?: unknown } }).data?.form ?? (r as { form?: { message?: unknown } }).form)?.message as { type: string; text: string; reverseLinks?: Advice } | undefined;
const formData = (fields: Record<string, string | string[]>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const item of Array.isArray(v) ? v : [v]) fd.append(k, item);
  return fd;
};
const ev = (fields: Record<string, string | string[]>, params: Record<string, string>) => ({ request: { formData: async () => formData(fields) }, params, locals: { token: 'tok' } }) as never;


describe('edge detail page: rename (item 5)', () => {
  const run = async (warnings: unknown[]) => {
    mockRequest.mockResolvedValueOnce(answered({ updateEdge: { id: 'e1' } }, warnings));
    const { actions } = await import('./memories/[id]/nodes/[nodeId]/edges/[edgeId]/+page.server');
    return messageOf(await inRequest(() => actions.update(ev({ name: 'uses', description: '', priority: '0', condition: '', data: '' }, { id: 'm', nodeId: 'n', edgeId: 'e1' }))));
  };
  it('a rename that matches an opposite link shows the warning and the link', async () => {
    const m = await run([reverseExists('updateEdge')]);
    expect(m?.type).toBe('success');
    expect(m?.reverseLinks?.[0]).toMatchObject({ code: 'edge.create.reverse-exists', edgeUrn: EXISTING_EDGE });
  });
  it('an unchanged name, or a description-only change, shows none: the result is the same as before', async () => {
    expect(await run([])).toEqual({ type: 'success', text: 'Edge saved.' });
  });
  it('a refused rename shows none (item 9)', async () => {
    mockRequest.mockRejectedValueOnce(new Error('refused'));
    const { actions } = await import('./memories/[id]/nodes/[nodeId]/edges/[edgeId]/+page.server');
    const m = messageOf(await inRequest(() => actions.update(ev({ name: 'uses', description: '', priority: '0', condition: '', data: '' }, { id: 'm', nodeId: 'n', edgeId: 'e1' }))));
    expect(m?.type).toBe('error');
    expect(m?.reverseLinks).toBeUndefined();
  });
});

describe('flow page: create and rename (item 8)', () => {
  const host = { id: 'n1', memoryId: 'mem-1', loc: 'classify', name: 'Classify', data: null, memory: { id: 'mem-1', urn: 'acme.com::flows', name: 'Flows' }, outgoingEdges: [], incomingEdges: [] };
  it('adding an edge shows the warning for a matching opposite link', async () => {
    mockRequest.mockResolvedValueOnce({ node: host });
    mockRequest.mockResolvedValueOnce(answered({ createEdge: { id: 'e-new' } }, [reverseExists('createEdge')]));
    const { actions } = await import('./memories/[id]/nodes/[nodeId]/flow/+page.server');
    const r = await inRequest(() => actions.createEdge(ev({ sourceId: 'n1', targetId: 'n4' }, { id: 'mem-1', nodeId: 'node-1' })));
    expect(r).toMatchObject({ created: true, edgeId: 'e-new' });
    expect(messageOf(r)?.reverseLinks?.[0]).toMatchObject({ edgeUrn: EXISTING_EDGE });
  });
  it('a rename to a matching name shows it; an unchanged name does not', async () => {
    const { actions } = await import('./memories/[id]/nodes/[nodeId]/flow/+page.server');
    mockRequest.mockResolvedValueOnce(answered({ updateEdge: { id: 'e1' } }, [reverseExists('updateEdge'), reverseMore('updateEdge')]));
    const warned = messageOf(await inRequest(() => actions.updateEdge(ev({ edgeId: 'e1', name: 'next.1', priority: '0', condition: '' }, { id: 'mem-1', nodeId: 'node-1' }))));
    expect(warned?.reverseLinks?.map((w) => w.code)).toEqual(['edge.create.reverse-exists', 'edge.create.reverse-more']);
    mockRequest.mockResolvedValueOnce(answered({ updateEdge: { id: 'e1' } }, []));
    expect(messageOf(await inRequest(() => actions.updateEdge(ev({ edgeId: 'e1', name: 'next.1', priority: '0', condition: '' }, { id: 'mem-1', nodeId: 'node-1' }))))).toEqual({ type: 'success', text: 'Edge saved.' });
  });
  it('a failed create shows none (item 9)', async () => {
    mockRequest.mockResolvedValueOnce({ node: host });
    mockRequest.mockRejectedValueOnce(new Error('refused'));
    const { actions } = await import('./memories/[id]/nodes/[nodeId]/flow/+page.server');
    const m = messageOf(await inRequest(() => actions.createEdge(ev({ sourceId: 'n1', targetId: 'n4' }, { id: 'mem-1', nodeId: 'node-1' }))));
    expect(m?.type).toBe('error');
    expect(m?.reverseLinks).toBeUndefined();
  });
});

describe('conversations page: add and rename (item 8)', () => {
  it('adding a rule shows the warning for a matching opposite link', async () => {
    mockRequest.mockResolvedValueOnce(answered({ createEdge: { id: 'e-new' } }, [reverseExists('createEdge')]));
    const { actions } = await import('./agents/[id]/conversations/+page.server');
    const r = await inRequest(() => actions.addEdge(ev({ sourceNodeId: 'n1', targetNodeId: 'n2', name: '→ Setup', condition: 'null', priority: '3', data: '{}' }, { id: 'agent-1' })));
    expect(messageOf(r)?.reverseLinks?.[0]).toMatchObject({ edgeUrn: EXISTING_EDGE });
  });
  it('a rename to a matching name shows it; an unchanged name does not', async () => {
    const { actions } = await import('./agents/[id]/conversations/+page.server');
    const fields = { edgeId: 'e1', name: 'needs profile', priority: '5', condition: 'null', data: '{}' };
    mockRequest.mockResolvedValueOnce(answered({ updateEdge: { id: 'e1' } }, [reverseExists('updateEdge')]));
    expect(messageOf(await inRequest(() => actions.updateEdge(ev(fields, { id: 'agent-1' }))))?.reverseLinks).toHaveLength(1);
    mockRequest.mockResolvedValueOnce(answered({ updateEdge: { id: 'e1' } }, []));
    expect(messageOf(await inRequest(() => actions.updateEdge(ev(fields, { id: 'agent-1' }))))).toEqual({ type: 'success', text: 'Rule saved.' });
  });
  it('a failed add shows none (item 9)', async () => {
    mockRequest.mockRejectedValueOnce(new Error('refused'));
    const { actions } = await import('./agents/[id]/conversations/+page.server');
    const m = messageOf(await inRequest(() => actions.addEdge(ev({ sourceNodeId: 'n1', targetNodeId: 'n2', name: 'x', condition: 'null', priority: '3', data: '{}' }, { id: 'agent-1' }))));
    expect(m?.reverseLinks).toBeUndefined();
  });
});

describe('merges: the advice is in the merge result (item 6)', () => {
  it('merge node: a merge that creates a reverse pair shows the warning; the result is still the merged node', async () => {
    mockRequest.mockResolvedValueOnce(answered({ mergeNodes: { id: 'n', memoryId: 'm', loc: 'l', name: 'N' } }, [reverseExists('mergeNodes')]));
    const { actions } = await import('./commands/merge-node/+page.server');
    const r = (await inRequest(() => actions.run(ev({ _kind: 'mergeNode', source: 'hrn:node:hadronmemory.com:demo:source', target: 'hrn:node:hadronmemory.com:demo:target', include: ['CONTENT'] }, {})))) as { result: unknown; reverseLinks?: Advice };
    expect(r.result).toMatchObject({ id: 'n' });
    expect(r.reverseLinks?.[0]).toMatchObject({ edgeUrn: EXISTING_EDGE });
  });
  it('merge memory: the same, and none when the server did not warn', async () => {
    const { actions } = await import('./commands/merge-memory/+page.server');
    const fields = { _kind: 'mergeMemory', source: 'hrn:memory:hadronmemory.com::source', target: 'hrn:memory:hadronmemory.com::target', include: ['CONTENT'] };
    mockRequest.mockResolvedValueOnce(answered({ mergeMemories: { id: 'm2', urn: 'u', name: 'T' } }, [reverseExists('mergeMemories')]));
    expect(((await inRequest(() => actions.run(ev(fields, {})))) as { reverseLinks?: Advice }).reverseLinks).toHaveLength(1);
    mockRequest.mockResolvedValueOnce(answered({ mergeMemories: { id: 'm2', urn: 'u', name: 'T' } }, []));
    expect((await inRequest(() => actions.run(ev(fields, {})))) as object).not.toHaveProperty('reverseLinks');
  });
  it('a refused merge shows none', async () => {
    mockRequest.mockRejectedValueOnce(Object.assign(new Error('no'), { response: { errors: [{ message: 'no', extensions: { code: 'FORBIDDEN' } }] } }));
    const { actions } = await import('./commands/merge-node/+page.server');
    const r = await inRequest(() => actions.run(ev({ _kind: 'mergeNode', source: 'hrn:node:hadronmemory.com:demo:source', target: 'hrn:node:hadronmemory.com:demo:target', include: ['CONTENT'] }, {})));
    expect(messageOf(r)?.type).toBe('error');
    expect(r as object).not.toHaveProperty('reverseLinks');
  });
});
