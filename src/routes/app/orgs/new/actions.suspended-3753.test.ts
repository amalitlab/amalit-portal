/**
 * portal#3753, the action pattern most actions follow: `try { request } catch (e) { code branch first, then
 * extractGqlError(e, fallback) }`. A suspended person's refusal reaches the helper and leaves the action as the
 * redirect to /app/suspended, whatever branch the action tries first.
 */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { isRedirect } from '@sveltejs/kit';
import { beforeEach, expect, it, vi } from 'vitest';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

beforeEach(() => {
  mockRequest.mockReset();
});

const refusal = (status: number, code: string) =>
  new ClientError({ status, headers: new Headers(), body: '', errors: [new GraphQLError('refused', { extensions: { code } })] }, { query: 'q' });

async function submit() {
  const { actions } = await import('./+page.server');
  const body = new FormData();
  body.set('name', 'Acme');
  body.set('urn', 'acme.com');
  const request = new Request('http://localhost/app/orgs/new', { method: 'POST', body });
  try {
    return await (actions.default as (e: never) => Promise<unknown>)({ request, locals: { token: 't' } } as never);
  } catch (e) {
    return e;
  }
}

it('a suspended refusal leaves the action as the redirect, not as a form message', async () => {
  mockRequest.mockRejectedValue(refusal(403, 'ACCOUNT_SUSPENDED'));
  const out = await submit();
  expect(isRedirect(out)).toBe(true);
  expect(out).toMatchObject({ status: 303, location: '/app/suspended' });
});

it('another refusal is still the action\'s own form message (control)', async () => {
  mockRequest.mockRejectedValue(refusal(403, 'CONFLICT'));
  const out = (await submit()) as { status?: number };
  expect(isRedirect(out)).toBe(false);
  expect(out).toMatchObject({ status: 409 });
});
