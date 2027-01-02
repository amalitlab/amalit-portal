/**
 * portal#3310: the real gqlClient reads the link advice out of a write's response before graphql-request drops the
 * extensions, and an action takes it once, for its own request only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({ env: {} }));
import { gqlClient } from './api';
import { nodeAdviceHandle, takeReverseLinkAdvice } from './node-advice';
import { CREATE_EDGE_MUTATION } from './queries';

afterEach(() => vi.unstubAllGlobals());

const EDGE = 'ama:edge:acme.com:kb:notes:a';
const warning = { path: 'createEdge', code: 'edge.create.reverse-exists', text: 'Opposite.', remedy: 'Keep one.', edgeUrn: EDGE };
const stub = (body: unknown) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));

async function inRequest(fn: () => Promise<unknown>, user: string | null = 'u1') {
  const url = new URL('http://localhost/app/x');
  let taken: unknown;
  await nodeAdviceHandle({
    event: { request: new Request(url, { method: 'POST' }), url, locals: { user: user ? { id: user } : null }, cookies: { get: () => undefined, delete: () => {}, serialize: () => '' } } as never,
    resolve: async () => { await fn(); taken = takeReverseLinkAdvice(); return new Response('ok'); },
  });
  return taken;
}

describe('the request\'s link advice', () => {
  it('a create that warned is taken by the action, once', async () => {
    stub({ data: { createEdge: { id: 'e1' } }, extensions: { warnings: [warning] } });
    const out = (await inRequest(async () => { await gqlClient('t').request(CREATE_EDGE_MUTATION, { sourceRef: 's', targetRef: 't', name: 'uses' }); })) as Array<{ edgeUrn: string }>;
    expect(out).toHaveLength(1);
    expect(out[0].edgeUrn).toBe(EDGE);
  });
  it('several creates in one request keep each warning; the same link is shown once', async () => {
    const two = { ...warning, edgeUrn: 'ama:edge:acme.com:kb:notes:b' };
    let n = 0;
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: { createEdge: { id: 'e' } }, extensions: { warnings: [n++ === 0 ? warning : two] } }), { status: 200, headers: { 'content-type': 'application/json' } }));
    const out = (await inRequest(async () => { const c = gqlClient('t'); await c.request(CREATE_EDGE_MUTATION, { sourceRef: 's', targetRef: 't', name: 'uses' }); await c.request(CREATE_EDGE_MUTATION, { sourceRef: 's', targetRef: 't', name: 'uses' }); })) as Array<{ edgeUrn: string }>;
    expect(out.map((w) => w.edgeUrn)).toEqual([EDGE, 'ama:edge:acme.com:kb:notes:b']);
  });
  it('the same existing link named by two writes of one request is kept once', async () => {
    stub({ data: { createEdge: { id: 'e1' } }, extensions: { warnings: [warning] } });
    const out = (await inRequest(async () => { const c = gqlClient('t'); await c.request(CREATE_EDGE_MUTATION, { sourceRef: 's', targetRef: 't', name: 'uses' }); await c.request(CREATE_EDGE_MUTATION, { sourceRef: 's', targetRef: 't', name: 'uses' }); })) as unknown[];
    expect(out).toHaveLength(1);
  });
  it('two writes that each name an existing link with no usable URN keep one line, the first (#3811)', async () => {
    let n = 0;
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: { createEdge: { id: 'e' } }, extensions: { warnings: [{ ...warning, edgeUrn: n++ === 0 ? undefined : 'not-an-urn', text: `Write ${n}.` }] } }), { status: 200, headers: { 'content-type': 'application/json' } }));
    const out = (await inRequest(async () => { const c = gqlClient('t'); await c.request(CREATE_EDGE_MUTATION, { sourceRef: 's', targetRef: 't', name: 'uses' }); await c.request(CREATE_EDGE_MUTATION, { sourceRef: 's', targetRef: 't', name: 'uses' }); })) as Array<{ text: string; edgeUrn: string | null }>;
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ text: 'Write 1.', edgeUrn: null });
  });
  it('a response without a warning, or a failed write, leaves nothing', async () => {
    stub({ data: { createEdge: { id: 'e1' } } });
    expect(await inRequest(async () => { await gqlClient('t').request(CREATE_EDGE_MUTATION, { sourceRef: 's', targetRef: 't', name: 'uses' }); })).toEqual([]);
    stub({ data: { createEdge: null }, errors: [{ message: 'no', path: ['createEdge'] }], extensions: { warnings: [warning] } });
    expect(await inRequest(async () => { await gqlClient('t').request(CREATE_EDGE_MUTATION, { sourceRef: 's', targetRef: 't', name: 'uses' }).catch(() => {}); })).toEqual([]);
  });
  it('outside a request there is nothing to take, and a read never throws', () => {
    expect(takeReverseLinkAdvice()).toEqual([]);
  });
});
