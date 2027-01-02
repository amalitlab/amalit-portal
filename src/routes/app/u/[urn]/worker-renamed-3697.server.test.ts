/**
 * portal#3697 (amalit-server#8884): a Worker's URN changes when it is renamed, with no alias, so a link to the old URN opens nothing (or,
 * once the slug is taken, another Worker). The resolver's 404 for a worker URN says so. It never names a Worker it cannot identify.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

async function run(urn: string) {
  const { load } = await import('./+page.server');
  try {
    await load({ params: { urn }, parent: async () => ({}), url: new URL('http://localhost/app/u/x'), locals: { token: 't' } } as never);
  } catch (e) {
    return e as { status: number; location?: string; body?: { message?: string } };
  }
  throw new Error('no redirect or error');
}

beforeEach(() => { request.mockReset(); });

describe('/app/u/<worker urn> that opens nothing (#3697)', () => {
  it.each(['ama', 'hrn', 'urn'])('says a rename changes a worker’s URN, in the %s scheme', async (s) => {
    request.mockResolvedValue({ resolveUrn: null, publicOrganization: null, question: null });
    const r = await run(`${s}:worker:acme.com:team:gil`);
    expect(r.status).toBe(404);
    expect(r.body?.message).toMatch(/renamed/i);
    expect(r.body?.message).toMatch(/staff/i);
  });

  it('keeps the generic text for a URN of another kind', async () => {
    request.mockResolvedValue({ resolveUrn: null, publicOrganization: null, question: null });
    const r = await run('hrn:node:acme.com:docs:intro');
    expect(r.body?.message).not.toMatch(/staff/i);
  });

  it('opens the worker by its id when the URN resolves', async () => {
    request.mockResolvedValueOnce({ resolveUrn: { kind: 'worker', id: 'w-1', memoryId: null, organizationId: null } });
    const r = await run('hrn:worker:acme.com:team:gil');
    expect(r.location).toBe('/app/workers/w-1');
  });
});
