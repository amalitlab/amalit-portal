/**
 * portal#3310: what a route test needs to drive a link write's advice the way the real gqlClient does. The routes'
 * own tests replace `gqlClient` with a bare `request`, which skips the response middleware; this puts the same
 * capture back (`captureNodeAdvice` is the function the real client's middleware calls) and runs the action inside
 * the request store the server hook opens, so `takeReverseLinkAdvice()` has a request to read.
 */
import { captureNodeAdvice, nodeAdviceHandle } from '$lib/server/node-advice';

const RAW = Symbol('raw-response');
export const EXISTING_EDGE = 'ama:edge:acme.com:kb:notes:existing';

/** An answer that carries response extensions: `data` is what `request()` resolves with; the rest is what the middleware sees. */
export function answered(data: Record<string, unknown>, warnings: unknown[] = [], errors?: unknown[]) {
  return { [RAW]: { data, extensions: { warnings }, ...(errors ? { errors } : {}) } } as unknown as Record<string, unknown>;
}

/** The body of a mocked `request`: captures like the real middleware, then resolves with the data alone. */
export function unwrapAnswer<T>(value: T): T {
  const raw = (value as unknown as Record<symbol, { data: T } | undefined> | null)?.[RAW];
  if (!raw) return value;
  captureNodeAdvice(raw);
  return raw.data;
}

export const reverseExists = (path: string, edgeUrn: string | null = EXISTING_EDGE) => ({
  path, code: 'edge.create.reverse-exists', text: 'A link with the same name already points in the opposite direction.',
  remedy: 'Keep one direction: delete this link or the existing opposite one unless both are intended.', ...(edgeUrn ? { edgeUrn } : {}),
});
export const reverseMore = (path: string) => ({
  path, code: 'edge.create.reverse-more', text: 'More links in this call have a link with the same name in the opposite direction. Only the first ones are named.',
  remedy: 'Check the other new links in this call for the same opposite-direction duplicate.',
});

/** Runs an action the way the server hook does: inside one request's advice store. */
export async function inRequest<T>(run: () => T | Promise<T>): Promise<T> {
  const url = new URL('http://localhost/app/x');
  let out: T | undefined;
  await nodeAdviceHandle({
    event: { request: new Request(url, { method: 'POST' }), url, locals: { user: { id: 'u1' } }, cookies: { get: () => undefined, delete: () => {}, serialize: () => '' } } as never,
    resolve: async () => { out = await run(); return new Response('ok'); },
  });
  return out as T;
}
