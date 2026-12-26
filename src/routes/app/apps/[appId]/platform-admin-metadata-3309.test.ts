/**
 * #3309 (hadron-server#8700, QAES = a): a platform admin with no other claim on a person's App is answered a metadata-only
 * record. The full read selects fields that record refuses (FORBIDDEN, which nulls the App), so the loader reads the
 * metadata fields alone and flags the record; a stranger, who is answered null on both, still gets the 404.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_QUERY, APP_METADATA_QUERY } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/paginate', () => ({ fetchAllItems: vi.fn().mockResolvedValue([]) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const forbidden = () => Object.assign(new Error('App.sweepMode is not part of a metadata record'), {
  response: { data: { app: null }, errors: [{ message: 'not part of a metadata record', extensions: { code: 'FORBIDDEN' } }] },
});
const META = { id: 'app-9', urn: 'hrn:app:pat:mine', name: 'Mine', appType: 'WORKSTATION', ownerUserId: 'pat-id', organizationId: null, canDelete: true, viewerManages: true };

async function runLoad() {
  const { load } = await import('./+page.server');
  return (await load({
    params: { appId: 'app-9' }, locals: { token: 'tok', user: { id: 'admin-id' } }, parent: async () => ({}), depends: () => {},
    url: new URL('http://localhost/app/apps/app-9'),
  } as unknown as Parameters<typeof load>[0])) as { app: { id: string; metadataOnly?: boolean } };
}

beforeEach(() => { mockRequest.mockReset(); });

describe('#3309 the App page for a metadata-only record', () => {
  it('reads the metadata fields on FORBIDDEN and flags the App', async () => {
    mockRequest.mockImplementation(async (q: string) => {
      if (q === APP_QUERY) throw forbidden();
      if (q === APP_METADATA_QUERY) return { app: META };
      return { app: null };
    });
    const r = await runLoad();
    expect(r.app.id).toBe('app-9');
    expect(r.app.metadataOnly).toBe(true);
  });

  it('a metadata read that is null too is the same 404 as a stranger\'s', async () => {
    mockRequest.mockImplementation(async (q: string) => { if (q === APP_QUERY) throw forbidden(); return { app: null }; });
    await expect(runLoad()).rejects.toMatchObject({ status: 404 });
  });

  it('a full read is not flagged and asks no metadata query', async () => {
    mockRequest.mockImplementation(async (q: string) => (q === APP_QUERY ? { app: { id: 'app-9', name: 'Mine', urn: 'u', organizationId: null, appType: 'WORKSTATION' } } : { app: null }));
    const r = await runLoad();
    expect(r.app.metadataOnly).toBeUndefined();
    expect(mockRequest.mock.calls.map(([q]) => q)).not.toContain(APP_METADATA_QUERY);
  });
});
