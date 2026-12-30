/** portal#3753: an error thrown in the browser (a universal load, a component) that carries ACCOUNT_SUSPENDED shows the suspended page. */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { afterEach, expect, it, vi } from 'vitest';
import { handleError } from './hooks.client';

afterEach(() => vi.restoreAllMocks());

const refusal = (code: string) =>
  new ClientError({ status: 403, headers: new Headers(), body: '', errors: [new GraphQLError('server prose', { extensions: { code } })] }, { query: 'q', variables: { secret: 'v' } });

const call = (error: unknown) => (handleError as (i: never) => unknown)({ error, event: {}, status: 500, message: 'Internal Error' } as never);

it('carries the code and the page heading, nothing of the server prose, and still logs without the variables', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await call(refusal('ACCOUNT_SUSPENDED'))).toStrictEqual({ message: 'Your account is suspended', code: 'ACCOUNT_SUSPENDED' });
  expect(log).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret|server prose/);
});

it('any other error keeps the default message, gets no code, and is logged (the hook replaces Kit\'s logger)', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await call(refusal('FORBIDDEN'))).toStrictEqual({ message: 'Internal Error' });
  expect(await call(new Error('boom'))).toStrictEqual({ message: 'Internal Error' });
  expect(log).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(log.mock.calls[0])).not.toMatch(/secret|server prose/);
  expect(JSON.stringify(log.mock.calls[1])).toContain('boom');
});
