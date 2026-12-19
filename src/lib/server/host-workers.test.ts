import { describe, expect, it, vi } from 'vitest';
import { HOST_WORKER_PAGE_SIZE, HOST_WORKER_VIEW_QUERY, loadHostWorkers } from './host-workers';

const clientOf = (request: (q: string, v: Record<string, unknown>) => Promise<unknown>) => ({ request }) as never;
const gqlError = (code: string) => Object.assign(new Error(code), { response: { errors: [{ extensions: { code } }] } });
const page = { hostWorkerView: { items: [], total: 0, hasMore: false } };

describe('loadHostWorkers', () => {
  it('asks for 20 workers a page unless told otherwise, at the offset', async () => {
    const request = vi.fn(async () => page);
    await loadHostWorkers(clientOf(request), 'app-1', 40);
    expect(HOST_WORKER_PAGE_SIZE).toBe(20);
    expect(request).toHaveBeenCalledWith(HOST_WORKER_VIEW_QUERY, { appRef: 'app-1', limit: 20, offset: 40 });
  });
  it('an empty page is ok, not a refusal', async () => {
    expect(await loadHostWorkers(clientOf(async () => page), 'a', 0)).toEqual({ kind: 'ok', page: page.hostWorkerView });
  });
  // The codes are the server's: hostWorkerView reads through withReadableApp, which answers APP_NOT_FOUND for a missing or
  // unseen App (the same refusal as hostRegistrations), and FORBIDDEN only to a host key (hadron-server resolvers.hostAssignment.ts).
  it.each(['FORBIDDEN', 'NOT_FOUND', 'APP_NOT_FOUND'])('%s is the one refusal', async (code) => {
    expect(await loadHostWorkers(clientOf(async () => { throw gqlError(code); }), 'a', 0)).toEqual({ kind: 'refused' });
  });
  it('a null page with no error is failed, not a crash', async () => {
    expect(await loadHostWorkers(clientOf(async () => ({ hostWorkerView: null })), 'a', 0)).toEqual({ kind: 'failed' });
  });
  it('an outage is failed, and carries no server text', async () => {
    const r = await loadHostWorkers(clientOf(async () => { throw new Error('boom secret'); }), 'a', 0);
    expect(r).toEqual({ kind: 'failed' });
  });
  it('selects the worker URN (hadron-server#7227), as its own field beside workerId', () => {
    expect(HOST_WORKER_VIEW_QUERY).toMatch(/\bworkerUrn\b/);
  });
  it('selects the per-list totals and truncated flags', () => {
    for (const f of ['placedHostsTotal', 'placedHostsTruncated', 'registeredOnlyTotal', 'registeredOnlyTruncated', 'lostAt', 'refreshedAt', 'workerId']) {
      expect(HOST_WORKER_VIEW_QUERY).toContain(f);
    }
  });
});
