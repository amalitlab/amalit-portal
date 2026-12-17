import { beforeEach, describe, expect, it, vi } from 'vitest';

// portal#3420 (companion of hadron-server#5276): the memory page lists the memory's App attachments, one row per
// attachment, and detaches by the row's opaque handle (hrn:node:hadronmemory.com:specs:cor:dmo:060:22,
// hrn:node:hadronmemory.com:specs:cor:api:120:02).
const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

import {
  detachAppAttachment,
  detachAppFormId,
  MAX_ATTACHMENT_PAGES,
  MEMORY_APP_LINKS_QUERY,
  DETACH_APP_ATTACHMENT_MUTATION,
  readAppAttachments,
  type AppLinkRow,
} from './app-attachments';

const named = (handle: string, over: Partial<AppLinkRow> = {}): AppLinkRow => ({
  linkHandle: handle,
  active: true,
  createdAt: '2026-12-01T00:00:00Z',
  app: { id: 'app-1', name: 'Docs bot', urn: 'hrn:app:acme.com:docs-bot' },
  attachedByHandle: 'rae',
  ...over,
});
const page = (items: AppLinkRow[], total = items.length) => ({ memory: { appLinksPage: { items, total } } });

beforeEach(() => { mockRequest.mockReset(); });

describe('reading the attachments', () => {
  it('asks for this memory, a page at a time, by its ref', async () => {
    mockRequest.mockResolvedValueOnce(page([named('h1')]));
    await readAppAttachments({ request: mockRequest } as never, 'mem-1');
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockRequest.mock.calls[0][0]).toBe(MEMORY_APP_LINKS_QUERY);
    expect(MEMORY_APP_LINKS_QUERY).toContain('appLinksPage');
    expect(MEMORY_APP_LINKS_QUERY).toContain('linkHandle');
    expect(mockRequest.mock.calls[0][1]).toMatchObject({ ref: 'mem-1', offset: 0 });
  });

  it('a null list is WITHHELD, never an empty one', async () => {
    mockRequest.mockResolvedValueOnce({ memory: { appLinksPage: null } });
    expect(await readAppAttachments({ request: mockRequest } as never, 'mem-1')).toEqual({ state: 'withheld' });
  });

  it('an empty page is a real answer: no attachments', async () => {
    mockRequest.mockResolvedValueOnce(page([]));
    expect(await readAppAttachments({ request: mockRequest } as never, 'mem-1')).toEqual({ state: 'ok', rows: [], total: 0 });
  });

  it('a refused or failed read is "failed", not withheld and not empty', async () => {
    mockRequest.mockRejectedValueOnce(new Error('boom'));
    expect(await readAppAttachments({ request: mockRequest } as never, 'mem-1')).toEqual({ state: 'failed' });
  });

  it('a FORBIDDEN answer (App key, run, worker session, impersonation) is withheld: reloading never changes it', async () => {
    mockRequest.mockRejectedValueOnce(gqlError('FORBIDDEN'));
    expect(await readAppAttachments({ request: mockRequest } as never, 'mem-1')).toEqual({ state: 'withheld' });
  });

  it('an UNAUTHENTICATED answer is its own state, not a load failure', async () => {
    mockRequest.mockRejectedValueOnce(gqlError('UNAUTHENTICATED'));
    expect(await readAppAttachments({ request: mockRequest } as never, 'mem-1')).toEqual({ state: 'signed-out' });
  });

  it('a failed read leaves the code in the server log, never the error text', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      mockRequest.mockRejectedValueOnce(gqlError('SOMETHING_ELSE'));
      await readAppAttachments({ request: mockRequest } as never, 'mem-1');
      expect(log).toHaveBeenCalledTimes(1);
      expect(String(log.mock.calls[0].join(' '))).toContain('SOMETHING_ELSE');
    } finally { log.mockRestore(); }
  });

  it('an unnamed row carries no attacher in the page payload, even if the server sent one', async () => {
    mockRequest.mockResolvedValueOnce(page([{ ...named('h1'), app: null, attachedByHandle: 'should-not-travel' }]));
    const out = (await readAppAttachments({ request: mockRequest } as never, 'mem-1')) as { rows: AppLinkRow[] };
    expect(out.rows[0].attachedByHandle).toBeNull();
    expect(JSON.stringify(out)).not.toContain('should-not-travel');
  });

  it('an unreadable memory is "failed", not withheld', async () => {
    mockRequest.mockResolvedValueOnce({ memory: null });
    expect(await readAppAttachments({ request: mockRequest } as never, 'mem-1')).toEqual({ state: 'failed' });
  });

  it('loads further pages until it has them all', async () => {
    mockRequest.mockResolvedValueOnce(page([named('h1'), named('h2')], 3)).mockResolvedValueOnce(page([named('h3')], 3));
    const out = await readAppAttachments({ request: mockRequest } as never, 'mem-1');
    expect(out).toMatchObject({ state: 'ok', total: 3 });
    expect((out as { rows: AppLinkRow[] }).rows.map((r) => r.linkHandle)).toEqual(['h1', 'h2', 'h3']);
    expect(mockRequest.mock.calls[1][1]).toMatchObject({ offset: 2 });
  });

  it('keeps two rows of the same handle as two rows (one row per attachment, not per App)', async () => {
    mockRequest.mockResolvedValueOnce(page([named('same', { createdAt: '2026-12-01T00:00:00Z' }), named('same', { createdAt: '2026-12-02T00:00:00Z' })]));
    const out = (await readAppAttachments({ request: mockRequest } as never, 'mem-1')) as { rows: AppLinkRow[] };
    expect(out.rows).toHaveLength(2);
  });

  it('stops at the page cap and reports the real total so the page can say "N of M"', async () => {
    mockRequest.mockImplementation(async () => page([named('x')], 999_999));
    const out = (await readAppAttachments({ request: mockRequest } as never, 'mem-1')) as { rows: AppLinkRow[]; total: number };
    expect(mockRequest).toHaveBeenCalledTimes(MAX_ATTACHMENT_PAGES);
    expect(out.total).toBe(999_999);
    expect(out.rows.length).toBe(MAX_ATTACHMENT_PAGES);
  });

  it('a page that comes back empty while the total says more ends the loop instead of spinning', async () => {
    mockRequest.mockResolvedValueOnce(page([named('h1')], 5)).mockResolvedValueOnce(page([], 5));
    const out = await readAppAttachments({ request: mockRequest } as never, 'mem-1');
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(out).toMatchObject({ state: 'ok', total: 5 });
  });

  it('selects no App fields beyond what a named row needs', () => {
    expect(MEMORY_APP_LINKS_QUERY).toMatch(/app\s*\{\s*id\s+name\s+urn\s*\}/);
  });
});

function detachEvent(fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return { request: new Request('http://x/', { method: 'POST', body }), params: { id: 'mem-1' }, locals: { token: 't' } } as never;
}
const gqlError = (code: string) => Object.assign(new Error(code), { response: { errors: [{ message: code, extensions: { code } }] } });
type Outcome = { status?: number; data?: Record<string, unknown> } | Record<string, unknown>;
const flat = (o: unknown) => JSON.stringify((o as { data?: unknown }).data ?? o);

describe('detaching by handle', () => {
  it('sends the handle exactly as the row carried it, and no appRef', async () => {
    mockRequest.mockResolvedValueOnce({ detachMemoryFromApp: true });
    const handle = 'Zm9vOjpiYXI=.opaque/+==';
    await detachAppAttachment(detachEvent({ linkHandle: handle }));
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockRequest.mock.calls[0][0]).toBe(DETACH_APP_ATTACHMENT_MUTATION);
    expect(mockRequest.mock.calls[0][1]).toEqual({ memoryRef: 'mem-1', linkHandle: handle });
    expect(DETACH_APP_ATTACHMENT_MUTATION).toContain('linkHandle');
    expect(DETACH_APP_ATTACHMENT_MUTATION).not.toContain('appRef');
  });

  it('the memory comes from the route, never the form', async () => {
    mockRequest.mockResolvedValueOnce({ detachMemoryFromApp: true });
    await detachAppAttachment(detachEvent({ linkHandle: 'h', memoryRef: 'other-memory' }));
    expect(mockRequest.mock.calls[0][1]).toMatchObject({ memoryRef: 'mem-1' });
  });

  it('the form id is bound to the route’s memory, the same way the load binds it', async () => {
    mockRequest.mockResolvedValueOnce({ detachMemoryFromApp: true });
    const out = await detachAppAttachment(detachEvent({ linkHandle: 'h' }));
    expect(flat(out)).toContain(detachAppFormId('mem-1'));
    expect(detachAppFormId('mem-1')).not.toBe(detachAppFormId('mem-2'));
  });

  it('a missing handle is refused before any request', async () => {
    const out = (await detachAppAttachment(detachEvent({}))) as Outcome;
    expect(mockRequest).not.toHaveBeenCalled();
    expect((out as { status: number }).status).toBe(400);
  });

  it('success says only the attachment went and the memory is unchanged', async () => {
    mockRequest.mockResolvedValueOnce({ detachMemoryFromApp: true });
    const out = await detachAppAttachment(detachEvent({ linkHandle: 'h' }));
    expect(flat(out)).toContain('Attachment removed');
    expect(flat(out)).toContain('memory itself is unchanged');
  });

  it.each([
    ['FORBIDDEN', 403],
    ['UNAUTHENTICATED', 401],
    ['MEMORY_NOT_FOUND', 404],
    ['SOMETHING_ELSE', 500],
  ])('%s is answered with fixed copy and status %i, never raw server text', async (code, status) => {
    mockRequest.mockRejectedValueOnce(gqlError(code));
    const out = (await detachAppAttachment(detachEvent({ linkHandle: 'h' }))) as { status: number };
    expect(out.status).toBe(status);
    expect(flat(out)).not.toContain(code);
  });
});
