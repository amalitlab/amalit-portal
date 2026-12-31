/**
 * portal#3755: stopping impersonation must keep working for a suspended admin, as sign-out does. The server refuses
 * the stop request with ACCOUNT_SUSPENDED; the action keeps its own flow: it deletes the impersonation cookie and goes
 * to the dashboard, and does not send the person to the suspended page (the dashboard's layout shows that page).
 */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { isRedirect } from '@sveltejs/kit';
import { expect, it, vi } from 'vitest';

const refusal = new ClientError(
  { status: 403, headers: new Headers(), body: '', errors: [new GraphQLError('refused', { extensions: { code: 'ACCOUNT_SUSPENDED' } })] },
  { query: 'q' },
);
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: async () => { throw refusal; } }) }));

import { actions } from './+page.server';

it('a refused stop request still ends the impersonation and goes to /app/dashboard, not /app/suspended', async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {});
  const deleted: Array<[string, unknown]> = [];
  const cookies = { get: (n: string) => (n === 'hadron_impersonation' ? 'imp-token' : undefined), delete: (n: string, o?: unknown) => void deleted.push([n, o]) };
  let out: unknown;
  try {
    out = await (actions.default as (e: never) => Promise<unknown>)({ cookies, locals: { impersonation: { adminId: 'admin-1' } } } as never);
  } catch (e) {
    out = e;
  }
  expect(deleted).toEqual([['hadron_impersonation', { path: '/' }]]);
  expect(isRedirect(out)).toBe(true);
  expect(out).toMatchObject({ status: 303, location: '/app/dashboard' });
});
