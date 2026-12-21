/**
 * portal#3300: the Move dialog's hand-over from Location to the full-URN field (#3298).
 *
 * Pasting a valid node URN of ANOTHER memory into Location swaps the dialog to the full-URN field. The swap has to
 * keep the typing going: the new field shows the pasted value, holds focus with the caret at the end, and submits
 * the same target the user pasted. `showFullUrnField` on the page does the focus and caret, so this mounts the real
 * page and drives the real dialog; the component test alone cannot see it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { NODE_BY_ID_QUERY, NODE_DATA_READ_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY } from '$lib/server/queries';
import Page from './+page.svelte';
import { load } from './+page.server';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const NODE = {
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', revision: 4,
  nodeType: 'info', alias: null, description: null, content: 'body', abstract: 'sum',
  tokens: null, tags: [], seq: null, data: null, properties: null,
  objectType: null, ownerRepo: null, role: null,
  isRunnable: false, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [],
  memory: { id: 'mem-A', urn: 'ama:mem:acme.com:mem-a' },
};
const PARENT = {
  canWriteMemory: true,
  graph: { id: 'mem-A', urn: 'ama:mem:acme.com:mem-a', name: 'Mem A', class: 'org', isEncrypted: false, schema: null },
  graphNodes: [{ id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', nodeType: 'info', tags: [] }],
  isConsumerMode: false,
  activeOrgId: 'org-1',
  user: { id: 'u1' },
};
const HREF = 'http://localhost/app/memories/mem-A/nodes/leaf-pk';
/** A valid node URN in another memory: the one case that swaps Location for the full-URN field. */
const FOREIGN = 'ama:node:other.com:mem-b:flows:landing';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY || doc === NODE_DATA_READ_QUERY) return { node: NODE };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
  resetNavigationCalls();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetStubPage();
  document.body.innerHTML = '';
});

async function settle() { for (let i = 0; i < 10; i++) await tick(); flushSync(); }

async function openMoveDialog() {
  setStubPage(HREF, { id: 'mem-A', nodeId: 'leaf-pk' });
  const data = {
    ...PARENT,
    ...((await load({
      params: { id: 'mem-A', nodeId: 'leaf-pk' },
      locals: { token: 'tok' },
      url: new URL(HREF),
      parent: vi.fn().mockResolvedValue(PARENT),
    } as never)) as Record<string, unknown>),
  };
  const m = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({ data, form: null }) as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  // Focus only exists on an attached element.
  if (!m.target.isConnected) document.body.appendChild(m.target);
  await settle();
  m.target.querySelector<HTMLButtonElement>('button[aria-label="Actions for Foo"]')!.click();
  await settle();
  const move = Array.from(m.target.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((i) => i.textContent?.trim() === 'Move');
  move!.click();
  await settle();
  return m;
}

const field = (t: HTMLElement) => t.querySelector<HTMLInputElement>('#moveTarget')!;
const moveForm = (t: HTMLElement) => t.querySelector<HTMLFormElement>('form[action="?/move"]')!;
const moveButton = (t: HTMLElement) => moveForm(t).querySelector<HTMLButtonElement>('button[type="submit"]')!;
/**
 * The target a Move submit would carry. `new FormData(form)` alone reads the field and would pass while the Move button
 * stays disabled, so this also requires the button the user presses to be there and enabled (portal#3315).
 */
const submitted = (t: HTMLElement) => {
  const button = moveButton(t);
  expect(button.textContent).toContain('Move node');
  expect(button.disabled).toBe(false);
  return new FormData(moveForm(t)).get('target');
};

describe('portal#3300: pasting a full node URN of another memory into Move → Location', () => {
  it('starts in Location, with the field showing a loc of this memory', async () => {
    const m = await openMoveDialog();
    expect(m.target.textContent).not.toContain('Destination node URN');
    expect(field(m.target).value).toBe('foo');
  });

  it('swaps to the full-URN field showing the pasted value, with focus and the caret at the end, and submits the same target', async () => {
    const m = await openMoveDialog();
    const location = field(m.target);
    location.focus();
    // jsdom already parks the caret at the end of a value set from script, so the state check below cannot tell a
    // missing setSelectionRange; the call itself is pinned.
    const caret = vi.spyOn(HTMLInputElement.prototype, 'setSelectionRange');
    location.value = FOREIGN;
    location.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();

    expect(m.target.textContent).toContain('Destination node URN');
    const urnField = field(m.target);
    expect(urnField).not.toBe(location);
    expect(urnField.value).toBe(FOREIGN);
    expect(document.activeElement).toBe(urnField);
    expect(urnField.selectionStart).toBe(FOREIGN.length);
    expect(urnField.selectionEnd).toBe(FOREIGN.length);
    // The receiver and the arguments of ONE call: two calls that each satisfy half of this must not pass (portal#3315).
    const onUrnField = caret.mock.contexts.flatMap((c, i) => (c === urnField ? [i] : []));
    expect(onUrnField.length).toBeGreaterThan(0);
    expect(onUrnField.some((i) => caret.mock.calls[i]![0] === FOREIGN.length && caret.mock.calls[i]![1] === FOREIGN.length)).toBe(true);
    expect(submitted(m.target)).toBe(FOREIGN);
  });

  it('keeps a loc of this memory in Location', async () => {
    const m = await openMoveDialog();
    const location = field(m.target);
    location.value = 'flows:landing';
    location.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(m.target.textContent).not.toContain('Destination node URN');
    expect(submitted(m.target)).toBe('ama:node:acme.com:mem-a:flows:landing');
  });
});
