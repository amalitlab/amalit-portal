/**
 * portal#3306 (hadron-server#1077) — the worker page's rename actions and the loader's gate for
 * offering Rename. The server decides who may; the portal shapes the two calls and each refusal.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RENAME_WORKER_MUTATION, WORKER_HISTORY_COUNTS_QUERY } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: (...a: unknown[]) => mockRequest(...a) }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

beforeEach(() => {
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

function actionEvent(params: Record<string, string>, fields: Record<string, string> = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return { request: { formData: async () => fd }, params, locals: { token: 'tok', user: { id: 'u1' } } } as never;
}
const gqlError = (code: string, message = 'server text') => ({ response: { errors: [{ message, extensions: { code } }] } });
type Out = { status?: number; data?: Record<string, any>; renamePreview?: Record<string, any>; rename?: Record<string, any> };
const act = async (name: 'renameWorkerPreview' | 'renameWorker', fields: Record<string, string> = { name: 'Dara' }) => {
  const { actions } = await import('./+page.server');
  return actions[name]!(actionEvent({ id: 'w-1' }, fields)) as Promise<Out>;
};
const COUNTS = { sessions: 12, chatMessages: 340, workRecords: 7 };

describe('renameWorkerPreview: reads the counts and writes nothing', () => {
  it('reads the route’s worker (never a posted one) and returns the three numbers', async () => {
    mockRequest.mockResolvedValue({ workerHistoryCounts: { workerId: 'w-1', ...COUNTS } });
    const r = await act('renameWorkerPreview', { name: '  Dara ', workerRef: 'w-OTHER' });
    expect(mockRequest.mock.calls).toEqual([[WORKER_HISTORY_COUNTS_QUERY, { workerRef: 'w-1' }]]);
    expect(r).toEqual({ renamePreview: { key: 'w-1', name: 'Dara', counts: COUNTS } });
  });

  it('a failed counts read is counts: null (no confirm), and no rename is sent', async () => {
    mockRequest.mockRejectedValue(new Error('boom'));
    const r = await act('renameWorkerPreview');
    expect(r.status).toBe(502);
    expect(r.data!.renamePreview).toEqual({ key: 'w-1', name: 'Dara', counts: null });
    expect(mockRequest.mock.calls.some((c) => String(c[0]).includes('mutation'))).toBe(false);
  });

  it.each([
    ['WORKER_NOT_FOUND', 404],
    ['FORBIDDEN', 403],
    ['IMPERSONATION_READ_ONLY', 403],
    ['WORKER_RETIRED', 409],
  ])('%s from the read is a refusal with its code (no dialog, no counts), not a 502', async (code, status) => {
    mockRequest.mockRejectedValue(gqlError(code));
    const r = await act('renameWorkerPreview');
    expect(r.status).toBe(status);
    expect(r.data!.renamePreview).toMatchObject({ key: 'w-1', counts: null, refusal: { code, outcomeUnknown: false } });
  });

  it('WORKER_NOT_FOUND shows the server’s own text and adds no name or ref of its own', async () => {
    mockRequest.mockRejectedValue(gqlError('WORKER_NOT_FOUND', 'No such worker.'));
    const r = await act('renameWorkerPreview');
    expect(r.data!.renamePreview.refusal.message).toBe('No such worker.');
  });

  it('an unrecognised code stays a failed read: no refusal, counts null, 502', async () => {
    mockRequest.mockRejectedValue(gqlError('SOMETHING_NEW'));
    const r = await act('renameWorkerPreview');
    expect(r.status).toBe(502);
    expect(r.data!.renamePreview).toEqual({ key: 'w-1', name: 'Dara', counts: null });
  });

  it('a blank name is refused with its code and reads nothing', async () => {
    const r = await act('renameWorkerPreview', { name: '   ' });
    expect(mockRequest).not.toHaveBeenCalled();
    expect(r.status).toBe(400);
    expect(r.data!.renamePreview.refusal).toMatchObject({ code: 'WORKER_NAME_REQUIRED', outcomeUnknown: false });
  });
});

describe('renameWorker: the call', () => {
  it('sends ONE mutation: the route’s worker and the trimmed name, no instruction', async () => {
    mockRequest.mockResolvedValue({ renameWorker: { id: 'w-1', name: 'Dara', displayName: 'Dara', urn: 'hrn:worker:x:t:dara' } });
    const r = await act('renameWorker', { name: '  Dara ', workerRef: 'w-OTHER' });
    expect(mockRequest.mock.calls).toEqual([[RENAME_WORKER_MUTATION, { workerRef: 'w-1', name: 'Dara' }]]);
    expect(r).toEqual({ rename: { key: 'w-1', ok: true, name: 'Dara' } });
  });

  it('sends nothing for a blank name', async () => {
    const r = await act('renameWorker', { name: ' ' });
    expect(mockRequest).not.toHaveBeenCalled();
    expect(r.data!.rename.refusal.code).toBe('WORKER_NAME_REQUIRED');
  });

  const cases: Array<[string, number, RegExp]> = [
    ['WORKER_NAME_TAKEN', 409, /already taken by a live worker/i],
    ['WORKER_NAME_RESERVED', 400, /reserved/i],
    ['WORKER_NAME_RESERVED_TEAM_PREFIX', 400, /reserved/i],
    ['WORKER_NAME_CONFUSABLE', 409, /looks too much like/i],
    ['WORKER_NAME_REQUIRED', 400, /needs a name/i],
    ['WORKER_RETIRED', 409, /retired/i],
    ['FORBIDDEN', 403, /can.t rename this worker from this sign-in/i],
  ];
  it.each(cases)('%s is a definite refusal with its own words and its code', async (code, status, re) => {
    mockRequest.mockRejectedValue(gqlError(code));
    const r = await act('renameWorker');
    expect(r.status).toBe(status);
    expect(r.data!.rename.key).toBe('w-1');
    expect(r.data!.rename.refusal).toMatchObject({ code, outcomeUnknown: false });
    expect(r.data!.rename.refusal.message).toMatch(re);
    expect(r.data!.rename.refusal.message).not.toContain(code);
  });

  it('IMPERSONATION_READ_ONLY is a definite refusal that says why, with nothing written', async () => {
    mockRequest.mockRejectedValue(gqlError('IMPERSONATION_READ_ONLY'));
    const r = await act('renameWorker');
    expect(r.status).toBe(403);
    expect(r.data!.rename.refusal).toMatchObject({ code: 'IMPERSONATION_READ_ONLY', outcomeUnknown: false });
    expect(r.data!.rename.refusal.message).toMatch(/viewing as another user/i);
    expect(r.data!.rename.refusal.message).not.toMatch(/couldn.t tell/i);
  });

  it.each(['UNAUTHENTICATED', 'BAD_USER_INPUT'])('%s is a definite refusal, never "we couldn’t tell whether this worked"', async (code) => {
    mockRequest.mockRejectedValue(gqlError(code));
    const r = await act('renameWorker');
    expect(r.data!.rename.refusal).toMatchObject({ code, outcomeUnknown: false });
    expect(r.data!.rename.refusal.message).not.toMatch(/couldn.t tell/i);
    expect(r.data!.rename.refusal.message).toBe('This worker wasn’t renamed.');
  });

  it('FORBIDDEN does not read as "you do not manage this App"', async () => {
    mockRequest.mockRejectedValue(gqlError('FORBIDDEN'));
    expect((await act('renameWorker')).data!.rename.refusal.message).not.toMatch(/manage/i);
  });

  it('an unrecognised failure is outcome-unknown: sent once, told to reload', async () => {
    mockRequest.mockRejectedValue(gqlError('SOMETHING_NEW'));
    const r = await act('renameWorker');
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(r.data!.rename.refusal.outcomeUnknown).toBe(true);
    expect(r.data!.rename.refusal.message).toMatch(/reload/i);
  });
});

describe('loader: who is offered Rename', () => {
  const WORKER = {
    hasLiveSession: false, id: 'w-1', appId: 'app-1', agentId: 'a-1', name: 'Gil', slug: 'gil',
    urn: 'hrn:worker:x:team:gil', role: 'engineer', memoryId: 'm', retiredAt: null as string | null,
    agent: { id: 'a-1', name: 'Engineer', urn: 'hrn:agent:x:engineer' },
    app: { id: 'app-1', name: 'Team', urn: 'hrn:app:x:team' },
  };
  function wire(canManage: boolean, worker = WORKER) {
    mockRequest.mockImplementation(async (q: string) => {
      if (q.includes('query Worker(')) return { worker };
      if (q.includes('query SelfCanManage')) return { effectiveAccess: { canManage } };
      if (q.includes('appAgents')) return { app: { id: 'app-1', appAgents: [] } };
      return { sessions: [], teamWorkItems: { items: [], total: 0 }, worker: null };
    });
  }
  async function load(impersonation: unknown = null) {
    const { load } = await import('./+page.server');
    return (await load({ params: { id: 'w-1' }, url: new URL('http://localhost/app/workers/w-1'), locals: { user: { id: 'u1' }, token: 'tok', impersonation } } as never)) as Record<string, any>;
  }

  it('P1: a manager acting as themselves is offered Rename', async () => {
    wire(true);
    expect((await load()).canRenameWorker).toBe(true);
  });
  it('P1: an impersonating admin is not, even where the manage check says yes', async () => {
    wire(true);
    expect((await load({ sessionId: 's', actorUserId: 'admin', orgId: 'o', expiresAt: Date.now() + 1000 })).canRenameWorker).toBe(false);
  });
  it('P1: a non-manager is not', async () => {
    wire(false);
    expect((await load()).canRenameWorker).toBe(false);
  });
  it('a retired worker is not offered Rename (the server has not ruled on it)', async () => {
    wire(true, { ...WORKER, retiredAt: '1789430400000' });
    expect((await load()).canRenameWorker).toBe(false);
  });
});
