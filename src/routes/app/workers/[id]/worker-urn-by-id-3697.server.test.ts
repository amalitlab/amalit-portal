/**
 * portal#3697 (amalit-server#8884, W10 of epic #6382): a Worker's URN text changes when it is renamed, with no alias, and a
 * freed slug may later name a DIFFERENT Worker. So a Worker is keyed by its id, never by URN text.
 *
 * The worker page can be opened at a URN-spelled route. Every action on the page (change agent, retire, rename, boot pointer,
 * apply tickers) posts `params.id` back as the worker reference, so a page left open at a URN route would address whichever Worker
 * holds that slug by then. The loader therefore moves a URN-spelled route to the Worker's id, and a URN that no longer opens
 * anything says why.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError } from 'graphql-request';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({ request: (...args: unknown[]) => mockRequest(...args) }),
}));

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({ sessions: [], teamWorkItems: { items: [], total: 0 } });
});

const OLD_URN = 'hrn:worker:hadronmemory.com:hadron-dev-team:gil';
const WORKER = {
  hasLiveSession: false, id: 'w-1', appId: 'app-1', agentId: 'a-1', name: 'Gil', slug: 'gil',
  urn: 'hrn:worker:hadronmemory.com:hadron-dev-team:gil', role: 'portal-engineer', promptOverride: null, memoryId: 'mem-9',
  retiredAt: null, createdAt: '2026-08-16T09:00:00Z',
  agent: { id: 'a-1', name: 'Portal Engineer', urn: 'hrn:agent:x:pe', personaRole: 'portal-engineer' },
  app: { id: 'app-1', name: 'Hadron Dev Team', urn: 'hrn:app:hadronmemory.com:hadron-dev-team' },
};

function ev(id: string, search = '') {
  return {
    params: { id },
    url: new URL(`http://localhost/app/workers/${encodeURIComponent(id)}${search}`),
    locals: { user: { id: 'u1' }, token: 'tok' },
  } as never;
}

async function thrown(id: string, search = ''): Promise<{ status: number; location?: string; body?: { message?: string } }> {
  const { load } = await import('./+page.server');
  try {
    await load(ev(id, search));
  } catch (e) {
    return e as { status: number; location?: string; body?: { message?: string } };
  }
  throw new Error('Expected load to throw, but it returned normally');
}

function gqlError(code: string) {
  return new ClientError({ errors: [{ message: 'nope', extensions: { code } }], status: 200 } as never, { query: '' } as never);
}

describe('a URN-spelled worker route moves to the Worker’s id (#3697)', () => {
  it.each(['hrn', 'ama', 'urn'])('redirects a route spelled in the %s scheme to /app/workers/<id>, keeping the query', async (scheme) => {
    mockRequest.mockResolvedValueOnce({ worker: WORKER });
    const r = await thrown(`${scheme}:worker:hadronmemory.com:hadron-dev-team:gil`, '?tab=wake&view=source');
    expect(r.status).toBe(303);
    expect(r.location).toBe('/app/workers/w-1?tab=wake&view=source');
  });

  it('redirects to the id of the Worker that the URN resolves to now, never to a URN', async () => {
    mockRequest.mockResolvedValueOnce({ worker: { ...WORKER, id: 'w-other', name: 'Other', urn: OLD_URN } });
    const r = await thrown(OLD_URN);
    expect(r.location).toBe('/app/workers/w-other');
  });

  it('does not redirect a route that is already the id', async () => {
    mockRequest.mockResolvedValueOnce({ worker: WORKER });
    const { load } = await import('./+page.server');
    const data = (await load(ev('w-1'))) as { worker: { id: string } };
    expect(data.worker.id).toBe('w-1');
  });
});

describe('a URN that no longer opens a Worker says so (#3697)', () => {
  it.each(['WORKER_NOT_FOUND', 'NOT_FOUND', 'FORBIDDEN'])('a URN-spelled route answering %s is a 404 that says a rename changes the URN', async (code) => {
    mockRequest.mockRejectedValueOnce(gqlError(code));
    const r = await thrown(OLD_URN);
    expect(r.status).toBe(404);
    expect(r.body?.message).toMatch(/renamed/i);
    expect(r.body?.message).not.toContain('hrn:worker');
  });

  it('a URN-spelled route that resolves null says the same', async () => {
    mockRequest.mockResolvedValueOnce({ worker: null });
    const r = await thrown(OLD_URN);
    expect(r.body?.message).toMatch(/renamed/i);
  });

  it('an id that opens nothing keeps the plain message (it is not a rename)', async () => {
    mockRequest.mockResolvedValueOnce({ worker: null });
    const r = await thrown('w-gone');
    expect(r.status).toBe(404);
    expect(r.body?.message).not.toMatch(/renamed/i);
  });
});

describe('no action runs at a URN-spelled address (#3697, BLIND P2)', () => {
  // A page left open, or a scripted POST, at /app/workers/<old urn> after a rename would act on whoever holds that slug now.
  // Every action posts `params.id` as the worker reference, so each refuses a URN spelling before any read or write.
  it('lists the actions it guards', async () => {
    const { actions } = await import('./+page.server');
    expect(Object.keys(actions).sort()).toEqual([
      'applyTickerTemplates', 'changeWorkerAgent', 'deleteWorker', 'renameWorker', 'renameWorkerPreview', 'retireWorker',
      'setBootPrompt', 'setLeaveAlone', 'setLifecycle', 'updateSignature',
    ]);
  });

  it.each([
    'applyTickerTemplates', 'changeWorkerAgent', 'deleteWorker', 'renameWorker', 'renameWorkerPreview', 'retireWorker',
    'setBootPrompt', 'setLeaveAlone', 'setLifecycle', 'updateSignature',
  ])('%s refuses a URN-spelled address with a 409 and sends no request', async (name) => {
    const { actions } = await import('./+page.server');
    const run = (actions as Record<string, (e: never) => Promise<unknown>>)[name];
    const fd = new FormData();
    const event = {
      params: { id: OLD_URN },
      request: new Request(`http://localhost/app/workers/${encodeURIComponent(OLD_URN)}?/${name}`, { method: 'POST', body: fd }),
      locals: { user: { id: 'u1' }, token: 'tok' },
      url: new URL(`http://localhost/app/workers/${encodeURIComponent(OLD_URN)}`),
    } as never;
    mockRequest.mockClear();
    let status: number | undefined;
    try {
      const r = (await run(event)) as { status?: number } | undefined;
      status = r?.status;
    } catch (e) {
      status = (e as { status: number }).status;
    }
    expect(status).toBe(409);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('an id-spelled address still reaches the action (control)', async () => {
    const { actions } = await import('./+page.server');
    const event = {
      params: { id: 'w-1' },
      request: new Request('http://localhost/app/workers/w-1?/setLifecycle', { method: 'POST', body: new FormData() }),
      locals: { user: { id: 'u1' }, token: 'tok' },
      url: new URL('http://localhost/app/workers/w-1'),
    } as never;
    let status: number | undefined;
    try {
      const r = (await (actions as Record<string, (e: never) => Promise<unknown>>).setLifecycle(event)) as { status?: number } | undefined;
      status = r?.status;
    } catch (e) {
      status = (e as { status: number }).status;
    }
    expect(status).not.toBe(409);
  });
});
