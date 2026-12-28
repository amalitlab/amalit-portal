/**
 * portal#3714: the page's compile, review and approve actions. Pick parsing, the typed "too many" refusal (and only that one), and a failed
 * identity read told apart from a signed-out session.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

class TooManyRowsError extends Error {}
const bulk = {
  compileRows: vi.fn(async () => [{ key: 'agent:a1', state: 'built', revision: 5, text: 'Built' }]),
  reviewRows: vi.fn(async () => ({ entries: [], skipped: [] })),
  approveRows: vi.fn(async (_c: unknown, _s: unknown, picks: unknown[]) => picks.map((_p, i) => ({ key: `k${i}`, state: 'approved', revision: 1, text: 'ok' }))),
  listBulkRows: vi.fn(async () => ({ rows: [], complete: true })),
  readSignedNodes: vi.fn(async () => new Map()),
};
vi.mock('$lib/server/boot-bulk', () => ({ ...bulk, TooManyRowsError, get default() { return bulk; } }));
let meFails = false;
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({
    request: async (doc: string) => {
      if (meFails) throw new Error('server down');
      if (/organizations/.test(doc)) return { organizations: { total: 0, items: [] } };
      return { me: { id: 'u1' } };
    },
  }),
}));
vi.mock('$lib/server/signing-capability', () => ({ deploymentOffersSigning: async () => false }));

const form = (fields: Array<[string, string]>) => {
  const fd = new FormData();
  fields.forEach(([k, v]) => fd.append(k, v));
  return fd;
};
const run = async (name: 'compile' | 'review' | 'approve', fd: FormData, token: string | null = 't') => {
  const { actions } = await import('./+page.server');
  return (actions[name] as any)({ request: { formData: async () => fd }, locals: { token } });
};

beforeEach(() => {
  meFails = false;
  Object.values(bulk).forEach((f) => f.mockClear());
});

describe('actions', () => {
  it('compile with nothing selected asks for a selection and sends nothing', async () => {
    expect(await run('compile', form([]))).toMatchObject({ status: 400 });
    expect(bulk.compileRows).not.toHaveBeenCalled();
  });

  it('the typed "too many" refusal says so, and any other failure does not borrow that reason', async () => {
    bulk.compileRows.mockRejectedValueOnce(new TooManyRowsError('x'));
    const many = await run('compile', form([['key', 'agent:a1']]));
    expect(many).toMatchObject({ status: 400 });
    expect(JSON.stringify(many)).toContain('more rows');
    bulk.compileRows.mockRejectedValueOnce(new Error('boom'));
    const other = await run('compile', form([['key', 'agent:a1']]));
    expect(other).toMatchObject({ status: 500 });
    expect(JSON.stringify(other)).not.toContain('more rows');
    bulk.reviewRows.mockRejectedValueOnce(new Error('boom'));
    expect(await run('review', form([['key', 'agent:a1']]))).toMatchObject({ status: 500 });
    bulk.approveRows.mockRejectedValueOnce(new Error('boom'));
    expect(await run('approve', form([['pick', 'agent:a1|n1|4']]))).toMatchObject({ status: 500 });
  });

  it('approve parses key|nodeId|revision and refuses a malformed pick before anything is sent', async () => {
    const ok = await run('approve', form([['pick', 'agent:a1|n1|4'], ['pick', 'app:p1:a1|n2|7']]));
    expect(ok).toMatchObject({ outcomes: expect.any(Array) });
    expect(bulk.approveRows.mock.calls[0]![2]).toEqual([{ key: 'agent:a1', nodeId: 'n1', revision: 4 }, { key: 'app:p1:a1', nodeId: 'n2', revision: 7 }]);
    bulk.approveRows.mockClear();
    for (const bad of ['agent:a1|n1', 'agent:a1|n1|', 'agent:a1|n1|x', 'agent:a1|n1|4|extra', '|n1|4', 'agent:a1||4']) {
      expect(await run('approve', form([['pick', bad]])), bad).toMatchObject({ status: 400 });
    }
    expect(bulk.approveRows).not.toHaveBeenCalled();
  });

  it('approve with no picks sends nothing', async () => {
    expect(await run('approve', form([]))).toMatchObject({ status: 400 });
    expect(bulk.approveRows).not.toHaveBeenCalled();
  });

  it('a signed-out session and a failed identity read are different answers', async () => {
    expect(await run('compile', form([['key', 'agent:a1']]), null)).toMatchObject({ status: 401 });
    meFails = true;
    const down = await run('compile', form([['key', 'agent:a1']]));
    expect(down).toMatchObject({ status: 503 });
    expect(JSON.stringify(down)).not.toContain('session has ended');
    expect(bulk.compileRows).not.toHaveBeenCalled();
  });

  it('the load sends a signed-out visitor to sign in, but answers a failed identity read with an error page, not a redirect', async () => {
    const { load } = await import('./+page.server');
    await expect((load as any)({ locals: { token: null } })).rejects.toMatchObject({ status: 303 });
    meFails = true;
    await expect((load as any)({ locals: { token: 't' } })).rejects.toMatchObject({ status: 503 });
  });
});
