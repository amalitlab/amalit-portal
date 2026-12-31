/**
 * #3770 (QARR = a): the closed header toggle names the saved view that is applied, so a reader who reloads a list on a
 * view is not left to open the control to learn one is active. Made once, in the shared frame: these tests mount the real
 * DataTable (TableFrame + ViewTabs) and read only the toggle.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import DialogTableHarness from '$lib/test/DialogTableHarness.svelte';
import { viewActiveKey } from '$lib/table/localStorageViewStore';
import { BUILT_IN_VIEW_ID } from '$lib/table/viewStore';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
const LIST_KEY = 'test:inner-layers';
const VIEWS_KEY = `hadron:views:v1:${LIST_KEY}`;
const record = (id: string, name: string, isDefault: boolean) => ({
  id, listKey: LIST_KEY, name, view: { columnVisibility: { id: false } }, isDefault,
  createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
});
const seed = (...views: ReturnType<typeof record>[]) => localStorage.setItem(VIEWS_KEY, JSON.stringify(views));

beforeEach(() => localStorage.clear());
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  localStorage.clear();
  vi.restoreAllMocks();
});

async function settle() {
  await tick(5);
  flushSync();
}
async function mountList() {
  mounted.push(mountComponent(DialogTableHarness as never, {} as never) as Mounted<Record<string, unknown>>);
  await settle();
  return document.querySelector<HTMLButtonElement>('[data-testid="table-header-toggle"]')!;
}
const shown = (toggle: HTMLElement) => toggle.textContent!.replace(/\s+/g, ' ').trim();

describe('the closed header toggle names the active saved view (#3770)', () => {
  it('reads "<controls> · <view>" while a saved view other than All is active', async () => {
    seed(record('v1', 'Knowledge only', true));
    const toggle = await mountList();
    expect(shown(toggle)).toBe('Views & columns · Knowledge only');
  });

  it('puts the view in the accessible name, so a screen reader hears that one is applied', async () => {
    seed(record('v1', 'Knowledge only', true));
    const toggle = await mountList();
    expect(toggle.getAttribute('aria-label')).toBe('Views & columns · Knowledge only');
  });

  it('reads as it does today on All, and with no saved view at all', async () => {
    seed(record('v1', 'Knowledge only', true));
    localStorage.setItem(viewActiveKey(LIST_KEY), BUILT_IN_VIEW_ID);
    expect(shown(await mountList())).toBe('Views & columns');
    expect(document.querySelector('[data-testid="table-header-toggle"]')!.hasAttribute('aria-label')).toBe(false);
    while (mounted.length) mounted.pop()!.unmount();
    localStorage.clear();
    const bare = await mountList();
    expect(shown(bare)).toBe('Views & columns');
    expect(bare.hasAttribute('aria-label')).toBe(false);
  });

  it('shortens a long name with an ellipsis, keeping the whole name in the title and the accessible name', async () => {
    const long = 'Every memory the platform team owns that was edited in the last quarter and not yet reviewed';
    seed(record('v1', long, true));
    const toggle = await mountList();
    const name = toggle.querySelector<HTMLElement>('[data-testid="table-header-view"]')!;
    expect(name.textContent).toBe(long);
    expect(name.className).toMatch(/truncate/);
    expect(toggle.getAttribute('title')).toBe(long);
    expect(toggle.getAttribute('aria-label')).toBe(`Views & columns · ${long}`);
    expect(toggle.className).toMatch(/max-w-full/);
    expect(toggle.className).toMatch(/min-w-0/);
  });

  it('opens nothing by itself: the header stays closed on a saved view', async () => {
    seed(record('v1', 'Knowledge only', true));
    const toggle = await mountList();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector<HTMLElement>('[data-testid="table-header"]')!.hidden).toBe(true);
  });

  it('follows a rename of the active view, never showing the old name', async () => {
    seed(record('v1', 'Knowledge only', true));
    const toggle = await mountList();
    document.querySelector<HTMLButtonElement>('[aria-label="View actions"], button[aria-haspopup="menu"]')!.click();
    await settle();
    [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent!.trim() === 'Rename')!.click();
    await settle();
    const input = document.querySelector<HTMLInputElement>('[data-testid="view-name-form"] input')!;
    input.value = 'Recent';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector<HTMLFormElement>('[data-testid="view-name-form"]')!.requestSubmit();
    await settle();
    expect(shown(toggle)).toBe('Views & columns · Recent');
    expect(toggle.textContent).not.toContain('Knowledge only');
  });

  it('drops the name when the active view is deleted', async () => {
    seed(record('v1', 'Knowledge only', true));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const toggle = await mountList();
    document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!.click();
    await settle();
    [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => /delete|remove/i.test(b.textContent!))!.click();
    await settle();
    expect(shown(toggle)).toBe('Views & columns');
    expect(toggle.hasAttribute('aria-label')).toBe(false);
  });

  it('follows a switch to All and back to a view', async () => {
    seed(record('v1', 'Knowledge only', true));
    const toggle = await mountList();
    document.querySelector<HTMLButtonElement>('button[data-testid="view-tab-built-in"]')!.click();
    await settle();
    expect(shown(toggle)).toBe('Views & columns');
    [...document.querySelectorAll<HTMLButtonElement>('[data-testid="view-tabs-strip"] button')].find((b) => b.title === 'Knowledge only')!.click();
    await settle();
    expect(shown(toggle)).toBe('Views & columns · Knowledge only');
  });
});
