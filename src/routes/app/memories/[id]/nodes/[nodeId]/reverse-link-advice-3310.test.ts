/**
 * portal#3310 (items 1-4, 9): the node editor's save shows the server's reverse-link advice for each create that
 * warned, and only for a save that went through. Driven through the real `updateEdges` action; the response
 * capture is the one the gqlClient middleware runs (`$lib/test/link-advice-harness`).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { answered, EXISTING_EDGE, inRequest, reverseExists, reverseMore, unwrapAnswer } from '$lib/test/link-advice-harness';

const mockRequest = vi.fn();
vi.mock('$lib/server/authored-images', () => ({ loadAuthoredImageSetting: vi.fn().mockResolvedValue(null) }));
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: async (doc: string, vars?: unknown) => unwrapAnswer(await mockRequest(doc, vars)) }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

beforeEach(() => {
  mockRequest.mockReset();
});

const HOST = { node: { id: 'pk-3', memoryId: 'mem-A', loc: 'src', name: 'src', nodeType: 'info', alias: null, description: null, content: null, tokens: null, tags: [], seq: null, data: null, ownerRepo: null, isRunnable: null, createdAt: '', updatedAt: '', outgoingEdges: [], incomingEdges: [] } };
const delta = (add: unknown[]) => JSON.stringify({ add, remove: [] });

async function save(add: unknown[]) {
  const { actions } = await import('./+page.server');
  const formData = new FormData();
  formData.append('edges', delta(add));
  const result = await inRequest(() => actions.updateEdges({ params: { id: 'mem-A', nodeId: 'pk-3' }, locals: { token: 'tok' }, request: { formData: async () => formData } } as never));
  const form = (result as { data?: { form?: { message?: { type: string; reverseLinks?: unknown[] } } }; form?: { message?: { type: string; reverseLinks?: unknown[] } } });
  return (form.data?.form ?? form.form)?.message;
}

describe('portal#3310 the node editor save and the reverse-link advice', () => {
  it('item 1: a create that warned shows the warning and the existing link; the edge is saved', async () => {
    mockRequest.mockResolvedValueOnce(HOST);
    mockRequest.mockResolvedValueOnce(answered({ createEdge: { id: 'new-e' } }, [reverseExists('createEdge')]));
    const message = await save([{ targetId: 'pk-target', name: 'uses' }]);
    expect(message?.type).toBe('success');
    expect(message?.reverseLinks).toEqual([expect.objectContaining({ code: 'edge.create.reverse-exists', edgeUrn: EXISTING_EDGE, remedy: expect.any(String) })]);
  });
  it('item 2: no warning in the cases the server does not warn in, and the result is otherwise unchanged', async () => {
    mockRequest.mockResolvedValueOnce(HOST);
    mockRequest.mockResolvedValueOnce(answered({ createEdge: { id: 'new-e' } }, []));
    const message = await save([{ targetId: 'pk-target', name: 'uses' }]);
    expect(message).toEqual({ type: 'success', text: 'Edges saved.' });
  });
  it('item 4: one save that creates several edges shows each warning; saving again unchanged shows none', async () => {
    mockRequest.mockResolvedValueOnce(HOST);
    mockRequest.mockResolvedValueOnce(answered({ createEdge: { id: 'e1' } }, [reverseExists('createEdge', 'ama:edge:acme.com:kb:notes:one')]));
    mockRequest.mockResolvedValueOnce(answered({ createEdge: { id: 'e2' } }, [reverseExists('createEdge', 'ama:edge:acme.com:kb:notes:two')]));
    const two = await save([{ targetId: 't1', name: 'uses' }, { targetId: 't2', name: 'uses' }]);
    expect((two?.reverseLinks as Array<{ edgeUrn: string }>).map((w) => w.edgeUrn)).toEqual(['ama:edge:acme.com:kb:notes:one', 'ama:edge:acme.com:kb:notes:two']);
    mockRequest.mockResolvedValueOnce(HOST);
    expect(await save([])).toEqual({ type: 'success', text: 'Edges saved.' });
  });
  it('item 7: the more line comes once, with no link', async () => {
    mockRequest.mockResolvedValueOnce(HOST);
    mockRequest.mockResolvedValueOnce(answered({ createEdge: { id: 'e1' } }, [reverseExists('createEdge'), reverseMore('createEdge')]));
    const message = await save([{ targetId: 'pk-target', name: 'uses' }]);
    expect((message?.reverseLinks as Array<{ code: string; edgeUrn: string | null }>).map((w) => [w.code, w.edgeUrn])).toEqual([['edge.create.reverse-exists', EXISTING_EDGE], ['edge.create.reverse-more', null]]);
  });
  // portal#3810 (decision: carry the advice): the edges a partly saved save committed are saved, so the reverse pair they made is real;
  // the person is told beside the failure text. portal#3310 item 3 ("a failed action shows none") was about an action that wrote nothing.
  it('portal#3810: a save that writes one edge that warned and then fails carries that advice with its failure', async () => {
    mockRequest.mockResolvedValueOnce(HOST);
    mockRequest.mockResolvedValueOnce(answered({ createEdge: { id: 'e1' } }, [reverseExists('createEdge')]));
    mockRequest.mockRejectedValueOnce(new Error('refused'));
    mockRequest.mockResolvedValueOnce(HOST); // the read-back after the failure
    const message = await save([{ targetId: 't1', name: 'uses' }, { targetId: 't2', name: 'uses' }]);
    expect(message?.type).toBe('error');
    expect(message?.reverseLinks).toEqual([expect.objectContaining({ code: 'edge.create.reverse-exists', edgeUrn: EXISTING_EDGE })]);
  });
  it('portal#3810: a save whose first write fails committed nothing, so it carries no advice', async () => {
    mockRequest.mockResolvedValueOnce(HOST);
    mockRequest.mockRejectedValueOnce(new Error('refused'));
    mockRequest.mockResolvedValueOnce(HOST);
    const message = await save([{ targetId: 't1', name: 'uses' }]);
    expect(message?.type).toBe('error');
    expect(message?.reverseLinks).toBeUndefined();
  });
  it('portal#3810: a partly saved save whose committed creates did not warn carries no advice', async () => {
    mockRequest.mockResolvedValueOnce(HOST);
    mockRequest.mockResolvedValueOnce(answered({ createEdge: { id: 'e1' } }, []));
    mockRequest.mockRejectedValueOnce(new Error('refused'));
    mockRequest.mockResolvedValueOnce(HOST);
    const message = await save([{ targetId: 't1', name: 'uses' }, { targetId: 't2', name: 'uses' }]);
    expect(message?.type).toBe('error');
    expect(message?.reverseLinks).toBeUndefined();
  });
  // portal#3819: the retry of a partly saved save. The first save committed A and failed on B; the retry's fresh read lists A, so it is
  // skipped (no second create, no second advice for it), and only B's write answers.
  it('portal#3819: a retry after a partly saved save shows the advice once, for the edge it creates now', async () => {
    const A_URN = 'ama:edge:acme.com:kb:notes:a-side';
    const B_URN = 'ama:edge:acme.com:kb:notes:b-side';
    mockRequest.mockResolvedValueOnce(HOST);
    mockRequest.mockResolvedValueOnce(answered({ createEdge: { id: 'e-A' } }, [reverseExists('createEdge', A_URN)]));
    mockRequest.mockRejectedValueOnce(new Error('refused'));
    mockRequest.mockResolvedValueOnce(HOST); // the read-back after the failure
    const first = await save([{ targetId: 't1', name: 'uses' }, { targetId: 't2', name: 'uses' }]);
    expect((first?.reverseLinks as Array<{ edgeUrn: string }>).map((w) => w.edgeUrn)).toEqual([A_URN]);

    // The retry sends the same two adds. Its fresh read lists A (target t1, name uses), so only B is created.
    const host = { node: { ...HOST.node, outgoingEdges: [{ id: 'e-A', name: 'uses', loc: 'src:uses', isRunnable: false, target: { id: 't1', loc: 't1', name: 't1', memory: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a' } } }] } };
    mockRequest.mockReset();
    mockRequest.mockResolvedValueOnce(host);
    mockRequest.mockResolvedValueOnce(answered({ createEdge: { id: 'e-B' } }, [reverseExists('createEdge', B_URN)]));
    const retry = await save([{ targetId: 't1', name: 'uses' }, { targetId: 't2', name: 'uses' }]);
    expect(retry?.type).toBe('success');
    const creates = mockRequest.mock.calls.filter(([, vars]) => (vars as { targetRef?: string } | undefined)?.targetRef !== undefined);
    expect(creates.map(([, vars]) => (vars as { targetRef: string }).targetRef)).toEqual(['t2']);
    expect((retry?.reverseLinks as Array<{ edgeUrn: string }>).map((w) => w.edgeUrn)).toEqual([B_URN]);
  });
});
