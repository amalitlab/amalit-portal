/**
 * portal#3753: the shared helper every form action and loader reads a failed request through. A suspended person's
 * refusal (the code ACCOUNT_SUSPENDED) must not become the action's generic failure text: on the server it sends the
 * person to the page that shows the suspended page; every other failure keeps its text.
 */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { extractGqlError, extractGqlErrorCode, gqlErrorBody, internalErrorText } from './gql-error';

const refusal = (status: number, code?: string) =>
  new ClientError(
    { status, headers: new Headers(), body: '', ...(code ? { errors: [new GraphQLError('refused', { extensions: { code } })] } : {}) },
    { query: 'mutation Secret', variables: { secret: 'v' } },
  );

function thrownBy(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
}

describe('extractGqlError on the server: ACCOUNT_SUSPENDED (#3753)', () => {
  it('sends a suspended person to /app/suspended with a 303, instead of returning failure text', () => {
    const thrown = thrownBy(() => extractGqlError(refusal(403, 'ACCOUNT_SUSPENDED'), 'Failed to create organization'));
    expect(isRedirect(thrown)).toBe(true);
    expect(thrown).toMatchObject({ status: 303, location: '/app/suspended' });
  });

  it('under the known-refusals option too: a caller naming other codes does not swallow it', () => {
    const thrown = thrownBy(() => extractGqlError(refusal(403, 'ACCOUNT_SUSPENDED'), 'x', ['CONFLICT', 'ACCOUNT_SUSPENDED']));
    expect(thrown).toMatchObject({ status: 303, location: '/app/suspended' });
  });

  it('the code reader still answers the code (callers branch on it first)', () => {
    expect(extractGqlErrorCode(refusal(403, 'ACCOUNT_SUSPENDED'))).toBe('ACCOUNT_SUSPENDED');
  });

  it.each([
    ['a 403 without the code', refusal(403), 'Failed'],
    ['FORBIDDEN', refusal(403, 'FORBIDDEN'), 'refused'],
    ['a 503', refusal(503), 'Failed'],
    ['an internal error', refusal(500, 'INTERNAL_SERVER_ERROR'), internalErrorText()],
    ['a network failure', new TypeError('fetch failed'), 'fetch failed'],
  ])('%s keeps its text and does not redirect', (_name, err, text) => {
    expect(extractGqlError(err, 'Failed')).toBe(text);
  });
});

describe('gqlErrorBody: ACCOUNT_SUSPENDED (#3753)', () => {
  it('carries the code and the page heading, nothing of the server prose', () => {
    expect(gqlErrorBody(refusal(403, 'ACCOUNT_SUSPENDED'), 'Could not load')).toStrictEqual({
      message: 'Your account is suspended',
      code: 'ACCOUNT_SUSPENDED',
    });
  });

  it('another failure keeps the envelope without a code', () => {
    expect(gqlErrorBody(refusal(403, 'FORBIDDEN'), 'Could not load')).toStrictEqual({ message: internalErrorText() });
    expect(gqlErrorBody(refusal(503), 'Could not load')).toStrictEqual({ message: 'Could not load' });
  });
});
