/**
 * portal#3755 wiring: the REAL gqlClient reports the refusal to the request's note (so the choke point is fed by the
 * client every route uses), and no route or module builds a GraphQL client of its own without that middleware.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({ env: {} }));
import { gqlClient } from './api';
import { suspendedRequestHandle } from './suspended-request';

const ME_QUERY = /* GraphQL */ `
  query Me {
    me {
      id
    }
  }
`;

afterEach(() => vi.unstubAllGlobals());

const body = (code: string) => JSON.stringify({ errors: [{ message: 'refused', extensions: { code } }] });
const stubFetch = (status: number, text: string) =>
  vi.stubGlobal('fetch', async () => new Response(text, { status, headers: { 'content-type': 'application/json' } }));

async function handleWith(code: string, status: number) {
  stubFetch(status, body(code));
  const url = new URL('http://localhost/api/thing');
  return suspendedRequestHandle({
    event: { request: new Request(url, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }), url, locals: {}, route: { id: '/api/thing' } } as never,
    resolve: async () => {
      try {
        await gqlClient('t').request(ME_QUERY);
      } catch {
        /* the endpoint's own catch swallows it, as 163 of them do */
      }
      return Response.json({ error: 'Could not load' }, { status: 500 });
    },
  });
}

describe('the real gqlClient feeds the note', () => {
  it('a suspended refusal swallowed by the endpoint\'s own catch still ends as the 403 with the code', async () => {
    const res = await handleWith('ACCOUNT_SUSPENDED', 403);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'ACCOUNT_SUSPENDED' });
  });
  it('another refusal is not converted', async () => {
    const res = await handleWith('FORBIDDEN', 403);
    expect(res.status).toBe(500);
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.(ts|svelte)$/.test(path) && !/\.test\.ts$/.test(path) ? [path] : [];
  });
}

it('no module outside $lib/server/api.ts constructs a GraphQLClient (it would skip the middleware)', () => {
  const offenders = sourceFiles('src')
    .filter((f) => f !== join('src', 'lib', 'server', 'api.ts'))
    .filter((f) => /new\s+GraphQLClient\s*\(/.test(readFileSync(f, 'utf8')));
  expect(offenders).toEqual([]);
});

it('hooks.server puts the choke point inside `handle`, and the root layout installs the client guard', () => {
  const hooks = readFileSync(join('src', 'hooks.server.ts'), 'utf8');
  const handleStatement = hooks.match(/export const handle\b[\s\S]*?;\n/)?.[0] ?? '';
  expect(handleStatement).toMatch(/sequence\(/);
  expect(handleStatement).toMatch(/\bsuspendedRequestHandle\b/);
  expect(readFileSync(join('src', 'routes', '+layout.svelte'), 'utf8')).toMatch(/installSuspendedFetchGuard\(\s*window\s*\)/);
});
