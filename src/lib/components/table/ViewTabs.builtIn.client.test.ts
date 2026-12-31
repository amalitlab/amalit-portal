/**
 * Holger, 2026-12-31: "When the user creates a new view, how do they switch back to the default view?" They could not:
 * the list's own arrangement had no tab, so once a view was saved the only ways back were deleting every view or
 * rebuilding the arrangement by hand. The strip now always leads with an "All" tab, and choosing it is remembered
 * over a saved default, so the next visit lands on it too.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import DialogTableHarness from '$lib/test/DialogTableHarness.svelte';
import { viewActiveKey } from '$lib/table/localStorageViewStore';
import { BUILT_IN_VIEW_ID } from '$lib/table/viewStore';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
const LIST_KEY = 'test:inner-layers';
const VIEWS_KEY = `hadron:views:v1:${LIST_KEY}`;

beforeEach(() => {
  // A saved default that hides the ID column, so the built-in arrangement (ID shown) is observably different.
  localStorage.setItem(VIEWS_KEY, JSON.stringify([{
    id: 'v-default', listKey: LIST_KEY, name: 'Mine', view: { columnVisibility: { id: false } },
    isDefault: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
  }]));
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  localStorage.clear();
});

async function settle() {
  await tick(5);
  flushSync();
}
async function mountTabs() {
  const m = mountComponent(DialogTableHarness as never, {} as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return document.querySelector<HTMLElement>('[data-testid="view-tabs"]')!;
}
const builtIn = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="view-tab-built-in"]')!;
const headers = () => [...document.querySelectorAll('thead th')].map((th) => th.textContent!.trim());

describe('the built-in "All" tab', () => {
  it('leads the strip and, while a saved view is active, is a button back to the list\'s own arrangement', async () => {
    const tabs = await mountTabs();
    const all = builtIn(tabs);
    expect(all.textContent!.trim()).toBe('All');
    expect(tabs.querySelector('[data-testid="view-tabs-strip"]')!.firstElementChild).toBe(all);
    expect(all.tagName).toBe('BUTTON'); // the saved default is active
    expect(headers().some((h) => h.includes('ID'))).toBe(false);

    all.click();
    await settle();
    expect(builtIn(tabs).tagName).toBe('DIV'); // now the active tab
    expect(headers().some((h) => h.includes('ID'))).toBe(true); // the built-in arrangement is back
    expect(localStorage.getItem(viewActiveKey(LIST_KEY))).toBe(BUILT_IN_VIEW_ID);
  });

  it('is remembered over the saved default on the next visit', async () => {
    localStorage.setItem(viewActiveKey(LIST_KEY), BUILT_IN_VIEW_ID);
    const tabs = await mountTabs();
    expect(builtIn(tabs).tagName).toBe('DIV');
    expect(headers().some((h) => h.includes('ID'))).toBe(true);
  });

  it('without a remembered choice the saved default still wins', async () => {
    const tabs = await mountTabs();
    expect(builtIn(tabs).tagName).toBe('BUTTON');
  });
});
