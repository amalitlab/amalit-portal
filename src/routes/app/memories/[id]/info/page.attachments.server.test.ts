import { beforeEach, expect, it, vi } from 'vitest';
import { MEMORY_APP_LINKS_QUERY } from './app-attachments';

// portal#3420: the Info loader hands the page the attachments list and a detach form bound to the ROUTE's memory.
const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

import { load } from './+page.server';

beforeEach(() => { mockRequest.mockReset(); });

function ev(routeId: string) {
  return {
    parent: async () => ({
      graph: { id: 'mem-uuid-1', urn: 'hrn:mem:acme.com:docs', name: 'Docs', class: 'knowledge', agent: null, organizationId: null },
      org: null,
      orgReadFailed: false,
    }),
    locals: { token: 't' },
    params: { id: routeId },
  } as unknown as Parameters<typeof load>[0];
}

it('returns the attachments read for the memory on screen and a form id bound to the route param', async () => {
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === MEMORY_APP_LINKS_QUERY) return { memory: { appLinksPage: { items: [{ linkHandle: 'h1', active: true, createdAt: '2026-12-01T00:00:00Z', attachedByHandle: null, app: null }], total: 1 } } };
    throw new Error('unexpected request');
  });
  const data = (await load(ev('hrn:mem:acme.com:docs'))) as unknown as { appAttachments: unknown; detachAppForm: { id: string } };
  expect(data.appAttachments).toMatchObject({ state: 'ok', total: 1 });
  expect(mockRequest.mock.calls.find((c) => c[0] === MEMORY_APP_LINKS_QUERY)![1]).toMatchObject({ ref: 'mem-uuid-1' });
  // The route's param (here a URN ref), the same source the action reads, so the two cannot diverge.
  expect(data.detachAppForm.id).toBe('detachAppAttachment:hrn:mem:acme.com:docs');
});

it('a failed attachments read does not fail the Info page', async () => {
  mockRequest.mockRejectedValue(new Error('boom'));
  const data = (await load(ev('mem-1'))) as unknown as { appAttachments: unknown };
  expect(data.appAttachments).toEqual({ state: 'failed' });
});
