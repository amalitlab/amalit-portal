/**
 * portal#3752: the account page answered HTTP 200 for a suspended person while every other /app page answered 403. Its load
 * swallows its own refused reads (`me`, the sign-in list), so it reaches its return carrying a streamed answer, and a response
 * that streams goes out without the status it rendered. The load re-throws the app layout's 403 (`parent()`) before it returns.
 */
import { error } from '@sveltejs/kit';
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { suspendedErrorBody } from '$lib/suspension';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
vi.mock('$lib/server/sign-in-source', () => ({ signInSource: () => ({ read: async () => { throw refused(); } }) }));
vi.mock('$lib/server/signing-capability', () => ({ deploymentCapabilities: async () => new Set<string>() }));

function refused() {
  return new ClientError(
    { status: 403, headers: new Headers(), body: '', errors: [new GraphQLError('suspended', { extensions: { code: 'ACCOUNT_SUSPENDED' } })] },
    { query: 'q' },
  );
}

/** What the app layout throws for a suspended person. `error()` always throws; the fallback only keeps a changed helper loud. */
function layoutRefusal(): unknown {
  try {
    error(403, suspendedErrorBody());
  } catch (e) {
    return e;
  }
  throw new Error('error() did not throw');
}

const event = (parent: () => Promise<unknown>) =>
  ({ locals: { token: 't', user: { id: 'u1' } }, url: new URL('http://x/app/account'), parent }) as never;

beforeEach(() => {
  request.mockReset();
  request.mockRejectedValue(refused());
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('account load: a suspended person (#3752)', () => {
  it('rejects with the layout\'s 403 and the code although its own reads were refused and swallowed', async () => {
    const { load } = await import('./+page.server');
    const thrown = layoutRefusal();
    await expect(load(event(async () => { throw thrown; }))).rejects.toBe(thrown);
    expect(thrown).toMatchObject({ status: 403, body: { code: 'ACCOUNT_SUSPENDED' } });
  });

  it('without the layout\'s refusal the same load still returns (its own catches hold), so only the layout\'s await raises the 403', async () => {
    const { load } = await import('./+page.server');
    await expect(load(event(async () => ({})))).resolves.toBeTruthy();
  });
});
