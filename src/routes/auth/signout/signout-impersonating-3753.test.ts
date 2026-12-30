/**
 * portal#3753: sign out while impersonating, end to end. The admin whose own account is suspended signs out: both
 * cookies go, the person lands on /, and the next request neither shows the suspended page nor sends a request.
 */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { expect, it, vi } from 'vitest';

const refusal = new ClientError(
  { status: 403, headers: new Headers(), body: '', errors: [new GraphQLError('refused', { extensions: { code: 'ACCOUNT_SUSPENDED' } })] },
  { query: 'q' },
);
const mockRequest = vi.fn(async () => {
  throw refusal;
});
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

it('both cookies are deleted, the redirect is to /, and the next page load asks nobody and is not suspended', async () => {
  const jar = new Map<string, string>([
    ['hadron_token', 'admin-session'],
    ['hadron_impersonation', 'imp-token'],
  ]);
  const cookies = { get: (n: string) => jar.get(n), delete: (n: string) => void jar.delete(n) };

  const { load: signOut } = await import('./+page.server');
  let thrown: { status?: number; location?: string } | null = null;
  try {
    await signOut({ cookies } as never);
  } catch (e) {
    thrown = e as never;
  }
  expect(thrown).toMatchObject({ status: 303, location: '/' });
  expect([...jar.keys()]).toEqual([]);

  mockRequest.mockClear();
  const { load: root } = await import('../../+layout.server');
  const data = await root({ locals: { token: jar.get('hadron_token') ?? null, user: null, impersonation: null }, cookies } as never);
  expect(mockRequest).not.toHaveBeenCalled();
  expect(data).not.toHaveProperty('suspended');
});
