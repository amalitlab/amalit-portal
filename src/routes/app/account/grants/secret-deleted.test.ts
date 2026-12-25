// portal#3661: the account "mine" list tells a person that a grant of theirs ended because its secret was deleted
// (hrn:node:hadronmemory.com:specs:cor:acl:140:03: a state of its own, not "revoked"). The column is hidden until the person turns it on.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id, appId: 'app-' + id, action: 'node.read', holderKind: 'USER', holderId: 'u1', values: null, reason: 'because',
  startsAt: null, expiresAt: null, maxUses: null, useCount: 0, createdAt: '2026-01-01T00:00:00Z',
  activatedAt: null, revokedAt: null, secretDeletedAt: null, allows: false, app: null, appStatus: 'unopenable', ...over,
});

beforeEach(() => {
  mockRequest.mockReset();
});

describe('the mine loader asks for secretDeletedAt', () => {
  it('selects it and hands it on', async () => {
    mockRequest.mockImplementation(async (doc: string) => (String(doc).includes('myGrants')
      ? { myGrants: { items: [row('g1', { secretDeletedAt: '2026-12-25T10:00:00Z' })], total: 1 } }
      : { app: null }));
    const mod = await import('./+page.server');
    const d = (await mod.load({ locals: { token: 't', impersonation: null } } as never)) as Record<string, any>;
    const doc = mockRequest.mock.calls.find((c) => String(c[0]).includes('myGrants'))![0] as string;
    expect(doc).toMatch(/\bsecretDeletedAt\b/);
    expect(d.grants[0].secretDeletedAt).toBe('2026-12-25T10:00:00Z');
  });
});
