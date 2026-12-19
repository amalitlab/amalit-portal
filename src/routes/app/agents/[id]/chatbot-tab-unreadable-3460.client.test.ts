/**
 * portal#3460: Chatbot Control is open when the page's data changes under it to "the caller can't read this Agent's system
 * memory" (a reload after a grant is withdrawn, or the page reused for another Agent). The tab is no longer offered, so the
 * panel it showed must go with it, and the page lands on a tab that exists.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { pageData } from './page-fixture';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ nodes: [], nextCursor: null }), { status: 200, headers: { 'content-type': 'application/json' } })));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.unstubAllGlobals();
});

const memory = { id: 'mem-sys', urn: 'hrn:mem:x:sys', name: 'Sys', organizationId: null, visibility: 'PRIVATE' };
const settle = async () => { for (let i = 0; i < 4; i++) { await tick(); await new Promise((r) => setTimeout(r, 5)); } };
const tabLabels = (root: HTMLElement) => [...root.querySelectorAll('[role="tab"]')].map((t) => t.textContent?.trim());
const selectedTab = (root: HTMLElement) => root.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim();

describe('Chatbot Control when the system memory becomes unreadable', () => {
  it('drops the tab and its panel, and lands on a tab that exists', async () => {
    const data = await pageData('a', { mentionOnly: false }, { systemMemoryId: 'mem-sys', memoryItems: [{ id: 'mi', role: 'write', memory }] });
    const props = reactiveProps<Record<string, unknown>>({ data, form: null });
    const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick();
    [...m.target.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.trim() === 'Chatbot Control')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flushSync();
    await settle();
    expect(selectedTab(m.target)).toBe('Chatbot Control');
    expect(m.target.querySelector('[data-testid="agent-chatbot-subtabs"]')).not.toBeNull();

    props.data = { ...data, systemMemoryUnreadable: true };
    flushSync();
    await settle();

    expect(tabLabels(m.target)).not.toContain('Chatbot Control');
    expect(m.target.querySelector('[data-testid="agent-chatbot-subtabs"]')).toBeNull();
    expect(selectedTab(m.target)).toBe('Profile');
  });
});
