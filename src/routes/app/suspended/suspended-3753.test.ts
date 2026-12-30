/**
 * portal#3753: where an action sends a suspended person. It has no request of its own: the app layout answers for
 * the credential (the same 403 with the code as on any /app page). Once the suspension is lifted a reload of this URL
 * goes on to the dashboard, so the address never traps anyone.
 */
import { error, isRedirect } from '@sveltejs/kit';
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { expect, it, vi } from 'vitest';

const suspendedRefusal = new ClientError(
  { status: 403, headers: new Headers(), body: '', errors: [new GraphQLError('refused', { extensions: { code: 'ACCOUNT_SUSPENDED' } })] },
  { query: 'q' },
);
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: async () => { throw suspendedRefusal; } }) }));
import { load } from './+page.server';

async function run(parent: () => Promise<unknown>) {
  try {
    return await (load as (e: never) => Promise<unknown>)({ parent } as never);
  } catch (e) {
    return e;
  }
}

it('while suspended the app layout refuses, and so does this page: the 403 carries the code', async () => {
  const out = await run(async () => error(403, { message: 'Your account is suspended', code: 'ACCOUNT_SUSPENDED' }));
  expect(out).toMatchObject({ status: 403, body: { code: 'ACCOUNT_SUSPENDED' } });
});

it('after the lift the layout answers and this page goes on to the dashboard', async () => {
  const out = await run(async () => ({}));
  expect(isRedirect(out)).toBe(true);
  expect(out).toMatchObject({ status: 303, location: '/app/dashboard' });
});

it('with the REAL app layout as its parent: a suspended credential gets the layout\'s 403 with the code, not a redirect', async () => {
  const { load: appLayout } = await import('../+layout.server');
  const ev = {
    locals: { user: { id: 'user-1', roles: ['user'], githubUsername: 'gh' }, token: 't', impersonation: null },
    url: new URL('http://localhost/app/suspended'),
    params: {},
    cookies: { get: () => undefined, set: () => {}, delete: () => {} },
    parent: async () => ({ user: { id: 'user-1' } }),
  };
  const out = await run(async () => appLayout(ev as never));
  expect(out).toMatchObject({ status: 403, body: { code: 'ACCOUNT_SUSPENDED' } });
});
