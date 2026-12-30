import { AsyncLocalStorage } from 'node:async_hooks';
import type { Handle } from '@sveltejs/kit';
import { isAccountSuspended, suspendedErrorBody } from '$lib/suspension';
import { ACCOUNT_SUSPENDED, SUSPENDED_HEADER } from '$lib/suspension-code';

/**
 * portal#3755: one choke point for a suspended person's writes and fetches.
 *
 * About 160 action and endpoint catches read a failed request through their own classifiers, each with its own tested
 * code-to-copy map, so none of them can be relied on to recognise ACCOUNT_SUSPENDED. `gqlClient`'s response middleware
 * (every route builds its client there) notes, per request, that the server refused with that code; `handle` then
 * turns a request that ENDED IN A FAILURE into the answer that leads to the suspended page, whatever the catch did
 * with the error. Same shape as `node-advice.ts`.
 */
type RequestState = { suspended: boolean };
const requests = new AsyncLocalStorage<RequestState>();

/** Runs as `gqlClient`'s response middleware. Never throws: a note must not turn a refusal into something else. */
export function noteSuspended(response: unknown): void {
  try {
    const state = requests.getStore();
    if (state && isAccountSuspended(response)) state.suspended = true;
  } catch {
    /* best effort */
  }
}

/** These keep their own flow for a suspended person: stopping impersonation and signing out must always work. */
const EXCLUDED = new Set(['/app/impersonation/stop', '/auth/signout']);

const REDIRECT_RESULT = { type: 'redirect', status: 303, location: '/app/suspended' };

function isFormPost(request: Request): boolean {
  const type = request.headers.get('content-type') ?? '';
  return request.method === 'POST' && (type.startsWith('application/x-www-form-urlencoded') || type.startsWith('multipart/form-data'));
}

export const suspendedRequestHandle: Handle = async ({ event, resolve }) => {
  const state: RequestState = { suspended: false };
  return requests.run(state, async () => {
    const response = await resolve(event);
    // A SvelteKit data request (a client-side navigation) keeps Kit's own answer: the layouts and `handleError` send a
    // suspended person on, and a JSON 403 there would not be Kit's data format. A late code on a streamed part is
    // never converted either: `resolve` returns before a stream ends, so only a response that has begun as a failure is.
    if (!state.suspended || event.isDataRequest || EXCLUDED.has(event.url.pathname.replace(/\/+$/, ''))) return response;
    const accept = event.request.headers.get('accept') ?? '';
    try {
      // An enhanced form action: Kit answers 200 with the action's result as JSON; only a failure or an error converts.
      if (event.request.headers.get('x-sveltekit-action') === 'true') {
        const result = (await response.clone().json()) as { type?: string };
        if (result.type !== 'failure' && result.type !== 'error') return response;
        return new Response(JSON.stringify(REDIRECT_RESULT), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (response.status < 400) return response;
      // A form posted without JavaScript: the person is sent on to the suspended page.
      if (isFormPost(event.request) && accept.includes('text/html')) {
        return new Response(null, { status: 303, headers: { location: '/app/suspended' } });
      }
      // A page load (a GET for HTML) is the layouts' to answer.
      if (event.request.method === 'GET' && accept.includes('text/html')) return response;
      // A +server.ts endpoint the browser fetches: a JSON 403 that carries the code, marked for the client guard.
      return new Response(JSON.stringify({ code: ACCOUNT_SUSPENDED, message: suspendedErrorBody().message }), {
        status: 403,
        headers: { 'content-type': 'application/json', [SUSPENDED_HEADER]: '1' },
      });
    } catch {
      return response; // a body that is not what was expected is left as it was
    }
  });
};
