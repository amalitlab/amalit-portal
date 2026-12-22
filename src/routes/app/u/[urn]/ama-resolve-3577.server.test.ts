/**
 * portal#3577: the URN-resolver route reads `ama:`, `hrn:` and `urn:` alike, and sends the URN to the server as it was
 * given: no rewriting to `hrn:`, no special case for an older server (ruling on QVS: server first, then this client).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

async function run(urn: string) {
  const { load } = await import('./+page.server');
  try {
    await load({ params: { urn }, parent: async () => ({}), url: new URL('http://localhost/app/u/x'), locals: { token: 't' } } as never);
  } catch (e) {
    return e as { status: number; location?: string };
  }
  throw new Error('no redirect or error');
}

describe.each(['ama', 'hrn', 'urn'])('/app/u/%s:…', (s) => {
  beforeEach(() => { request.mockReset(); });

  it('an appevent URN is read as one', async () => {
    request.mockResolvedValueOnce({ resolveUrn: { kind: 'appevent', id: 'ev5', memoryId: null, organizationId: 'o1' } }).mockResolvedValueOnce({ agentTeamEventsPage: { events: [{ appId: 'app1' }] } });
    const r = await run(`${s}:appevent:acme.com:team:ev5`);
    expect(r.status).toBe(307);
    expect(r.location).toContain('/app/apps/app1');
  });

  it('an organization URN gets the public-organization fallback', async () => {
    request.mockResolvedValueOnce({ resolveUrn: null }).mockResolvedValueOnce({ publicOrganization: { id: 'org1' } });
    const r = await run(`${s}:org:acme.com`);
    expect(r.status).toBe(307);
    expect(r.location).toBe('/app/org/org1');
  });

  it('a ticker URN is read by the ticker route, not by the generic resolver', async () => {
    request.mockResolvedValue({ resolveUrn: null, ticker: null });
    await run(`${s}:ticker:acme.com:team:t1`).catch(() => undefined);
    expect(request).toHaveBeenCalled();
    // The generic resolver is asked with `{ urn }`; the ticker read is asked with its own ref.
    expect(request.mock.calls.every(([, vars]) => !vars || !('urn' in (vars as object)))).toBe(true);
  });

  it('the URN reaches the server as it was typed', async () => {
    request.mockResolvedValueOnce({ resolveUrn: null });
    await run(`${s}:node:acme.com:docs:intro`);
    expect(request.mock.calls[0][1]).toEqual({ urn: `${s}:node:acme.com:docs:intro` });
  });
});
