/** amalit-portal#3833: the server reads and the stop, against a mocked `mySignInRemovals` and `stopSignInRemoval`. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError } from 'graphql-request';
import { MY_SIGN_IN_REMOVALS_QUERY, STOP_SIGN_IN_REMOVAL_MUTATION } from '$lib/server/queries';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: (...a: unknown[]) => request(...a) }) }));

const gqlError = (code: string | null, message = 'nope') =>
  new ClientError({ errors: [{ message, extensions: code ? { code } : {} }], status: 200 } as never, { query: '' } as never);

beforeEach(() => { request.mockReset(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('readSignInRemovals', () => {
  it('returns the OPEN requests', async () => {
    const { readSignInRemovals } = await import('./sign-in-removals');
    request.mockResolvedValueOnce({ mySignInRemovals: [
      { id: 'r1', provider: 'APPLE', requestedAt: '2027-01-02T09:00:00Z', effectiveAt: '2027-01-09T09:00:00Z', state: 'OPEN' },
      { id: 'r0', provider: 'GOOGLE', requestedAt: '2026-12-01T09:00:00Z', effectiveAt: '2026-12-08T09:00:00Z', state: 'STOPPED' },
    ] });
    expect(await readSignInRemovals('tok')).toEqual({ kind: 'ok', open: [{ id: 'r1', provider: 'APPLE', effectiveAt: '2027-01-09T09:00:00Z' }] });
    expect(request.mock.calls[0][0]).toBe(MY_SIGN_IN_REMOVALS_QUERY);
  });

  it('with no open request the answer is ok and empty: nothing is shown', async () => {
    const { readSignInRemovals } = await import('./sign-in-removals');
    request.mockResolvedValueOnce({ mySignInRemovals: [] });
    expect(await readSignInRemovals('tok')).toEqual({ kind: 'ok', open: [] });
  });

  it('an older server (no such field) is a failed read, reported, and never a throw', async () => {
    const { readSignInRemovals } = await import('./sign-in-removals');
    request.mockRejectedValueOnce(gqlError('GRAPHQL_VALIDATION_FAILED', 'Cannot query field "mySignInRemovals" on type "Query".'));
    expect(await readSignInRemovals('tok')).toEqual({ kind: 'failed' });
    expect(console.error).toHaveBeenCalled();
  });

  it.each([['a transport failure', new Error('socket hang up')], ['a refusal', gqlError('FORBIDDEN')]])('%s is a failed read, reported', async (_n, err) => {
    const { readSignInRemovals } = await import('./sign-in-removals');
    request.mockRejectedValueOnce(err);
    expect(await readSignInRemovals('tok')).toEqual({ kind: 'failed' });
    expect(console.error).toHaveBeenCalled();
  });

  it('a suspended account\'s refusal is re-thrown, so the layout answers it like every other refused read', async () => {
    const { readSignInRemovals } = await import('./sign-in-removals');
    const suspended = gqlError('ACCOUNT_SUSPENDED');
    request.mockRejectedValueOnce(suspended);
    await expect(readSignInRemovals('tok')).rejects.toBe(suspended);
  });
});

describe('stopRemoval', () => {
  const stopped = { id: 'r1', provider: 'GOOGLE', requestedAt: '2027-01-02T09:00:00Z', effectiveAt: '2027-01-09T09:00:00Z', state: 'STOPPED' };

  it('STOPPED: the sign-in stays', async () => {
    const { stopRemoval } = await import('./sign-in-removals');
    request.mockResolvedValueOnce({ stopSignInRemoval: stopped });
    expect(await stopRemoval('tok', 'r1')).toEqual({ id: 'r1', kind: 'stopped', provider: 'GOOGLE' });
    expect(request).toHaveBeenCalledWith(STOP_SIGN_IN_REMOVAL_MUTATION, { requestId: 'r1' });
  });

  it('the same stop again is STOPPED again (idempotent on this side)', async () => {
    const { stopRemoval } = await import('./sign-in-removals');
    request.mockResolvedValue({ stopSignInRemoval: stopped });
    expect((await stopRemoval('tok', 'r1')).kind).toBe('stopped');
    expect((await stopRemoval('tok', 'r1')).kind).toBe('stopped');
  });

  it('SIGN_IN_REMOVAL_NOT_FOUND is the plain "no longer exists"', async () => {
    const { stopRemoval } = await import('./sign-in-removals');
    request.mockRejectedValueOnce(gqlError('SIGN_IN_REMOVAL_NOT_FOUND'));
    expect(await stopRemoval('tok', 'r9')).toEqual({ id: 'r9', kind: 'not-found' });
  });

  it('an answer that is not STOPPED (applied or dropped meanwhile) is not a stop', async () => {
    const { stopRemoval } = await import('./sign-in-removals');
    request.mockResolvedValueOnce({ stopSignInRemoval: { ...stopped, state: 'APPLIED' } });
    expect((await stopRemoval('tok', 'r1')).kind).toBe('not-found');
  });

  it('FORBIDDEN (an impersonated or keyed session) is a refusal', async () => {
    const { stopRemoval } = await import('./sign-in-removals');
    request.mockRejectedValueOnce(gqlError('FORBIDDEN'));
    expect((await stopRemoval('tok', 'r1')).kind).toBe('refused');
  });

  it('any other failure is a failed stop, reported', async () => {
    const { stopRemoval } = await import('./sign-in-removals');
    request.mockRejectedValueOnce(new Error('boom'));
    expect((await stopRemoval('tok', 'r1')).kind).toBe('failed');
    expect(console.error).toHaveBeenCalled();
  });
});
