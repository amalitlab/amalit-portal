/**
 * portal#2697: the portal proxy for `GET /core/v1/graph/memories/:memoryId`. The browser never holds the token; this handler calls the
 * route with the cookie's token and NOTHING else of the request (the route answers 400 to a session header), and passes 404, 400, 401,
 * 403, 429 (with Retry-After) and faults through unchanged so the page can show each state.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/server/api', () => ({ serverBaseUrl: () => 'http://hadron.test' }));

const fetchMock = vi.fn();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => vi.unstubAllGlobals());

async function call(opts: { token?: string | null; headers?: Record<string, string>; memoryId?: string; search?: string } = {}) {
  const { GET } = await import('./+server');
  const request = new Request(`http://portal.test/api/memories/m1/graph${opts.search ?? ''}`, {
    headers: { cookie: 'hadron_token=tok; theme=dark', 'x-session-id': 'sess-1', 'mcp-session-id': 'sess-2', 'x-hadron-session': 'sess-3', ...(opts.headers ?? {}) },
  });
  return GET({ request, params: { memoryId: opts.memoryId ?? 'm1' }, locals: { token: opts.token === undefined ? 'tok' : opts.token }, url: new URL(request.url) } as never);
}

const upstream = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  fetchMock.mockResolvedValue(new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } }));

describe('the graph proxy', () => {
  it('answers 200 with the route body, calling the route with the bearer token and no session header', async () => {
    const body = { nodes: [{ id: 'a', name: 'A', kind: 'info' }], edges: [], limits: { nodes: 5000, edges: 20000 }, truncated: { nodes: false, edges: false } };
    upstream(200, body);
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(body);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('http://hadron.test/core/v1/graph/memories/m1');
    const sent = new Headers((init as RequestInit).headers);
    expect(sent.get('authorization')).toBe('Bearer tok');
    for (const h of ['x-session-id', 'mcp-session-id', 'x-hadron-session', 'cookie']) expect(sent.get(h), h).toBeNull();
    expect([...sent.keys()].sort()).toEqual(['accept', 'authorization']);
  });

  it('a request that carries session headers still reaches the route without them', async () => {
    upstream(200, { nodes: [], edges: [], limits: { nodes: 1, edges: 1 }, truncated: { nodes: false, edges: false } });
    await call({ headers: { 'x-session-id': 'another', 'Mcp-Session-Id': 'again' } });
    const sent = new Headers((fetchMock.mock.calls[0]![1] as RequestInit).headers);
    expect([...sent.keys()].some((k) => /session/i.test(k))).toBe(false);
  });

  it('asks for the server defaults: no limit the browser sent reaches the route', async () => {
    upstream(200, { nodes: [], edges: [], limits: { nodes: 1, edges: 1 }, truncated: { nodes: false, edges: false } });
    await call({ search: '?nodes=999999&edges=999999' });
    expect(String(fetchMock.mock.calls[0]![0])).toBe('http://hadron.test/core/v1/graph/memories/m1');
  });

  it('puts the memory id in one path segment', async () => {
    upstream(200, { nodes: [], edges: [], limits: { nodes: 1, edges: 1 }, truncated: { nodes: false, edges: false } });
    await call({ memoryId: 'a/../b?x=1' });
    expect(String(fetchMock.mock.calls[0]![0])).toBe('http://hadron.test/core/v1/graph/memories/a%2F..%2Fb%3Fx%3D1');
  });

  it.each([
    [404, { error: 'Memory not found', code: 'MEMORY_NOT_FOUND', requestId: 'r1' }],
    [404, { error: 'Not found' }],
    [400, { error: 'bad limit', code: 'INVALID_LIMIT', requestId: 'r2' }],
    [401, { error: 'no', code: 'UNAUTHENTICATED', requestId: 'r3' }],
    [403, { error: 'no', code: 'FORBIDDEN', requestId: 'r4' }],
    [500, { error: 'boom', code: 'INTERNAL_SERVER_ERROR', requestId: 'r5' }],
  ])('passes %i through with its body unchanged', async (status, body) => {
    upstream(status, body);
    const res = await call();
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual(body);
  });

  it('passes 429 through bodiless, with Retry-After', async () => {
    upstream(429, null, { 'retry-after': '37' });
    const res = await call();
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('37');
    expect(await res.text()).toBe('');
  });

  it('forwards a 429 bodiless even when the upstream sent a body with it', async () => {
    upstream(429, { error: 'Too many', code: 'RATE_LIMITED', secret: 'upstream-detail' }, { 'retry-after': '5' });
    const res = await call();
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('5');
    expect(await res.text()).toBe('');
  });

  it('refuses without a token and never calls the route', async () => {
    const res = await call({ token: null });
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe('UNAUTHENTICATED');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 502 with its own code when the route cannot be reached, not a hung request', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const res = await call();
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe('UPSTREAM_UNREACHABLE');
  });

  it('does not follow a redirect with the token', async () => {
    upstream(200, { nodes: [], edges: [], limits: { nodes: 1, edges: 1 }, truncated: { nodes: false, edges: false } });
    await call();
    expect((fetchMock.mock.calls[0]![1] as RequestInit).redirect).toBe('error');
  });
});
