/** portal#3746: any loader whose request is refused ACCOUNT_SUSPENDED lands on the suspended page, not "Something went wrong". */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('$lib/server/node-advice', () => ({ nodeAdviceHandle: vi.fn() }));
vi.mock('$lib/server/session-action-guard', () => ({ sessionActionGuard: vi.fn() }));
vi.mock('$lib/server/csp', () => ({ appendConnectSrc: vi.fn(), resolveAssetStorageOrigin: () => null }));

import { handleError } from './hooks.server';

afterEach(() => vi.restoreAllMocks());

const refusal = (status: number, code: string) =>
  new ClientError({ status, headers: new Headers(), body: '', errors: [new GraphQLError('server prose', { extensions: { code } })] }, { query: 'q', variables: { secret: 'v' } });

it('answers the code and the page copy, never the server prose', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const result = await handleError({ error: refusal(403, 'ACCOUNT_SUSPENDED'), status: 500, message: 'Internal Error', event: {} as never });
  expect(result).toEqual({ message: 'Your account is suspended on this server', code: 'ACCOUNT_SUSPENDED' });
});

it('another GraphQL code keeps the generic envelope and gets no code', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const result = await handleError({ error: refusal(403, 'FORBIDDEN'), status: 500, message: 'Internal Error', event: {} as never });
  expect(result).not.toHaveProperty('code');
});
