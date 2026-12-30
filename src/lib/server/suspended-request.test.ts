/**
 * portal#3755 (Xabat's ruling): one choke point. `gqlClient`'s response middleware notes, per request, that the server
 * refused with ACCOUNT_SUSPENDED; `handle` then turns a request that ENDED IN A FAILURE into the answer that leads to
 * the suspended page, whatever the action's own catch did with the error. Only a noted request converts; a request that
 * succeeded, a page load, the exclusions and anonymous routes are never touched.
 */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { describe, expect, it } from 'vitest';
import { noteSuspended, suspendedRequestHandle } from './suspended-request';

const refusal = (code = 'ACCOUNT_SUSPENDED', status = 403) =>
  new ClientError({ status, headers: new Headers(), body: '', errors: [new GraphQLError('refused', { extensions: { code } })] }, { query: 'q' });

type Init = { method?: string; path?: string; headers?: Record<string, string> };
async function run(init: Init, answer: () => Response, noted: boolean | 'other' = true): Promise<Response> {
  const url = new URL(`http://localhost${init.path ?? '/app/orgs/new'}`);
  const request = new Request(url, { method: init.method ?? 'POST', headers: init.headers, ...(init.method === 'GET' ? {} : { body: 'x=1' }) });
  const event = { request, url, locals: {}, route: { id: url.pathname }, isDataRequest: init.path?.endsWith('/__data.json') ?? false };
  return suspendedRequestHandle({
    event: event as never,
    resolve: async () => {
      if (noted === true) noteSuspended(refusal());
      if (noted === 'other') noteSuspended(refusal('FORBIDDEN'));
      return answer();
    },
  });
}

const actionJson = (type: 'success' | 'failure' | 'error' | 'redirect') =>
  new Response(JSON.stringify({ type, status: type === 'success' ? 200 : 500, data: '[]' }), { status: 200, headers: { 'content-type': 'application/json' } });
const ENHANCED = { 'x-sveltekit-action': 'true', accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' };
const NOJS = { accept: 'text/html', 'content-type': 'application/x-www-form-urlencoded' };

describe('an enhanced form action (fetch)', () => {
  it('noted and ended in a failure: the result becomes a redirect to /app/suspended', async () => {
    const res = await run({ headers: ENHANCED }, () => actionJson('failure'));
    expect(await res.json()).toMatchObject({ type: 'redirect', status: 303, location: '/app/suspended' });
  });
  it('an action that threw (type error) converts the same way', async () => {
    const res = await run({ headers: ENHANCED }, () => actionJson('error'));
    expect(await res.json()).toMatchObject({ type: 'redirect', location: '/app/suspended' });
  });
  it('noted but the action SUCCEEDED (it swallowed the refusal): untouched', async () => {
    const res = await run({ headers: ENHANCED }, () => actionJson('success'));
    expect(await res.json()).toMatchObject({ type: 'success' });
  });
  it('a failure that was NOT a suspension: untouched', async () => {
    expect(await (await run({ headers: ENHANCED }, () => actionJson('failure'), false)).json()).toMatchObject({ type: 'failure' });
    expect(await (await run({ headers: ENHANCED }, () => actionJson('failure'), 'other')).json()).toMatchObject({ type: 'failure' });
  });
});

describe('a form posted without JavaScript', () => {
  it('noted and answered 4xx/5xx: a 303 to /app/suspended', async () => {
    const res = await run({ headers: NOJS }, () => new Response('failed', { status: 500 }));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/app/suspended');
  });
  it('noted but the action redirected on success: untouched', async () => {
    const res = await run({ headers: NOJS }, () => new Response(null, { status: 303, headers: { location: '/app/dashboard' } }));
    expect(res.headers.get('location')).toBe('/app/dashboard');
  });
});

describe('a +server.ts JSON endpoint', () => {
  it('noted and answered with a failure status: a JSON 403 carrying the code, marked for the client guard', async () => {
    const res = await run({ path: '/api/nodes/edges', method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' } }, () => Response.json({ error: 'x' }, { status: 500 }));
    expect(res.status).toBe(403);
    expect(res.headers.get('x-account-suspended')).toBe('1');
    expect(await res.json()).toStrictEqual({ code: 'ACCOUNT_SUSPENDED', message: 'Your account is suspended' });
  });
  it('a GET endpoint the client fetches converts too', async () => {
    const res = await run({ path: '/api/nodes/edges', method: 'GET', headers: { accept: 'application/json' } }, () => Response.json({ error: 'x' }, { status: 502 }));
    expect(res.status).toBe(403);
  });
  it('noted but answered 200 (a poll that reports its own flag): untouched', async () => {
    const res = await run({ path: '/app/apps/a1/team-chat', method: 'GET', headers: { accept: 'application/json' } }, () => Response.json({ loadFailed: true }));
    expect(res.status).toBe(200);
  });
});

describe('what is never converted', () => {
  it('a page load (GET, HTML) that failed: the layouts answer for it', async () => {
    const res = await run({ path: '/app/dashboard', method: 'GET', headers: { accept: 'text/html' } }, () => new Response('err', { status: 500 }));
    expect(res.status).toBe(500);
  });
  it('impersonation stop and sign-out keep their own flow, even on a failure', async () => {
    for (const path of ['/app/impersonation/stop', '/auth/signout']) {
      const res = await run({ path, headers: ENHANCED }, () => actionJson('failure'));
      expect(await res.json()).toMatchObject({ type: 'failure' });
    }
  });
  it('a request with no note is untouched at any failure (an anonymous route never notes)', async () => {
    const res = await run({ path: '/contact', headers: NOJS }, () => new Response('failed', { status: 500 }), false);
    expect(res.status).toBe(500);
  });
});

describe('review rows (#3755 seats)', () => {
  it('a SvelteKit data request (client-side navigation) keeps Kit\'s own answer: the layouts and handleError redirect it', async () => {
    const res = await run({ path: '/app/dashboard/__data.json', method: 'GET', headers: { accept: '*/*' } }, () => new Response('{"type":"error"}', { status: 500 }));
    expect(res.status).toBe(500);
    expect(res.headers.get('x-account-suspended')).toBeNull();
  });
  it('a trailing slash does not skip an exclusion', async () => {
    const res = await run({ path: '/app/impersonation/stop/', headers: ENHANCED }, () => actionJson('failure'));
    expect(await res.json()).toMatchObject({ type: 'failure' });
  });
  it('two requests at once do not share the note: only the one that was refused converts', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const mk = (path: string) => new URL(`http://localhost${path}`);
    const call = (path: string, refused: boolean) => {
      const url = mk(path);
      return suspendedRequestHandle({
        event: { request: new Request(url, { method: 'POST', headers: ENHANCED, body: 'x=1' }), url, locals: {}, route: { id: path }, isDataRequest: false } as never,
        resolve: async () => {
          if (refused) noteSuspended(refusal());
          await gate;
          return actionJson('failure');
        },
      });
    };
    const a = call('/app/orgs/new', true);
    const b = call('/app/agents/new', false);
    release();
    expect(await (await a).json()).toMatchObject({ type: 'redirect' });
    expect(await (await b).json()).toMatchObject({ type: 'failure' });
  });
});

describe('noteSuspended', () => {
  it('outside a request it does nothing and does not throw', () => {
    expect(() => noteSuspended(refusal())).not.toThrow();
  });
  it('reads only the code: a 403 without it, a 503 and a plain Error are not a suspension', async () => {
    const res = await run({ headers: ENHANCED }, () => actionJson('failure'), false);
    expect(await res.json()).toMatchObject({ type: 'failure' });
    const r2 = await suspendedRequestHandle({
      event: { request: new Request('http://localhost/app/orgs/new', { method: 'POST', headers: ENHANCED, body: 'x=1' }), url: new URL('http://localhost/app/orgs/new'), locals: {}, route: { id: '/app/orgs/new' } } as never,
      resolve: async () => {
        noteSuspended(new ClientError({ status: 403, headers: new Headers(), body: '' }, { query: 'q' }));
        noteSuspended(new ClientError({ status: 503, headers: new Headers(), body: '' }, { query: 'q' }));
        noteSuspended(new Error('x'));
        return actionJson('failure');
      },
    });
    expect(await r2.json()).toMatchObject({ type: 'failure' });
  });
});
