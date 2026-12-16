/**
 * portal#3372 — the counts on the settings page after "Retry failed embeds" or "Check vector index health".
 * Both actions run without invalidateAll, so an unsaved settings draft survives; each answers with a fresh read of
 * Memory.vectorIndex instead, and the page shows that read, not the one it loaded with.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage, page } from '$lib/test/stubs/app-stores';
import { OWNER, OWNER_ID, settingsForms, settingsGraph } from './settings-page.fixture';
import Page from './+page.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };

const counts = (failed: number, waiting: number) => ({ status: 'ok' as const, value: { indexed: 41, waiting, failed, lastError: null, lastErrorAt: null } });
const LOADED = counts(3, 0);

async function dataFor(id: string, vectorIndex: unknown) {
  const graph = settingsGraph({ id, vectorIndexEnabled: true });
  const f = await settingsForms(graph, true);
  return { graph, user: OWNER, ownerUserId: OWNER_ID, owner: { id: OWNER_ID, handle: 'holger', name: 'Holger' }, org: null, allOrgs: [], transferCanDelete: false, vectorIndex, ...f } as never;
}
async function mountOn(id = 'mem-1') {
  const data = await dataFor(id, LOADED);
  const props = reactiveProps<Record<string, unknown>>({ data, form: null as never });
  setStubPage(`http://localhost/app/memories/${id}/settings`, { id });
  page.update((p) => ({ ...p, data: data as Record<string, unknown> }));
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return { ...m, props };
}
const failed = (t: HTMLElement) => t.querySelector('[data-testid="vector-index-failed"]')?.textContent?.trim();
const waiting = (t: HTMLElement) => t.querySelector('[data-testid="vector-index-waiting"]')?.textContent?.trim();
const checkbox = (t: HTMLElement) => t.querySelector<HTMLInputElement>('form[action="?/updateVectorIndex"] input[type="checkbox"]')!;

describe('counts after a retry or a scan (#3372)', () => {
  it('control: the loaded counts show before any action', async () => {
    const { target } = await mountOn();
    expect(failed(target)).toBe('3');
    expect(waiting(target)).toBe('0');
  });

  it('a retry result replaces the counts: the retried nodes are waiting, not indexed', async () => {
    const { target, props } = await mountOn();
    props.form = { retriedCount: 3, vectorIndex: counts(0, 3) };
    await settle();
    expect(failed(target)).toBe('0');
    expect(waiting(target)).toBe('3');
    expect(target.querySelector('[data-testid="vector-index-indexed"]')?.textContent?.trim()).toBe('41');
  });

  it('a scan result replaces the counts too', async () => {
    const { target, props } = await mountOn();
    props.form = { vectorHealth: { failed: [], truncation: null, skipped: null }, vectorIndex: counts(5, 1) };
    await settle();
    expect(failed(target)).toBe('5');
  });

  it('a refresh that failed says the counts could not be loaded, never the old numbers', async () => {
    const { target, props } = await mountOn();
    props.form = { retriedCount: 3, vectorIndex: { status: 'unavailable' } };
    await settle();
    expect(target.querySelector('[data-testid="vector-index-unavailable"]')).not.toBeNull();
    expect(target.querySelector('[data-testid="vector-index-counts"]')).toBeNull();
  });

  it('the unsaved settings draft survives the refresh', async () => {
    const { target, props } = await mountOn();
    const box = checkbox(target);
    expect(box.checked).toBe(true);
    box.checked = false; box.dispatchEvent(new Event('change', { bubbles: true })); flushSync();
    props.form = { retriedCount: 3, vectorIndex: counts(0, 3) };
    await settle();
    expect(failed(target)).toBe('0');
    expect(checkbox(target).checked).toBe(false);
  });

  it('a later action that fails keeps the fresh counts: the load-time numbers do not come back', async () => {
    const { target, props } = await mountOn();
    props.form = { retriedCount: 3, vectorIndex: counts(0, 3) };
    await settle();
    props.form = { vectorHealthError: 'Could not check the vector index' };
    await settle();
    expect(failed(target)).toBe('0');
    expect(waiting(target)).toBe('3');
  });

  it('a newer load beats an older refresh', async () => {
    const { target, props } = await mountOn();
    props.form = { retriedCount: 3, vectorIndex: counts(0, 3) };
    await settle();
    props.data = { ...(props.data as object), vectorIndex: counts(2, 9) };
    await settle();
    expect(failed(target)).toBe('2');
    expect(waiting(target)).toBe('9');
  });

  it('another memory shows its own loaded counts, not the first memory’s refresh', async () => {
    const { target, props } = await mountOn('mem-A');
    props.form = { retriedCount: 3, vectorIndex: counts(0, 3) };
    await settle();
    props.data = await dataFor('mem-B', counts(8, 2));
    props.form = null as never;
    await settle();
    expect(failed(target)).toBe('8');
  });
});
