/**
 * portal#2697 item 6: details on click come from ONE light read of the node (name, abstract, kind; amalit-server#8942), never the whole
 * set and never the heavy node query. A sealed (`enc:v1:`) abstract is never sent on to the browser.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GRAPH_NODE_DETAIL_QUERY } from '$lib/server/queries';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

beforeEach(() => { request.mockReset(); });

async function call(token: string | null = 'tok') {
  const { GET } = await import('./+server');
  return GET({ params: { memoryId: 'm1', nodeId: 'n1' }, locals: { token } } as never);
}

describe('the graph node detail proxy', () => {
  it('reads name, abstract and kind only, by the node id, scoped to the memory', async () => {
    request.mockResolvedValue({ node: { id: 'n1', name: 'Alpha', abstract: 'About alpha.', nodeType: 'info' } });
    const res = await call();
    expect(await res.json()).toEqual({ found: true, node: { id: 'n1', name: 'Alpha', kind: 'info', abstract: 'About alpha.', sealed: false } });
    expect(request).toHaveBeenCalledWith(GRAPH_NODE_DETAIL_QUERY, { ref: 'n1', memoryRef: 'm1' });
    expect(GRAPH_NODE_DETAIL_QUERY).not.toMatch(/\b(content|data|outgoingEdges|incomingEdges|properties)\b/);
    expect(GRAPH_NODE_DETAIL_QUERY).toMatch(/abstract/);
  });

  it('never sends a sealed abstract on: it answers sealed and no text', async () => {
    request.mockResolvedValue({ node: { id: 'n1', name: 'Alpha', abstract: 'enc:v1:Zm9vYmFy', nodeType: 'info' } });
    const res = await call();
    const text = await res.text();
    expect(text).not.toContain('enc:v1');
    expect(JSON.parse(text).node).toEqual({ id: 'n1', name: 'Alpha', kind: 'info', abstract: null, sealed: true });
  });

  it('a later sealed version (enc:v2:) is sealed too', async () => {
    request.mockResolvedValue({ node: { id: 'n1', name: 'Alpha', abstract: 'enc:v2:Zm9vYmFy', nodeType: 'info' } });
    const text = await (await call()).text();
    expect(text).not.toContain('enc:v2');
    expect(JSON.parse(text).node.sealed).toBe(true);
  });

  it('a node with no abstract answers null, not a made-up text', async () => {
    request.mockResolvedValue({ node: { id: 'n1', name: 'Alpha', abstract: null, nodeType: 'info' } });
    expect((await (await call()).json()).node.abstract).toBeNull();
  });

  it('a node the server answers null for (missing, unreadable, deleted) is found:false, alike', async () => {
    request.mockResolvedValue({ node: null });
    expect(await (await call()).json()).toEqual({ found: false });
  });

  it('a failed read is 502, not "no such node"; no token is 401 and reads nothing', async () => {
    request.mockRejectedValue(new Error('down'));
    expect((await call()).status).toBe(502);
    request.mockReset();
    expect((await call(null)).status).toBe(401);
    expect(request).not.toHaveBeenCalled();
  });
});
