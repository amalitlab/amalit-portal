/** portal#3746: Sign out is the one thing a suspended person can do, so it must not depend on the server answering. */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { expect, it, vi } from 'vitest';

const refusal = new ClientError(
  { status: 403, headers: new Headers(), body: '', errors: [new GraphQLError('refused', { extensions: { code: 'ACCOUNT_SUSPENDED' } })] },
  { query: 'q' },
);
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: async () => { throw refusal; } }) }));

import { load } from './+page.server';

it('every API call refused ACCOUNT_SUSPENDED: both cookies are still deleted and the person lands on /', async () => {
  const deleted: string[] = [];
  const cookies = { get: (n: string) => (n === 'hadron_impersonation' ? 'imp-token' : n === 'hadron_token' ? 'session-token' : undefined), delete: (n: string) => void deleted.push(n) };
  let thrown: { status?: number; location?: string } | null = null;
  try {
    await load({ cookies } as never);
  } catch (e) {
    thrown = e as never;
  }
  expect(deleted.sort()).toEqual(['hadron_impersonation', 'hadron_token']);
  expect(thrown).toMatchObject({ status: 303, location: '/' });
});
