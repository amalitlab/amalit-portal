/**
 * portal#3720: a question node's Abstract (and the draft Preview) shows an author's image as the
 * text written and makes no image request: an `<img>` is a request to whatever address a worker typed, so on text any worker can
 * write it is a tracking beacon. The node's kind decides (role `question`), never what its text says; every other kind keeps the
 * node renderer. A question's Content tab renders the question card in place of the body, so the body is not drawn there at all.
 *
 * Mounts the REAL node page with data from the REAL loader, as content-preview.client.test.ts does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY } from '$lib/server/queries';
import Page from './+page.svelte';
import { load } from './+page.server';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const REMOTE = 'https://tracker.example/beacon.png?who=reader';
const RAW = 'https://tracker.example/raw.gif';
const BODY = `Before.\n\n![remote](${REMOTE})\n\nAnd <img src="${RAW}" alt="raw"> inline.\n\nAfter.`;
const NODE_BASE = {
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', revision: 4,
  nodeType: 'info', alias: null, description: null, content: BODY, abstract: `Abstract ![abs](${REMOTE})`,
  tokens: null, tags: [], seq: null, data: null, properties: null, objectType: null, ownerRepo: null,
  isRunnable: false, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [],
};
const PARENT = {
  canWriteMemory: true,
  graph: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', class: 'org', isEncrypted: false, schema: null },
  graphNodes: [{ id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', nodeType: 'info', tags: [] }],
  isConsumerMode: false,
  activeOrgId: 'org-1',
  user: { id: 'u1' },
};

const mounted: Array<Mounted<Record<string, unknown>>> = [];
beforeEach(() => {
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.unstubAllGlobals();
  resetStubPage();
  document.body.innerHTML = '';
});

async function mountPage(role: string | null) {
  const NODE = { ...NODE_BASE, role };
  const href = 'http://localhost/app/memories/mem-A/nodes/leaf-pk?tab=content';
  setStubPage(href, { id: 'mem-A', nodeId: 'leaf-pk' });
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: NODE };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [], question: null };
  });
  const data = (await load({
    params: { id: 'mem-A', nodeId: 'leaf-pk' },
    locals: { token: 'tok' },
    url: new URL(href),
    parent: vi.fn().mockResolvedValue(PARENT),
  } as never)) as Record<string, unknown>;
  const props = reactiveProps<Record<string, unknown>>({ data: { ...PARENT, ...data }, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  if (!m.target.isConnected) document.body.appendChild(m.target);
  for (let i = 0; i < 20; i++) await tick(); // marked is a dynamic import
  flushSync();
  return m;
}

/** Every element that would make the browser request an address: an image, or anything carrying a remote source. */
const requests = (t: HTMLElement) => [...t.querySelectorAll('img, [src], [srcset]')].map((e) => e.outerHTML);
const authored = (t: HTMLElement) => [...t.querySelectorAll('.authored-html')].map((e) => e.textContent ?? '').join('\n');
const buttonNamed = (t: HTMLElement, label: string) => Array.from(t.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);

describe('a question node renders no image (#3720)', () => {
  it('the Content tab renders the question in place of the body, so the body and its images are not drawn at all', async () => {
    const { target } = await mountPage('question');
    expect(requests(target).filter((h) => h.includes('tracker.example'))).toEqual([]);
    // The question takes the body's place (this stub's question read fails, so the failed-read alert stands where the card would
    // be) and no authored body is drawn.
    expect(authored(target)).not.toContain('Before.');
    expect(target.querySelector('[data-testid="question-read-failed"]')).not.toBeNull();
  });

  it("the question's Source is the stored body as plain text, read-only: no content editor, no image", async () => {
    const { target } = await mountPage('question');
    buttonNamed(target, 'Source')!.click();
    flushSync();
    for (let i = 0; i < 5; i++) await tick();
    flushSync();
    expect(target.querySelector('[data-testid="question-source"]')!.textContent).toBe(BODY);
    expect(target.querySelector('#node-content-editor')).toBeNull();
    expect(requests(target).filter((h) => h.includes('tracker.example'))).toEqual([]);
  });

  it('an ordinary node keeps its Rendered body in the same place', async () => {
    const { target } = await mountPage(null);
    expect(buttonNamed(target, 'Rendered')).toBeDefined();
    expect(authored(target)).toContain('Before.');
    expect(target.querySelector('[data-testid="question-read-failed"]')).toBeNull();
  });

  it('the Abstract, rendered the same way, makes no image request either', async () => {
    const { target } = await mountPage('question');
    buttonNamed(target, 'Abstract')?.click();
    flushSync();
    for (let i = 0; i < 5; i++) await tick();
    flushSync();
    expect(requests(target).filter((h) => h.includes('tracker.example'))).toEqual([]);
  });

  // "the kind decides, not the text" is now pinned both ways in images-switch-3727.client.test.ts: with the memory's switch on, a question
  // still shows no image and an ordinary node does. Since #3727 an ordinary node whose memory says nothing shows text too, so the old
  // "any other kind keeps its images" has no switch-less form to assert.
});
