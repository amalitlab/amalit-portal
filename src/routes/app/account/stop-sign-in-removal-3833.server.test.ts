/**
 * amalit-portal#3833: the stop action. It rides the portal's own form action path (CSRF-checked by kit), asks the server once, and
 * answers a closed set the notice words itself. An impersonated session never reaches the server from here.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stopRemoval = vi.fn();
vi.mock('$lib/server/sign-in-removals', () => ({ stopRemoval: (...a: unknown[]) => stopRemoval(...a) }));
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: vi.fn() }) }));

beforeEach(() => { stopRemoval.mockReset(); });

function ev(fields: Record<string, string>, over: { impersonation?: unknown } = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return {
    request: new Request('http://localhost/app/account?/stopSignInRemoval', { method: 'POST', body: fd }),
    locals: { user: { id: 'u1' }, token: 'tok', impersonation: over.impersonation ?? null },
    cookies: { get: () => undefined, set: () => {}, delete: () => {} },
  } as never;
}

async function run(fields: Record<string, string>, over: { impersonation?: unknown } = {}) {
  const { actions } = await import('./+page.server');
  const a = (actions as unknown as Record<string, (e: never) => Promise<unknown>>).stopSignInRemoval;
  expect(a).toBeTypeOf('function');
  return (await a(ev(fields, over))) as { status?: number; data?: { signInRemovalStop?: { id: string; kind: string } } } & { signInRemovalStop?: { id: string; kind: string } };
}

const outcome = (r: Awaited<ReturnType<typeof run>>) => r.signInRemovalStop ?? r.data?.signInRemovalStop;

describe('the stopSignInRemoval action (#3833)', () => {
  it('stops the request the form names and answers STOPPED with the provider', async () => {
    stopRemoval.mockResolvedValue({ id: 'r1', kind: 'stopped', provider: 'GOOGLE' });
    const r = await run({ requestId: 'r1' });
    expect(stopRemoval).toHaveBeenCalledWith('tok', 'r1');
    expect(outcome(r)).toEqual({ id: 'r1', kind: 'stopped', provider: 'GOOGLE' });
  });

  it('answers not-found as it is, for the page to say so plainly and reload', async () => {
    stopRemoval.mockResolvedValue({ id: 'r9', kind: 'not-found' });
    expect(outcome(await run({ requestId: 'r9' }))?.kind).toBe('not-found');
  });

  it.each([['failed'], ['refused']])('answers %s as it is', async (kind) => {
    stopRemoval.mockResolvedValue({ id: 'r1', kind });
    expect(outcome(await run({ requestId: 'r1' }))?.kind).toBe(kind);
  });

  it('a missing or empty request id asks nothing and answers not-found', async () => {
    expect(outcome(await run({}))?.kind).toBe('not-found');
    expect(outcome(await run({ requestId: '   ' }))?.kind).toBe('not-found');
    expect(stopRemoval).not.toHaveBeenCalled();
  });

  it('an impersonated session is refused here and asks the server nothing', async () => {
    const r = await run({ requestId: 'r1' }, { impersonation: { expiresAt: Date.now() + 60_000 } });
    expect(outcome(r)?.kind).toBe('refused');
    expect(stopRemoval).not.toHaveBeenCalled();
  });
});
