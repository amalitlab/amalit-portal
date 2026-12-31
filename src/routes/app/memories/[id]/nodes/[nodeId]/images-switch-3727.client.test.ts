/**
 * portal#3727 (slice 2 of #3723; QAKO = memory, QAKQ = kind): the node page's Content, Abstract and draft Preview follow the memory's
 * switch for authored remote images. Off, unread or malformed: the image is the text written and the browser makes no request. On:
 * images as before. A question never shows one whatever the switch says (#3720), and neither does a compiled prompt, whose text
 * includes other memories' and cannot be told apart.
 *
 * Mounts the REAL node page with data from the REAL loader, as content-preview.client.test.ts does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { MEMORY_AUTHORED_IMAGES_QUERY, NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY } from '$lib/server/queries';
import Page from './+page.svelte';
import { load } from './+page.server';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const REMOTE = 'https://tracker.example/beacon.png?who=reader';
const RAW = 'https://tracker.example/raw.gif';
const PLATFORM = '/api/assets/abc123/content';
const BODY = `Before.\n\n![remote](${REMOTE})\n\nAnd <img src="${RAW}" alt="raw"> inline.\n\n![stored](${PLATFORM})\n\nAfter.`;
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

/** What the server says about the switch: an answer, a null field, or a request that fails. */
type Switch = { enabled: boolean; isSet: boolean } | 'null-field' | 'malformed' | 'request-fails';

async function mountPage(opts: { role?: string | null; nodeType?: string; setting: Switch; canManage?: boolean; content?: string }) {
  const parentData = { ...PARENT, canManageMemory: opts.canManage === true };
  const NODE = { ...NODE_BASE, role: opts.role ?? null, nodeType: opts.nodeType ?? 'info', ...(opts.content !== undefined ? { content: opts.content, abstract: null } : {}) };
  const href = 'http://localhost/app/memories/mem-A/nodes/leaf-pk?tab=content';
  setStubPage(href, { id: 'mem-A', nodeId: 'leaf-pk' });
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === MEMORY_AUTHORED_IMAGES_QUERY) {
      if (opts.setting === 'request-fails') throw new Error('boom');
      if (opts.setting === 'null-field') return { memory: { id: 'mem-A', authoredRemoteImages: null } };
      if (opts.setting === 'malformed') return { memory: { id: 'mem-A', authoredRemoteImages: { enabled: 'true', isSet: true } } };
      return { memory: { id: 'mem-A', authoredRemoteImages: opts.setting } };
    }
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: NODE };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [], question: null };
  });
  const data = (await load({
    params: { id: 'mem-A', nodeId: 'leaf-pk' },
    locals: { token: 'tok' },
    url: new URL(href),
    parent: vi.fn().mockResolvedValue(parentData),
  } as never)) as Record<string, unknown>;
  const props = reactiveProps<Record<string, unknown>>({ data: { ...parentData, ...data }, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  if (!m.target.isConnected) document.body.appendChild(m.target);
  for (let i = 0; i < 20; i++) await tick(); // marked is a dynamic import
  flushSync();
  return m;
}

/** Every element that would make the browser request an address: an image, or anything carrying a source. */
const requests = (t: HTMLElement) => [...t.querySelectorAll('img, [src], [srcset]')].map((e) => e.outerHTML).filter((h) => h.includes('tracker.example') || h.includes('/api/assets/'));
const authored = (t: HTMLElement) => [...t.querySelectorAll('.authored-html')].map((e) => e.textContent ?? '').join('\n');
const buttonNamed = (t: HTMLElement, label: string) => Array.from(t.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); flushSync(); };
const OFF = { enabled: false, isSet: false };
const ON = { enabled: true, isSet: true };

describe('the node page follows the memory switch (#3727)', () => {
  it.each([
    ['off', OFF],
    ['the server shows no switch (a null field)', 'null-field'],
    ['an answer of the wrong shape', 'malformed'],
    ['the read failing', 'request-fails'],
  ] as const)('%s: the Rendered content makes no request and shows every image as the text written', async (_n, setting) => {
    const { target } = await mountPage({ setting });
    expect(requests(target)).toEqual([]);
    expect(authored(target)).toContain(`![remote](${REMOTE})`);
    expect(authored(target)).toContain(RAW);
    expect(authored(target)).toContain(`![stored](${PLATFORM})`); // a platform-stored image counts as remote
    expect(authored(target)).toContain('Before.');
    expect(authored(target)).toContain('After.');
  });

  it('off: the Abstract makes no request either', async () => {
    const { target } = await mountPage({ setting: OFF });
    buttonNamed(target, 'Abstract')?.click();
    await settle();
    expect(requests(target)).toEqual([]);
    expect(authored(target)).toContain(`![abs](${REMOTE})`);
  });

  it('off: the draft Preview makes no request either', async () => {
    const { target } = await mountPage({ setting: OFF });
    buttonNamed(target, 'Source')!.click();
    flushSync();
    const area = Array.from(target.querySelectorAll<HTMLTextAreaElement>('textarea')).find((a) => a.value.includes('Before.'))!;
    area.value = `draft ![d](${REMOTE}) <img src="${RAW}">`;
    area.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    buttonNamed(target, 'Preview')!.click();
    await settle();
    const pane = target.querySelector('[data-testid="content-preview"]')!;
    expect(pane).not.toBeNull();
    expect(pane.querySelectorAll('img, [src], [srcset]')).toHaveLength(0);
    expect(pane.textContent).toContain(`![d](${REMOTE})`);
  });

  it('on: the images render, Markdown and HTML alike, in the content and the abstract', async () => {
    const { target } = await mountPage({ setting: ON });
    const srcs = [...target.querySelectorAll('.authored-html img')].map((i) => i.getAttribute('src'));
    expect(srcs).toEqual(expect.arrayContaining([REMOTE, RAW, PLATFORM]));
    buttonNamed(target, 'Abstract')?.click();
    await settle();
    expect([...target.querySelectorAll('.authored-html img')].map((i) => i.getAttribute('src'))).toContain(REMOTE);
  });

  it('on by the class default (enabled but never set) renders too: the value in effect decides', async () => {
    const { target } = await mountPage({ setting: { enabled: true, isSet: false } });
    expect(target.querySelectorAll('.authored-html img').length).toBeGreaterThan(0);
  });

  it('a question shows no image whatever the switch says', async () => {
    const { target } = await mountPage({ role: 'question', setting: ON });
    expect(requests(target)).toEqual([]);
    // Its Content tab is the question card, not the body, so the authored image is not drawn even as text.
    expect(authored(target)).not.toContain(`![remote](${REMOTE})`);
  });

  it('a compiled prompt shows no image whatever the switch says: its text includes other memories, and the page cannot tell it apart', async () => {
    const { target } = await mountPage({ role: 'prompt.boot.compiled', setting: ON });
    expect(requests(target)).toEqual([]);
    expect(authored(target)).toContain(`![remote](${REMOTE})`);
  });

  it('a failed read is logged, not thrown into the page', async () => {
    await mountPage({ setting: 'request-fails' });
    expect(vi.mocked(console.warn).mock.calls.some((c) => String(c[0]).includes('authored images'))).toBe(true);
  });
});

describe('the node page says images are shown as text, and where to change it (#3727)', () => {
  const note = (t: HTMLElement) => t.querySelector<HTMLElement>('[data-testid="images-as-text-note"]');
  const SETTINGS = '/app/memories/mem-A/settings#authored-images';

  it('off, with an image in the text, for someone who manages the memory: says so and links to the control', async () => {
    const n = note((await mountPage({ setting: OFF, canManage: true })).target)!;
    expect(n).not.toBeNull();
    expect(n.textContent).toContain('Images in this memory are shown as the text written.');
    expect(n.querySelector('a')?.getAttribute('href')).toBe(SETTINGS);
    expect(n.querySelector('a')?.textContent?.trim()).toBe('Change in settings');
  });

  it('off, for someone who cannot change it: says so, with no link to a control they would not find', async () => {
    const n = note((await mountPage({ setting: OFF, canManage: false })).target)!;
    expect(n.textContent).toContain('Images in this memory are shown as the text written.');
    expect(n.querySelector('a')).toBeNull();
  });

  it('unread: says the setting could not be read, which is not the same as off, and offers no link', async () => {
    const n = note((await mountPage({ setting: 'request-fails', canManage: true })).target)!;
    expect(n.textContent).toContain('could not be read');
    expect(n.textContent).not.toContain('Images in this memory are shown as the text written.');
    expect(n.querySelector('a')).toBeNull();
  });

  it('on: no note, images are shown', async () => {
    expect(note((await mountPage({ setting: ON, canManage: true })).target)).toBeNull();
  });

  it('off but nothing in the text is an image: no note', async () => {
    expect(note((await mountPage({ setting: OFF, canManage: true, content: 'just words' })).target)).toBeNull();
  });

  it('a question with the switch on: no note, since there is nothing to change (a question never shows one)', async () => {
    expect(note((await mountPage({ role: 'question', setting: ON, canManage: true })).target)).toBeNull();
  });

  it('is a status the reader is told about once, not a repeated banner: one note on the page', async () => {
    const { target } = await mountPage({ setting: OFF, canManage: true });
    expect(target.querySelectorAll('[data-testid="images-as-text-note"]')).toHaveLength(1);
  });
});
