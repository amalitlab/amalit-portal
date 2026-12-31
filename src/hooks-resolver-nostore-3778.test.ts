import { describe, it, expect, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';

vi.mock('$app/environment', () => import('$lib/test/stubs/app-environment-ssr'));
// The same composition as hooks-csp.test.ts: Kit's `sequence` needs a running app.
vi.mock('@sveltejs/kit/hooks', () => ({
  sequence:
    (...hs: Array<(i: any) => Promise<Response>>) =>
    ({ event, resolve }: { event: unknown; resolve: (e: unknown) => Promise<Response> }) =>
      hs.reduceRight<(e: unknown) => Promise<Response>>((next, h) => (e) => h({ event: e, resolve: next }), resolve)(event),
}));

import { handle } from './hooks.server';

/**
 * portal#3778: the resolver's 303 to a private question's asker is built by SvelteKit from the thrown redirect() alone, which carries
 * none of the loader's setHeaders. So the header is set here, on the response, and this pins it on the real handle.
 */
async function through(path: string, response: Response): Promise<Response> {
  const url = new URL(`https://portal.synthetic.test${path}`);
  const event = { url, request: new Request(url), cookies: { get: () => undefined, delete: () => {}, serialize: () => '' }, locals: {} } as unknown as RequestEvent;
  return handle({ event, resolve: async () => response });
}

describe('the URN resolver is never cached (#3778)', () => {
  it('a redirect from /app/u/ is no-store', async () => {
    const out = await through('/app/u/hrn:node:acme.com:alice-space:questions:Q7', new Response(null, { status: 303, headers: { location: '/app/questions/q-1' } }));
    expect(out.headers.get('cache-control')).toMatch(/no-store/);
  });

  it('so is the not-found a stranger gets, and the __data.json a client navigation reads', async () => {
    expect((await through('/app/u/hrn:node:a:b:c', new Response('x', { status: 404 }))).headers.get('cache-control')).toMatch(/no-store/);
    expect((await through('/app/u/hrn:node:a:b:c/__data.json', new Response('{}', { status: 200 }))).headers.get('cache-control')).toMatch(/no-store/);
  });

  it('keeps a Cache-Control the route chose, and leaves other paths alone', async () => {
    expect((await through('/app/u/x', new Response(null, { status: 303, headers: { 'cache-control': 'no-cache' } }))).headers.get('cache-control')).toBe('no-cache');
    expect((await through('/app/dashboard', new Response('ok'))).headers.get('cache-control')).toBeNull();
  });
});
