/**
 * portal#3746: a suspended person's `me` is answered 403 + ACCOUNT_SUSPENDED. The root layout says so (and keeps the
 * sign-in: no cookie is dropped) instead of calling it an outage; a real outage keeps today's message.
 */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

beforeEach(() => {
  mockRequest.mockReset();
});

function event(impersonating = false) {
  const deleted: string[] = [];
  return {
    locals: { token: 'tok', user: { id: 'u1', roles: ['user'] }, impersonation: impersonating ? { adminId: 'admin-1' } : null },
    deleted,
    cookies: { delete: (name: string) => deleted.push(name) },
  };
}

async function rootLoad(ev: ReturnType<typeof event>) {
  const { load } = await import('./+layout.server');
  return load(ev as never);
}

const refusal = (status: number, code?: string) =>
  new ClientError(
    { status, headers: new Headers(), body: '', ...(code ? { errors: [new GraphQLError('refused', { extensions: { code } })] } : {}) },
    { query: 'query Me' },
  );

describe('root layout: ACCOUNT_SUSPENDED (#3746)', () => {
  it('answers suspended, with no user, and does not drop the sign-in', async () => {
    mockRequest.mockRejectedValueOnce(refusal(403, 'ACCOUNT_SUSPENDED'));
    const ev = event();
    expect(await rootLoad(ev)).toEqual({ user: null, suspended: true });
    expect(ev.deleted).toEqual([]);
  });

  it('under impersonation it also keeps both cookies (the page is about the credential that was refused)', async () => {
    mockRequest.mockRejectedValueOnce(refusal(403, 'ACCOUNT_SUSPENDED'));
    const ev = event(true);
    expect(await rootLoad(ev)).toEqual({ user: null, suspended: true });
    expect(ev.deleted).toEqual([]);
  });

  it('a 403 without the code is still an outage 503: the status alone never picks the page', async () => {
    mockRequest.mockRejectedValueOnce(refusal(403));
    await expect(rootLoad(event())).rejects.toMatchObject({ status: 503, body: { message: 'Unable to verify your sign-in. Please try again.' } });
  });

  it.each([
    ['HTTP 503', () => refusal(503)],
    ['HTTP 500 internal', () => refusal(500, 'INTERNAL_SERVER_ERROR')],
    ['network failure', () => new TypeError('fetch failed')],
  ])('%s keeps today\'s 503 message and the cookies', async (_name, make) => {
    mockRequest.mockRejectedValueOnce(make());
    const ev = event();
    await expect(rootLoad(ev)).rejects.toMatchObject({ status: 503, body: { message: 'Unable to verify your sign-in. Please try again.' } });
    expect(ev.deleted).toEqual([]);
  });

  it('an authentication refusal still drops the cookie, as before', async () => {
    mockRequest.mockRejectedValueOnce(refusal(401, 'UNAUTHENTICATED'));
    const ev = event();
    expect(await rootLoad(ev)).toEqual({ user: null, sessionCleared: true });
    expect(ev.deleted).toEqual(['hadron_token']);
  });

  it('a signed-out visitor sends no request and is not shown the page', async () => {
    const ev = event();
    (ev.locals as { token: string | null }).token = null;
    expect(await rootLoad(ev)).toEqual({ user: null });
    expect(mockRequest).not.toHaveBeenCalled();
  });
});
