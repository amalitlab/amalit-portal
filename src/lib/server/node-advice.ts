import { AsyncLocalStorage } from 'node:async_hooks';
import type { Handle, Cookies } from '@sveltejs/kit';
import { INCLUDE_PIN_UNKEPT_TEXT, readNodeAdvice } from '$lib/node-advice';
import { REVERSE_ADVICE_CAP, readReverseLinkAdvice, type ReverseLinkAdvice } from '$lib/reverse-link-advice';

type AdviceRequest = { userId: string | null; advice: string[]; consumed: boolean; links: ReverseLinkAdvice[] };
const requests = new AsyncLocalStorage<AdviceRequest>();
const cookieName = (userId: string) => `hadron_node_advice_${userId}`;

/** Runs before graphql-request drops extensions. Presentation must never reject a write. */
export function captureNodeAdvice(response: unknown): void {
  try {
    const state = requests.getStore();
    if (state?.userId && readNodeAdvice(response).length) state.advice = [INCLUDE_PIN_UNKEPT_TEXT];
  } catch { /* advice is best effort, never a reason to replay a saved write */ }
  captureReverseLinkAdvice(response);
}

/** portal#3310: the link advice of every write this request made, for the action that made them to show. */
function captureReverseLinkAdvice(response: unknown): void {
  try {
    const state = requests.getStore();
    if (!state) return;
    // Deliberate (#3811): a URN-less entry is kept once per request, like the reader's empty key; nothing tells two apart.
    const seen = new Set(state.links.filter((w) => w.edgeUrn).map((w) => w.edgeUrn));
    for (const w of readReverseLinkAdvice(response)) {
      if (w.edgeUrn ? seen.has(w.edgeUrn) : state.links.some((x) => x.code === w.code && !x.edgeUrn)) continue;
      state.links.push(w);
    }
    // The server's own bound, across the writes of one save: the more line stays last.
    const named = state.links.filter((w) => w.edgeUrn);
    const more = state.links.find((w) => !w.edgeUrn && w.code === 'edge.create.reverse-more');
    if (named.length + (more ? 1 : 0) > REVERSE_ADVICE_CAP) state.links = more ? [...named.slice(0, REVERSE_ADVICE_CAP - 1), more] : named.slice(0, REVERSE_ADVICE_CAP);
  } catch { /* presentation never rejects a write */ }
}

/** The link advice this request's writes collected, once. An action that wrote nothing on failure shows none (portal#3310);
 * the node editor's `updateEdges` also reads it in its catch, so a partly saved save carries the advice of the edges that
 * committed beside its failure text (portal#3810). Empty outside a request. */
export function takeReverseLinkAdvice(): ReverseLinkAdvice[] {
  const state = requests.getStore();
  if (!state) return [];
  const out = state.links;
  state.links = [];
  return out;
}

/** One-use, per-user flash across redirects / enhanced saves' invalidateAll.
 * The cookie stores only a fixed marker, never submitted text, paths or identities. */
export function takeNodeAdvice(cookies: Pick<Cookies, 'get' | 'delete'>, userId: string): string[] {
  const state = requests.getStore();
  let flashed = false;
  try {
    const name = cookieName(userId);
    flashed = cookies.get(name) === '1';
    if (cookies.get(name)) cookies.delete(name, { path: '/app' });
  } catch { /* unavailable optional presentation carrier */ }
  const current = state?.userId === userId ? state.advice : [];
  if (current.length && state) state.consumed = true;
  return flashed || current.length ? [INCLUDE_PIN_UNKEPT_TEXT] : [];
}

export const nodeAdviceHandle: Handle = async ({ event, resolve }) => {
  const state: AdviceRequest = { userId: event.locals.user?.id ?? null, advice: [], consumed: false, links: [] };
  return requests.run(state, async () => {
    const response = await resolve(event);
    if (event.request.method === 'POST' && response.status < 400 && state.userId && state.advice.length && !state.consumed) {
      try {
        // resolve() has already generated the response: cookies.set is too late.
        const cookie = event.cookies.serialize(cookieName(state.userId), '1', {
          path: '/app', httpOnly: true, sameSite: 'lax', secure: event.url.protocol === 'https:', maxAge: 60,
        });
        const headers = new Headers(response.headers);
        headers.append('set-cookie', cookie);
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      } catch { /* failed advice delivery cannot turn a committed write into failure */ }
    }
    return response;
  });
};
