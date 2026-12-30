/**
 * portal#3746: the suspended-account page is chosen by the server's code, never by a status alone, and never by
 * anything but a server answer to a request carrying a credential.
 */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { describe, expect, it } from 'vitest';
import { isAccountSuspended } from './suspension';

const refusal = (status: number, code?: string, extraCodes: string[] = []) =>
  new ClientError(
    {
      status,
      headers: new Headers(),
      body: '',
      errors: [code, ...extraCodes].filter((c): c is string => !!c).map((c) => new GraphQLError('refused', { extensions: { code: c } })),
    },
    { query: 'query Me' },
  );

describe('isAccountSuspended (#3746)', () => {
  it('is true for the server code ACCOUNT_SUSPENDED', () => {
    expect(isAccountSuspended(refusal(403, 'ACCOUNT_SUSPENDED'))).toBe(true);
  });

  it('is true when the code is one of several errors', () => {
    expect(isAccountSuspended(refusal(403, 'SOMETHING_ELSE', ['ACCOUNT_SUSPENDED']))).toBe(true);
  });

  it('is false for a 403 without the code: a status alone never picks the page', () => {
    expect(isAccountSuspended(refusal(403))).toBe(false);
    expect(isAccountSuspended(refusal(403, 'FORBIDDEN'))).toBe(false);
  });

  it('is false for other codes, an outage, a network failure and non-errors', () => {
    expect(isAccountSuspended(refusal(401, 'UNAUTHENTICATED'))).toBe(false);
    expect(isAccountSuspended(refusal(503))).toBe(false);
    expect(isAccountSuspended(refusal(500, 'INTERNAL_SERVER_ERROR'))).toBe(false);
    expect(isAccountSuspended(new TypeError('fetch failed'))).toBe(false);
    expect(isAccountSuspended(null)).toBe(false);
    expect(isAccountSuspended(undefined)).toBe(false);
    expect(isAccountSuspended({ response: { errors: 'ACCOUNT_SUSPENDED' } })).toBe(false);
  });

  it('does not take the word from a message: only extensions.code counts', () => {
    const e = new ClientError({ status: 403, headers: new Headers(), body: '', errors: [new GraphQLError('ACCOUNT_SUSPENDED')] }, { query: 'q' });
    expect(isAccountSuspended(e)).toBe(false);
  });
});
