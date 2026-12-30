/** portal#3753: an error thrown in the browser (a universal load, a component) that carries ACCOUNT_SUSPENDED shows the suspended page. */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { expect, it, vi } from 'vitest';
import { handleError } from './hooks.client';

const refusal = (code: string) =>
  new ClientError({ status: 403, headers: new Headers(), body: '', errors: [new GraphQLError('server prose', { extensions: { code } })] }, { query: 'q', variables: { secret: 'v' } });

const call = (error: unknown) => (handleError as (i: never) => unknown)({ error, event: {}, status: 500, message: 'Internal Error' } as never);

it('carries the code and the page heading, nothing of the server prose', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await call(refusal('ACCOUNT_SUSPENDED'))).toEqual({ message: 'Your account is suspended', code: 'ACCOUNT_SUSPENDED' });
});

it('any other error keeps the default message and gets no code', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const out = (await call(refusal('FORBIDDEN'))) as Record<string, unknown>;
  expect(out).toEqual({ message: 'Internal Error' });
  expect(await call(new Error('boom'))).toEqual({ message: 'Internal Error' });
});
