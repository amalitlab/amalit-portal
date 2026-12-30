/**
 * portal#3746: under /app a suspended person gets the suspended page, not today's sign-in bounce and not an outage.
 * The app layout turns the server's ACCOUNT_SUSPENDED (from its own `me`, or from the root layout) into a 403 that
 * carries the code; the error boundaries render the page from it. Re-run on every navigation, so a suspension that
 * starts while a page is open lands on the same page at the next request.
 */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockMe = vi.fn();
const mockOrgs = vi.fn();
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({
    request: async (query: string) => (query.includes('organizations(') ? mockOrgs(query) : mockMe(query)),
  }),
}));

beforeEach(() => {
  mockMe.mockReset();
  mockOrgs.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const refusal = (code: string) =>
  new ClientError({ status: 403, headers: new Headers(), body: '', errors: [new GraphQLError('refused', { extensions: { code } })] }, { query: 'q' });

function ev(root: Record<string, unknown>) {
  return {
    locals: { user: { id: 'user-1', roles: ['user'], githubUsername: 'gh' }, token: 'test-token', impersonation: null },
    url: new URL('http://localhost/app/dashboard'),
    params: {},
    parent: async () => root,
    cookies: { get: () => undefined, set: () => {}, delete: () => {} },
  };
}

async function run(root: Record<string, unknown>) {
  const { load } = await import('./+layout.server');
  try {
    await load(ev(root) as never);
  } catch (e) {
    return e as { status?: number; location?: string; body?: unknown };
  }
  return null;
}

const SUSPENDED_BODY = { message: 'Your account is suspended', code: 'ACCOUNT_SUSPENDED' };

describe('app layout: ACCOUNT_SUSPENDED (#3746)', () => {
  it('the root layout said suspended: a 403 with the code, not the sign-in redirect', async () => {
    // Both reads answer: only the root layout's flag can raise the 403 here.
    mockMe.mockResolvedValue({ me: { id: 'user-1' } });
    mockOrgs.mockResolvedValue({ organizations: [] });
    const thrown = await run({ user: null, suspended: true });
    expect(thrown).toMatchObject({ status: 403, body: expect.objectContaining({ code: 'ACCOUNT_SUSPENDED' }) });
    expect(thrown?.location).toBeUndefined();
  });

  it('a suspension that starts after the root layout ran: its own `me` is refused, same 403', async () => {
    mockMe.mockRejectedValue(refusal('ACCOUNT_SUSPENDED'));
    mockOrgs.mockResolvedValue({ organizations: [] });
    const thrown = await run({ user: { id: 'user-1' } });
    expect(thrown).toMatchObject({ status: 403, body: expect.objectContaining({ code: 'ACCOUNT_SUSPENDED' }) });
  });

  it('the organizations read alone refused is the same page', async () => {
    mockMe.mockResolvedValue({ me: { id: 'user-1' } });
    mockOrgs.mockRejectedValue(refusal('ACCOUNT_SUSPENDED'));
    const thrown = await run({ user: { id: 'user-1' } });
    expect(thrown).toMatchObject({ status: 403, body: expect.objectContaining({ code: 'ACCOUNT_SUSPENDED' }) });
  });

  it('another refusal code is not the suspended page: the app still loads with the blank handle fallback', async () => {
    mockMe.mockRejectedValue(refusal('FORBIDDEN'));
    mockOrgs.mockResolvedValue({ organizations: [] });
    expect(await run({ user: { id: 'user-1' } })).toBeNull();
  });

  it('without the flag or the code the signed-out bounce is unchanged', async () => {
    mockMe.mockResolvedValue({ me: null });
    mockOrgs.mockResolvedValue({ organizations: [] });
    const thrown = await run({ user: null });
    expect(thrown).toMatchObject({ status: 303 });
    expect(thrown?.location).toContain('/signin');
  });

  it('the thrown body carries only the page copy and the code, nothing about who or why', async () => {
    mockMe.mockRejectedValue(refusal('ACCOUNT_SUSPENDED'));
    mockOrgs.mockResolvedValue({ organizations: [] });
    const thrown = await run({ user: { id: 'user-1' } });
    expect(thrown?.body).toEqual(SUSPENDED_BODY);
    expect(Object.keys(thrown?.body as object).sort()).toEqual(['code', 'message']);
  });
});
