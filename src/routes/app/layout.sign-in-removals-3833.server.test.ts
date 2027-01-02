/**
 * amalit-portal#3833: the /app layout carries the pending sign-in removals to every signed-in page. It asks only for a session that is
 * the person as themselves (the server refuses anyone else), it never lets a failed read break the page, and a suspended account is
 * answered as every other refused read is (#3746).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError } from 'graphql-request';

const readRemovals = vi.fn();
vi.mock('$lib/server/sign-in-removals', () => ({ readSignInRemovals: (...a: unknown[]) => readRemovals(...a) }));
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({
    request: async (query: string) => (query.includes('organizations(')
      ? { organizations: { items: [], total: 0 } }
      : { me: { id: 'user-1', name: 'Una', handle: 'una', email: 'una@example.test', avatarUrl: null, githubUsername: null } }),
  }),
}));

beforeEach(() => { readRemovals.mockReset(); });

function ev(over: { impersonation?: unknown } = {}) {
  const jar = new Map<string, string>();
  return {
    locals: { user: { id: 'user-1', roles: ['user'], githubUsername: 'gh' }, token: 'tok', impersonation: over.impersonation ?? null },
    url: new URL('http://localhost/app/dashboard'),
    params: {},
    parent: async () => ({ user: { id: 'user-1' } }),
    cookies: { get: (n: string) => jar.get(n), set: (n: string, v: string) => { jar.set(n, v); }, delete: (n: string) => { jar.delete(n); }, getAll: () => [], serialize: (n: string, v: string) => `${n}=${v}` },
  } as never;
}

async function run(over: { impersonation?: unknown } = {}) {
  const { load } = await import('./+layout.server');
  return (await load(ev(over))) as unknown as { signInRemovals: unknown };
}

const open = { kind: 'ok', open: [{ id: 'r1', provider: 'GOOGLE', effectiveAt: '2027-01-09T09:00:00Z' }] };

describe('/app layout: pending sign-in removals (#3833)', () => {
  it('hands the open requests to every page', async () => {
    readRemovals.mockResolvedValue(open);
    expect((await run()).signInRemovals).toEqual(open);
    expect(readRemovals).toHaveBeenCalledWith('tok');
  });

  it('with none open it hands over an empty list (nothing is shown)', async () => {
    readRemovals.mockResolvedValue({ kind: 'ok', open: [] });
    expect((await run()).signInRemovals).toEqual({ kind: 'ok', open: [] });
  });

  it('an impersonated session asks nothing and shows nothing (the portal\'s own impersonation state; the server refuses it anyway)', async () => {
    readRemovals.mockResolvedValue(open);
    const data = await run({ impersonation: { expiresAt: Date.now() + 60_000 } });
    expect(data.signInRemovals).toBeNull();
    expect(readRemovals).not.toHaveBeenCalled();
  });

  it('a failed read is handed over as failed and the page still loads', async () => {
    readRemovals.mockResolvedValue({ kind: 'failed' });
    expect((await run()).signInRemovals).toEqual({ kind: 'failed' });
  });

  it('a read that throws anything but a suspension also leaves the page loading, as failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    readRemovals.mockRejectedValue(new Error('boom'));
    expect((await run()).signInRemovals).toEqual({ kind: 'failed' });
  });

  it('a suspended account is answered 403 like the layout\'s other reads', async () => {
    const suspended = new ClientError({ errors: [{ message: 'suspended', extensions: { code: 'ACCOUNT_SUSPENDED' } }], status: 200 } as never, { query: '' } as never);
    readRemovals.mockRejectedValue(suspended);
    await expect(run()).rejects.toMatchObject({ status: 403 });
  });
});
