/**
 * portal#3727 (QAKO = memory): the settings page's control for authored remote images. The server decides who may change it (whoever
 * manages the memory, as a person acting as themselves); this action only maps the person's choice to the mutation and reports the
 * answer. The loader hands the page the value in effect, `null` when it cannot be read.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MEMORY_AUTHORED_IMAGES_QUERY, SET_MEMORY_AUTHORED_IMAGES_MUTATION } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));
const mockFetchAllItems = vi.fn();
vi.mock('$lib/server/paginate', () => ({ fetchAllItems: (...a: unknown[]) => mockFetchAllItems(...a) }));

beforeEach(() => {
  mockRequest.mockReset();
  mockFetchAllItems.mockReset().mockResolvedValue([]);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

function event(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return { params: { id: 'mem-1' }, locals: { token: 'tok', user: { id: 'u1' } }, request: { formData: async () => fd } } as never;
}
const answer = (enabled: boolean, isSet: boolean) => ({ setMemoryAuthoredRemoteImages: { id: 'mem-1', authoredRemoteImages: { enabled, isSet } } });
async function act(fields: Record<string, string>) {
  const { actions } = await import('./+page.server');
  return (actions as unknown as { setAuthoredImages: (e: never) => Promise<Record<string, unknown>> }).setAuthoredImages(event(fields));
}

describe('setAuthoredImages (#3727)', () => {
  it.each([
    ['on', true],
    ['off', false],
  ] as const)('%s sends enabled %s for the memory, as the person', async (choice, enabled) => {
    mockRequest.mockResolvedValue(answer(enabled, true));
    const res = await act({ choice });
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockRequest).toHaveBeenCalledWith(SET_MEMORY_AUTHORED_IMAGES_MUTATION, { ref: 'mem-1', enabled });
    expect(res).toEqual({ authoredImagesSaved: { enabled, isSet: true } });
  });

  it('default sends an EXPLICIT null, never an omitted field: leaving it out is refused by the server, null puts the class default back', async () => {
    mockRequest.mockResolvedValue(answer(false, false));
    const res = await act({ choice: 'default' });
    const vars = mockRequest.mock.calls[0][1] as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(vars, 'enabled')).toBe(true);
    expect(vars.enabled).toBeNull();
    expect(JSON.parse(JSON.stringify(vars))).toEqual({ ref: 'mem-1', enabled: null });
    expect(res).toEqual({ authoredImagesSaved: { enabled: false, isSet: false } });
  });

  it.each([[''], ['true'], ['ON'], ['1'], ['both']])('a choice that is not exactly on, off or default (%j) sends nothing and is refused', async (choice) => {
    const res = (await act({ choice })) as { status?: number; data?: { authoredImagesError?: string } };
    expect(mockRequest).not.toHaveBeenCalled();
    expect(res.status).toBe(400);
    expect(res.data?.authoredImagesError).toBeTruthy();
  });

  it('no choice at all is refused too', async () => {
    const res = (await act({})) as { status?: number };
    expect(mockRequest).not.toHaveBeenCalled();
    expect(res.status).toBe(400);
  });

  it('a server refusal says so in fixed words, never the server\'s own text', async () => {
    mockRequest.mockRejectedValue(Object.assign(new Error('internal detail: row 42 hash 9f2c'), { response: { errors: [{ message: 'internal detail: row 42 hash 9f2c', extensions: { code: 'MEMORY_NOT_FOUND' } }] } }));
    const res = (await act({ choice: 'on' })) as { status?: number; data?: { authoredImagesError?: string } };
    expect(res.status).toBe(404);
    expect(res.data?.authoredImagesError).toBeTruthy();
    expect(res.data?.authoredImagesError).not.toContain('row 42');
  });

  it('a failed request is a failure the page can show, not a thrown error', async () => {
    mockRequest.mockRejectedValue(new Error('socket hang up'));
    const res = (await act({ choice: 'on' })) as { status?: number; data?: { authoredImagesError?: string } };
    expect(res.status).toBe(500);
    expect(res.data?.authoredImagesError).toBeTruthy();
    expect(res.data?.authoredImagesError).not.toContain('socket');
  });

  it('an answer that is not the switch is not reported as saved', async () => {
    mockRequest.mockResolvedValue({ setMemoryAuthoredRemoteImages: { id: 'mem-1', authoredRemoteImages: { enabled: 'yes' } } });
    const res = (await act({ choice: 'on' })) as { authoredImagesSaved?: unknown };
    expect(res.authoredImagesSaved).toBeNull();
  });
});

describe('the settings loader hands the page the value in effect (#3727)', () => {
  const ev = (graph: Record<string, unknown>) => ({
    locals: { token: 'tok', user: { id: 'viewer-1' } },
    params: { id: graph.id as string },
    parent: async () => ({ graph, user: { id: 'viewer-1' } }),
  }) as never;
  const graph = { id: 'mem-1', name: 'Notes', urn: 'hrn:mem:acme.com:notes', class: 'knowledge', organizationId: 'org-1', userId: null, visibility: null };
  const serve = (read: () => unknown) => mockRequest.mockImplementation(async (doc: string) => {
    if (doc === MEMORY_AUTHORED_IMAGES_QUERY) return read();
    return {};
  });
  const run = async () => ((await (await import('./+page.server')).load(ev(graph))) as { authoredImages: unknown });

  it('on and off reach the page as they are', async () => {
    serve(() => ({ memory: { id: 'mem-1', authoredRemoteImages: { enabled: true, isSet: false } } }));
    expect((await run()).authoredImages).toEqual({ enabled: true, isSet: false });
  });

  it.each([
    ['a null field', () => ({ memory: { id: 'mem-1', authoredRemoteImages: null } })],
    ['a malformed answer', () => ({ memory: { id: 'mem-1', authoredRemoteImages: { enabled: 1 } } })],
    ['a failed read', () => { throw new Error('boom'); }],
  ])('%s reaches the page as null, which hides the control rather than claiming a value', async (_n, read) => {
    serve(read);
    expect((await run()).authoredImages).toBeNull();
  });
});
