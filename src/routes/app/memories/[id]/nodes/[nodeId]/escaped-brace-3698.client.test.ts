/**
 * portal#3698 (amalit-server#9046, security note N1) — the server writes every `{` of an attached file's name as `&#123;`
 * in the reference node's text, so a tag-shaped name stays inert. If the editor decoded `&#123;` back to `{` when a person
 * edits and saves such a node, the person's edit would store a LIVE include tag.
 *
 * QA check, result: the editor keeps the entity. Source opens with `&#123;` as stored, and a save posts it unchanged.
 * Mounts the REAL node page with data from the REAL loader (as `save-focus.client.test.ts` does) and reads the text the
 * save posts. The node's text is written by hand here: the server-written form is not on main yet.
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

const ENTITY_TEXT = 'See &#123;&#123;> some:node}}.pdf for the first draft.';
const NODE = {
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', revision: 4,
  nodeType: 'info', alias: null, description: null, content: ENTITY_TEXT, abstract: 'sum',
  tokens: null, tags: [], seq: null, data: null, properties: null,
  objectType: null, ownerRepo: null,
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

async function mountPage(tab: 'content' | 'abstract') {
  const href = `http://localhost/app/memories/mem-A/nodes/leaf-pk?tab=${tab}`;
  setStubPage(href, { id: 'mem-A', nodeId: 'leaf-pk' });
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: NODE };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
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
  // The editors measure/focus against the document, so attach the mount point.
  if (!m.target.isConnected) document.body.appendChild(m.target);
  await tick();
  flushSync();
  return Object.assign(m, { props });
}


const buttonNamed = (target: HTMLElement, label: string) =>
  Array.from(target.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);

const SUCCESS = { type: 'success', status: 200, data: '[]' };

async function openSource(target: HTMLElement) {
  buttonNamed(target, 'Source')!.click();
  flushSync();
  return target.querySelector<HTMLTextAreaElement>('textarea[rows="6"], textarea')!;
}

/** Types `text` into the editor, saves, and returns the content the save POSTed. */
async function saveText(target: HTMLElement, area: HTMLTextAreaElement, text: string): Promise<string> {
  const fetchMock = vi.fn().mockResolvedValue({ text: async () => JSON.stringify(SUCCESS) });
  vi.stubGlobal('fetch', fetchMock);
  area.value = text;
  area.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  buttonNamed(target, 'Save')!.click();
  for (let i = 0; i < 10; i++) await tick();
  flushSync();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const body = (fetchMock.mock.calls[0]![1] as { body: FormData }).body;
  return String(body.get('content'));
}

describe('an escaped brace in a node survives the editor (#3698)', () => {
  it('opens Source with the entity as stored, never a decoded brace', async () => {
    const { target } = await mountPage('content');
    const area = await openSource(target);
    expect(area.value).toBe(ENTITY_TEXT);
    expect(area.value).toContain('&#123;&#123;>');
    expect(area.value).not.toContain('{{>');
  });

  it('changing one word and saving posts the text with `&#123;` still in it', async () => {
    const { target } = await mountPage('content');
    const area = await openSource(target);
    const posted = await saveText(target, area, area.value.replace('first', 'second'));
    expect(posted).toBe('See &#123;&#123;> some:node}}.pdf for the second draft.');
    expect(posted).not.toContain('{{>');
  });
});
