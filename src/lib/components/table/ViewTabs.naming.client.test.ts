/**
 * Holger, 2026-12-30: "+ New view" did not respond. It asked for the name with window.prompt(), which a browser may
 * suppress (an embedded one, a page told to stop creating dialogs); prompt() then returns null and the click does
 * nothing. Naming a view (new or rename) now happens in an inline field. These pin that the field is the whole path:
 * prompt() is stubbed to return null, as a suppressing browser does, so a call to it could not make a test pass.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import DialogTableHarness from '$lib/test/DialogTableHarness.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
const LIST_KEY = 'test:inner-layers';
const VIEWS_KEY = `hadron:views:v1:${LIST_KEY}`;
let prompt: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.setItem(VIEWS_KEY, JSON.stringify([{
    id: 'v-default', listKey: LIST_KEY, name: 'Mine', view: {},
    isDefault: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
  }]));
  prompt = vi.fn(() => null);
  vi.stubGlobal('prompt', prompt);
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  localStorage.clear();
  vi.unstubAllGlobals();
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
const button = (root: HTMLElement, text: string) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.trim() === text);
const stored = () => (JSON.parse(localStorage.getItem(VIEWS_KEY) ?? '[]') as { name: string }[]).map((v) => v.name);
async function type(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

describe('naming a saved view happens inline, never through window.prompt', () => {
  it('"+ New view" opens a focused name field; Save stores the view under that name and selects it', async () => {
    const tabs = await mountTabs();
    button(tabs, '+ New view')!.click();
    await settle();
    const input = tabs.querySelector<HTMLInputElement>('[data-testid="view-name-form"] input')!;
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);
    expect(button(tabs, 'Save')!.disabled).toBe(true); // nothing to save under an empty name

    await type(input, '  Knowledge only  ');
    tabs.querySelector<HTMLFormElement>('[data-testid="view-name-form"]')!.requestSubmit();
    await settle();

    expect(stored()).toContain('Knowledge only');
    expect(tabs.querySelector('[data-testid="view-name-form"]')).toBeNull();
    expect(tabs.querySelector('[data-testid="view-tabs-strip"]')!.textContent).toContain('Knowledge only');
    expect(prompt).not.toHaveBeenCalled();
  });

  it('Escape and Cancel close the field and store nothing', async () => {
    const tabs = await mountTabs();
    button(tabs, '+ New view')!.click();
    await settle();
    const input = tabs.querySelector<HTMLInputElement>('[data-testid="view-name-form"] input')!;
    await type(input, 'Dropped');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(tabs.querySelector('[data-testid="view-name-form"]')).toBeNull();

    button(tabs, '+ New view')!.click();
    await settle();
    button(tabs, 'Cancel')!.click();
    await settle();
    expect(tabs.querySelector('[data-testid="view-name-form"]')).toBeNull();
    expect(stored()).toEqual(['Mine']);
  });

  it('Rename opens the same field holding the current name, and saves the new one', async () => {
    const tabs = await mountTabs();
    tabs.querySelector<HTMLButtonElement>('button[aria-label="View actions"]')!.click();
    await settle();
    [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent === 'Rename')!.click();
    await settle();
    const input = tabs.querySelector<HTMLInputElement>('[data-testid="view-name-form"] input')!;
    expect(input.value).toBe('Mine');
    await type(input, 'Everything');
    tabs.querySelector<HTMLFormElement>('[data-testid="view-name-form"]')!.requestSubmit();
    await settle();
    expect(stored()).toEqual(['Everything']);
    expect(prompt).not.toHaveBeenCalled();
  });
});
