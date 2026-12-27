import { json } from '@sveltejs/kit';
import { serverBaseUrl } from '$lib/server/api';
import type { RequestHandler } from './$types';

// portal#2697: the bounded graph route (amalit-server#8919) through the portal. The browser never holds the token (it is the httpOnly
// `hadron_token` cookie), so the page calls THIS, and this calls `GET /core/v1/graph/memories/:memoryId` with the cookie's token.
//
// What it sends is fixed: the bearer token and Accept, nothing of the incoming request. The route answers 400 to a session header, so no
// header of the browser's is forwarded. No limit the browser sent is forwarded either: the page asks for the server's defaults.
// What it returns is the route's own answer: 200 with the set, and 404, 400, 401, 403, 429 (bodiless, with Retry-After) and faults
// unchanged, so the page can show each state. A route that cannot be reached is 502 with its own code.
const TIMEOUT_MS = 20_000;

export const GET: RequestHandler = async ({ params, locals }) => {
  if (!locals.token) return json({ error: 'Unauthorized', code: 'UNAUTHENTICATED' }, { status: 401 });
  const url = `${serverBaseUrl()}/core/v1/graph/memories/${encodeURIComponent(params.memoryId)}`;
  let upstream: Response;
  try {
    // 'error': a redirect would re-send the token somewhere the portal did not choose.
    upstream = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${locals.token}`, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.warn('[graph-route] the graph route could not be reached:', err instanceof Error ? err.message : err);
    return json({ error: 'The graph route could not be reached', code: 'UPSTREAM_UNREACHABLE' }, { status: 502 });
  }
  const headers = new Headers({ 'cache-control': 'no-store' });
  const retryAfter = upstream.headers.get('retry-after');
  if (retryAfter) headers.set('retry-after', retryAfter);
  if (upstream.status === 429) return new Response(null, { status: 429, headers });
  headers.set('content-type', upstream.headers.get('content-type') ?? 'application/json');
  return new Response(await upstream.text(), { status: upstream.status, headers });
};
