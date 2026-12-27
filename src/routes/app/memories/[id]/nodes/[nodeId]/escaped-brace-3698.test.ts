/**
 * portal#3698 (amalit-server#9046, N1): the Content save action hands the text to the server as it was typed. An escaped
 * brace (`&#123;`) is never decoded on the way, so a person's edit of such a node cannot store a live include tag.
 * The editor half (what the textarea holds and what the page posts) is in `escaped-brace-3698.client.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NODE_BY_ID_QUERY } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));
vi.mock('$app/forms', () => ({ deserialize: vi.fn() }));

const TEXT = 'See &#123;&#123;> some:node}}.pdf for the second draft.';

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (query: unknown) => {
    if (query === NODE_BY_ID_QUERY) return { node: { id: 'pk', memoryId: 'mem-1', loc: 'notes', tags: [], content: '', abstract: '', revision: 1, role: null, isRunnable: null } };
    return { updateNode: { id: 'pk' } };
  });
});

describe('the Content save action keeps an escaped brace (#3698)', () => {
  it('sends the text to the server with `&#123;` as written', async () => {
    const { actions } = await import('./+page.server');
    const fd = new FormData();
    fd.set('content', TEXT);
    fd.set('expectedRevision', '1');
    await (actions as Record<string, (e: never) => Promise<unknown>>).updateContent({
      request: { formData: async () => fd },
      params: { id: 'mem-1', nodeId: 'pk' },
      locals: { token: 'tok' },
    } as never);
    const write = mockRequest.mock.calls.find(([q]) => q !== NODE_BY_ID_QUERY);
    expect(write).toBeDefined();
    const sent = (write![1] as { input: { content: string } }).input.content;
    expect(sent).toBe(TEXT);
    expect(sent).not.toContain('{{>');
  });
});
