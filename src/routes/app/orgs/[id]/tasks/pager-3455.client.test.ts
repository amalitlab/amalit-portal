/** portal#3455 — the Task Nodes page is one server page of 20, with a Previous/Next pager from the loader's `hasMore`. */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

const row = (n: number) => ({
  id: `t${n}`, memoryId: 'mem-1', loc: `tasks:t${n}`, name: `Task ${n}`, description: 'd',
  urn: `hrn:node:acme.com:ops:tasks:t${n}`, export: { kind: 'none' },
});

function mountPage(over: Record<string, unknown>) {
  setStubPage('https://example.test/app/orgs/org-1/tasks', { id: 'org-1' });
  const m = mountComponent(Page as never, {
    data: { org: { id: 'org-1', name: 'Acme' }, tasks: [row(1)], failed: false, truncated: false, hasMore: false, page: 1, scopeIncomplete: false, ...over },
  } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  return m.target;
}
const pager = (t: HTMLElement) => t.querySelector('nav[aria-label="Task pages"]');
const links = (t: HTMLElement) => [...(pager(t)?.querySelectorAll('a') ?? [])].map((a) => [a.textContent?.trim(), a.getAttribute('href')]);

describe('Task Nodes page — server pager (#3455)', () => {
  it('shows no pager for a single short page', () => {
    expect(pager(mountPage({}))).toBeNull();
  });

  it('offers Next, and no Previous, on a first page with more rows', () => {
    const t = mountPage({ hasMore: true, truncated: true });
    expect(links(t)).toEqual([['Next page', '?page=2']]);
    expect(t.textContent).toContain('Page 1');
  });

  it('offers both on a middle page, and Previous only on the last', () => {
    expect(links(mountPage({ page: 3, hasMore: true, truncated: true }))).toEqual([
      ['Previous page', '?page=2'],
      ['Next page', '?page=4'],
    ]);
    expect(links(mountPage({ page: 3, hasMore: false, truncated: true }))).toEqual([['Previous page', '?page=2']]);
  });

  it('links page 2 back to the bare list', () => {
    expect(links(mountPage({ page: 2, truncated: true }))[0]).toEqual(['Previous page', '?']);
  });

  it('says the rest of the list is a page away, rather than an empty org, when a later page has no rows', () => {
    const t = mountPage({ page: 9, tasks: [], truncated: true });
    expect(t.textContent).toContain('No tasks on this page.');
    expect(t.textContent).not.toContain('No runnable nodes');
    expect(links(t)).toEqual([['Previous page', '?page=8']]);
  });

  it('shows the pager, not the empty-org message, when page 1 lists no row yet more follow', () => {
    const t = mountPage({ tasks: [], hasMore: true, truncated: true });
    expect(t.textContent).not.toContain('No runnable nodes');
    expect(links(t)).toEqual([['Next page', '?page=2']]);
  });

  it('keeps the empty-org message on page 1', () => {
    const t = mountPage({ tasks: [] });
    expect(t.textContent).toContain('No runnable nodes');
    expect(pager(t)).toBeNull();
  });

  it('draws no table footer: the server pager is the only pagination', () => {
    expect(mountPage({ hasMore: true }).querySelector('[data-testid="table-footer"]')).toBeNull();
  });
});
